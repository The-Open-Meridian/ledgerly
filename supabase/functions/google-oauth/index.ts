// Supabase Edge Function: google-oauth
// Exchanges Google OAuth authorization code, encrypts refresh token with AES-256-GCM
// in private.google_oauth_tokens (never readable by browser), creates/selects Drive folder,
// and handles Disconnect cleanly.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const enc = new TextEncoder();

async function encryptToken(plaintext: string): Promise<string> {
  const keyB64 = Deno.env.get("TOKEN_ENCRYPTION_KEY_B64");
  if (!keyB64) throw new Error("Missing TOKEN_ENCRYPTION_KEY_B64 secret");
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plaintext));
  return `${btoa(String.fromCharCode(...iv))}:${btoa(String.fromCharCode(...new Uint8Array(ct)))}`;
}

async function createDriveFolder(accessToken: string, name: string, parentId?: string) {
  const res = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Drive folder create failed: ${await res.text()}`);
  return res.json() as Promise<{ id: string; name: string; webViewLink: string }>;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });

    const body = await req.json();
    const { action, workspace_id } = body as { action: string; workspace_id: string };
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Enforce owner/admin permission
    const { data: member } = await admin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspace_id)
      .eq("user_id", user.id)
      .in("role", ["owner", "admin"])
      .maybeSingle();
    if (!member) return Response.json({ error: "Owner or admin role required" }, { status: 403, headers: corsHeaders });

    if (action === "disconnect") {
      await admin.schema("private").from("google_oauth_tokens").delete().eq("workspace_id", workspace_id);
      await admin.from("google_integrations").upsert({
        workspace_id,
        status: "disconnected",
        sync_enabled: false,
        updated_at: new Date().toISOString(),
      });
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    if (action === "connect") {
      const { code, redirect_uri, workspace_name } = body as {
        code: string;
        redirect_uri: string;
        workspace_name?: string;
      };
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
          client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
          redirect_uri,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        return Response.json({ error: await tokenRes.text() }, { status: 400, headers: corsHeaders });
      }
      const tokens = await tokenRes.json();
      if (!tokens.refresh_token) {
        return Response.json({ error: "Missing refresh_token; re-consent required" }, { status: 400, headers: corsHeaders });
      }

      // Fetch Google user email
      const infoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      const info = infoRes.ok ? await infoRes.json() : {};

      // Create root Ledgerly Backups/<Workspace Name> folder
      const rootFolder = await createDriveFolder(tokens.access_token, "Ledgerly Backups");
      const wsFolder = await createDriveFolder(
        tokens.access_token,
        workspace_name || "My Workspace",
        rootFolder.id,
      );

      await admin.schema("private").from("google_oauth_tokens").upsert({
        workspace_id,
        encrypted_refresh_token: await encryptToken(tokens.refresh_token),
        access_token: tokens.access_token,
        access_token_expires_at: new Date(Date.now() + (tokens.expires_in - 60) * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      });

      await admin.from("google_integrations").upsert({
        workspace_id,
        status: "connected",
        sync_enabled: true,
        google_email: info.email ?? null,
        drive_folder_id: wsFolder.id,
        drive_folder_name: `Ledgerly Backups / ${wsFolder.name}`,
        last_error: null,
        updated_at: new Date().toISOString(),
      });

      return Response.json({ ok: true, folderId: wsFolder.id, email: info.email }, { headers: corsHeaders });
    }

    return Response.json({ error: "Unsupported action" }, { status: 400, headers: corsHeaders });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500, headers: corsHeaders });
  }
});

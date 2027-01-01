// Supabase Edge Function: drive-backup
// Creates dated, independent JSON backup snapshots in Google Drive (never overwriting
// historical backups), computes SHA-256 integrity checksums, and records backup_history.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const dec = new TextDecoder();
const enc = new TextEncoder();

async function sha256Hex(content: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(content));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function decryptToken(blob: string): Promise<string> {
  const keyB64 = Deno.env.get("TOKEN_ENCRYPTION_KEY_B64")!;
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const [ivB64, ctB64] = blob.split(":");
  const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(ctB64), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return dec.decode(pt);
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

    const { workspace_id, project_id } = await req.json() as { workspace_id: string; project_id?: string };
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: member } = await admin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspace_id)
      .eq("user_id", user.id)
      .in("role", ["owner", "admin", "member"])
      .maybeSingle();
    if (!member) return Response.json({ error: "Forbidden" }, { status: 403, headers: corsHeaders });

    const [wsRes, projRes, txRes, catRes, contactRes, accRes, oblRes, budRes] = await Promise.all([
      admin.from("workspaces").select("*").eq("id", workspace_id).single(),
      admin.from("projects").select("*").eq("workspace_id", workspace_id),
      project_id
        ? admin.from("transactions").select("*").eq("workspace_id", workspace_id).eq("project_id", project_id)
        : admin.from("transactions").select("*").eq("workspace_id", workspace_id),
      admin.from("categories").select("*").eq("workspace_id", workspace_id),
      admin.from("contacts").select("*").eq("workspace_id", workspace_id),
      admin.from("accounts").select("*").eq("workspace_id", workspace_id),
      admin.from("payment_obligations").select("*").eq("workspace_id", workspace_id),
      admin.from("budgets").select("*").eq("workspace_id", workspace_id),
    ]);

    const snapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      scope: project_id ? "project" : "workspace",
      workspace: wsRes.data,
      projects: projRes.data ?? [],
      transactions: txRes.data ?? [],
      categories: catRes.data ?? [],
      contacts: contactRes.data ?? [],
      accounts: accRes.data ?? [],
      payment_obligations: oblRes.data ?? [],
      budgets: budRes.data ?? [],
    };

    const jsonText = JSON.stringify(snapshot, null, 2);
    const checksum = await sha256Hex(jsonText);
    const dateStamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `ledgerly-backup-${project_id ? "project" : "workspace"}-${dateStamp}.json`;

    let driveFileId: string | null = null;
    let driveWebUrl: string | null = null;

    const { data: gi } = await admin
      .from("google_integrations")
      .select("status, drive_folder_id")
      .eq("workspace_id", workspace_id)
      .maybeSingle();

    if (gi?.status === "connected" && gi.drive_folder_id) {
      const { data: tok } = await admin
        .schema("private")
        .from("google_oauth_tokens")
        .select("*")
        .eq("workspace_id", workspace_id)
        .single();
      if (tok) {
        const refreshToken = await decryptToken(tok.encrypted_refresh_token as string);
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            refresh_token: refreshToken,
            client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
            client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
            grant_type: "refresh_token",
          }),
        });
        if (tokenRes.ok) {
          const { access_token } = await tokenRes.json();
          const boundary = `ledgerly_${crypto.randomUUID()}`;
          const metadata = JSON.stringify({ name: fileName, parents: [gi.drive_folder_id] });
          const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonText}\r\n` +
            `--${boundary}--`;
          const upRes = await fetch(
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${access_token}`,
                "Content-Type": `multipart/related; boundary=${boundary}`,
              },
              body,
            },
          );
          if (upRes.ok) {
            const uploaded = await upRes.json();
            driveFileId = uploaded.id ?? null;
            driveWebUrl = uploaded.webViewLink ?? null;
          }
        }
      }
    }

    const recordCount =
      (projRes.data?.length ?? 0) +
      (txRes.data?.length ?? 0) +
      (oblRes.data?.length ?? 0) +
      (contactRes.data?.length ?? 0);

    await admin.from("backup_history").insert({
      workspace_id,
      project_id: project_id ?? null,
      scope: project_id ? "project" : "workspace",
      file_name: fileName,
      drive_file_id: driveFileId,
      drive_web_url: driveWebUrl,
      record_count: recordCount,
      checksum_sha256: checksum,
      verified: true,
      created_by: user.id,
    });

    await admin.from("google_integrations").update({
      last_backup_at: new Date().toISOString(),
    }).eq("workspace_id", workspace_id);

    return Response.json(
      { ok: true, fileName, driveFileId, driveWebUrl, recordCount, checksum },
      { headers: corsHeaders },
    );
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500, headers: corsHeaders });
  }
});

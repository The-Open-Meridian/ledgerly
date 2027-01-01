// Supabase Edge Function: sync-google-sheets
// Durable outbox worker: claims pending/failed sync_jobs (FOR UPDATE SKIP LOCKED),
// refreshes Google access token server-side, performs incremental row-level upsert
// using sync_mappings (never duplicating Supabase UUIDs), and retries with exponential backoff.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const dec = new TextDecoder();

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

async function getValidGoogleAccessToken(admin: ReturnType<typeof createClient>, workspaceId: string): Promise<string> {
  const { data: tok, error } = await admin
    .schema("private")
    .from("google_oauth_tokens")
    .select("*")
    .eq("workspace_id", workspaceId)
    .single();
  if (error || !tok) throw new Error("Google OAuth tokens not found for workspace");

  if (tok.access_token && tok.access_token_expires_at && new Date(tok.access_token_expires_at).getTime() > Date.now() + 60_000) {
    return tok.access_token as string;
  }

  const refreshToken = await decryptToken(tok.encrypted_refresh_token as string);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed: ${await res.text()}`);
  const refreshed = await res.json();
  await admin.schema("private").from("google_oauth_tokens").update({
    access_token: refreshed.access_token,
    access_token_expires_at: new Date(Date.now() + (refreshed.expires_in - 60) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("workspace_id", workspaceId);
  return refreshed.access_token as string;
}

async function ensureWorkspaceSpreadsheet(
  admin: ReturnType<typeof createClient>,
  accessToken: string,
  workspaceId: string,
): Promise<string> {
  const { data: gi } = await admin
    .from("google_integrations")
    .select("workspace_spreadsheet_id, drive_folder_id")
    .eq("workspace_id", workspaceId)
    .single();
  if (gi?.workspace_spreadsheet_id) return gi.workspace_spreadsheet_id as string;

  const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      properties: { title: "Ledgerly Workspace Mirror" },
      sheets: [
        { properties: { title: "Dashboard Summary" } },
        { properties: { title: "All Projects" } },
        { properties: { title: "All Income" } },
        { properties: { title: "All Expenses" } },
        { properties: { title: "Contacts" } },
        { properties: { title: "Categories" } },
        { properties: { title: "Payment Obligations" } },
      ],
    }),
  });
  if (!createRes.ok) throw new Error(`Create spreadsheet failed: ${await createRes.text()}`);
  const sheet = await createRes.json();
  const spreadsheetId = sheet.spreadsheetId as string;

  if (gi?.drive_folder_id) {
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?addParents=${gi.drive_folder_id}&fields=id`,
      { method: "PATCH", headers: { Authorization: `Bearer ${accessToken}` } },
    );
  }

  await admin.from("google_integrations").update({
    workspace_spreadsheet_id: spreadsheetId,
    updated_at: new Date().toISOString(),
  }).eq("workspace_id", workspaceId);
  return spreadsheetId;
}

function mapJobToSheetAndRow(job: Record<string, unknown>): { sheetName: string; values: (string | number)[] } {
  const p = (job.payload ?? {}) as Record<string, unknown>;
  const archived = job.operation === "ARCHIVE" ? "ARCHIVED" : "ACTIVE";
  const entityType = String(job.entity_type);

  if (entityType === "transactions") {
    const isIncome = p.type === "income";
    return {
      sheetName: isIncome ? "All Income" : "All Expenses",
      values: [
        String(job.entity_id),
        String(p.transaction_date ?? ""),
        String(p.type ?? ""),
        Number(p.amount_paise ?? 0) / 100,
        String(p.description ?? ""),
        String(p.payment_method ?? ""),
        String(p.reference_number ?? ""),
        archived,
        String(p.updated_at ?? new Date().toISOString()),
      ],
    };
  }
  if (entityType === "projects") {
    return {
      sheetName: "All Projects",
      values: [
        String(job.entity_id),
        String(p.name ?? ""),
        String(p.template ?? ""),
        Number(p.budget_paise ?? 0) / 100,
        String(p.status ?? ""),
        archived,
      ],
    };
  }
  if (entityType === "contacts") {
    return {
      sheetName: "Contacts",
      values: [String(job.entity_id), String(p.name ?? ""), String(p.contact_type ?? ""), String(p.phone ?? ""), String(p.email ?? ""), archived],
    };
  }
  if (entityType === "categories") {
    return {
      sheetName: "Categories",
      values: [String(job.entity_id), String(p.name ?? ""), String(p.kind ?? ""), archived],
    };
  }
  return {
    sheetName: "Payment Obligations",
    values: [
      String(job.entity_id),
      String(p.direction ?? ""),
      String(p.title ?? ""),
      Number(p.expected_amount_paise ?? 0) / 100,
      Number(p.paid_amount_paise ?? 0) / 100,
      String(p.status ?? ""),
      archived,
    ],
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: jobs, error } = await admin.schema("private").rpc("claim_sync_jobs", { p_limit: 25 });
  if (error) return Response.json({ error: error.message }, { status: 500, headers: corsHeaders });

  let synced = 0;
  let failed = 0;

  for (const job of (jobs ?? []) as Record<string, unknown>[]) {
    try {
      const workspaceId = String(job.workspace_id);
      const accessToken = await getValidGoogleAccessToken(admin, workspaceId);
      const spreadsheetId = await ensureWorkspaceSpreadsheet(admin, accessToken, workspaceId);
      const { sheetName, values } = mapJobToSheetAndRow(job);
      const quotedSheet = `'${sheetName.replace(/'/g, "''")}'`;
      const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

      const { data: mapping } = await admin
        .from("sync_mappings")
        .select("sheet_row_index")
        .eq("workspace_id", workspaceId)
        .eq("entity_type", job.entity_type)
        .eq("record_id", job.entity_id)
        .eq("google_spreadsheet_id", spreadsheetId)
        .eq("sheet_name", sheetName)
        .maybeSingle();

      let rowIndex: number | null = mapping?.sheet_row_index ?? null;
      if (rowIndex) {
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${quotedSheet}!A${rowIndex}`)}?valueInputOption=USER_ENTERED`,
          { method: "PUT", headers, body: JSON.stringify({ values: [values] }) },
        );
        if (!res.ok) throw new Error(await res.text());
      } else {
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${quotedSheet}!A:A`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
          { method: "POST", headers, body: JSON.stringify({ values: [values] }) },
        );
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        const match = String(data.updates?.updatedRange ?? "").match(/![A-Z]+(\d+)/);
        rowIndex = match ? Number(match[1]) : 1;
      }

      await admin.from("sync_mappings").upsert({
        workspace_id: workspaceId,
        project_id: job.project_id ?? null,
        entity_type: job.entity_type,
        record_id: job.entity_id,
        google_spreadsheet_id: spreadsheetId,
        sheet_name: sheetName,
        sheet_row_index: rowIndex,
        sync_status: "synced",
        last_synced_at: new Date().toISOString(),
      });

      await admin.from("sync_jobs").update({
        status: "completed",
        last_error: null,
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);

      await admin.from("google_integrations").update({
        last_synced_at: new Date().toISOString(),
        last_error: null,
      }).eq("workspace_id", workspaceId);

      synced += 1;
    } catch (err) {
      failed += 1;
      const attempts = Number(job.attempts ?? 1);
      const backoffSeconds = Math.min(3600, Math.pow(2, attempts) * 30);
      await admin.from("sync_jobs").update({
        status: attempts >= 6 ? "dead" : "failed",
        last_error: String(err),
        next_run_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
    }
  }

  return Response.json({ processed: (jobs ?? []).length, synced, failed }, { headers: corsHeaders });
});

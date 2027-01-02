// Direct Browser-to-Google-Drive Failover & Zero-Backend Sync Client
// Works completely independently of Supabase — if Supabase is paused, full, unreachable,
// or on a free-tier limit, Ledgerly automatically persists & syncs workspaces directly
// to a dedicated "Ledgerly Vault" folder in the user's Google Drive.

import type { WorkspaceSnapshot } from '../types/ledger';
import { GOOGLE_CLIENT_ID, GOOGLE_REDIRECT_URI } from './supabaseClient';
import { buildLedgerlyWorkbookBuffer, parseAndValidateSnapshot } from './excelExport';

const DRIVE_TOKEN_KEY = 'ledgerly.drive.direct.token.v1';
const DRIVE_META_KEY = 'ledgerly.drive.direct.meta.v1';
const VAULT_FOLDER_NAME = 'Ledgerly Vault';

export interface DirectDriveToken {
  accessToken: string;
  expiresAt: number; // unix ms
  email?: string;
}

export interface DirectDriveMeta {
  folderId?: string;
  folderName: string;
  folderWebUrl?: string;
  autoSyncOnChange: boolean;
  lastSyncedAt?: string;
  lastError?: string;
  fileIdsByWorkspace: Record<string, string>; // workspaceId -> JSON backup Drive fileId
  sheetIdsByWorkspace: Record<string, string>; // workspaceId -> Google Sheet fileId
  sheetUrlsByWorkspace: Record<string, string>; // workspaceId -> Google Sheet direct URL
}

export function isSupabaseOutageOrQuotaError(error: { message?: string; code?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  const status = Number(error.status ?? 0);
  if (status === 402 || status === 429 || status === 503 || status === 504 || status === 507 || status >= 500) {
    return true;
  }
  const msg = `${error.message ?? ''} ${error.code ?? ''}`.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('project is paused') ||
    msg.includes('inactive') ||
    msg.includes('quota') ||
    msg.includes('disk full') ||
    msg.includes('storage limit') ||
    msg.includes('53100') || // Postgres disk_full
    msg.includes('57p01') || // admin_shutdown
    msg.includes('timeout')
  );
}

export function loadDirectDriveToken(): DirectDriveToken | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRIVE_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DirectDriveToken;
    if (!parsed.accessToken || parsed.expiresAt <= Date.now() + 30_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDirectDriveToken(token: DirectDriveToken | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!token) localStorage.removeItem(DRIVE_TOKEN_KEY);
    else localStorage.setItem(DRIVE_TOKEN_KEY, JSON.stringify(token));
  } catch {
    // ignore
  }
}

export function loadDirectDriveMeta(): DirectDriveMeta {
  const fallback: DirectDriveMeta = {
    folderName: VAULT_FOLDER_NAME,
    autoSyncOnChange: true,
    fileIdsByWorkspace: {},
    sheetIdsByWorkspace: {},
    sheetUrlsByWorkspace: {},
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(DRIVE_META_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<DirectDriveMeta>) };
  } catch {
    return fallback;
  }
}

export function saveDirectDriveMeta(meta: DirectDriveMeta): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DRIVE_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

/**
 * Initiates a direct browser OAuth 2.0 token flow (drive.file scope only — least privilege).
 * Zero backend required; works even when Supabase is paused or unreachable.
 */
export function startDirectGoogleDriveAuth(loginHint?: string | null, customClientId?: string): boolean {
  const clientId = (customClientId || GOOGLE_CLIENT_ID || '').trim();
  if (!clientId || typeof window === 'undefined') return false;
  const redirectUri = GOOGLE_REDIRECT_URI || `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    include_granted_scopes: 'true',
    scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
    state: 'ledgerly_direct_drive',
  });
  if (loginHint) params.set('login_hint', loginHint);
  window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  return true;
}

/**
 * Parses direct Google Drive OAuth token from URL hash (#access_token=...&state=ledgerly_direct_drive).
 */
export async function handleDirectDriveAuthHash(): Promise<DirectDriveToken | null> {
  if (typeof window === 'undefined' || !window.location.hash.includes('access_token=')) return null;
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (hashParams.get('state') !== 'ledgerly_direct_drive') return null;

  const accessToken = hashParams.get('access_token');
  const expiresIn = Number(hashParams.get('expires_in') || 3600);
  window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
  if (!accessToken) return null;

  let email: string | undefined;
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as { email?: string };
      email = info.email;
    }
  } catch {
    // ignore
  }

  const token: DirectDriveToken = {
    accessToken,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
    email,
  };
  saveDirectDriveToken(token);
  return token;
}

async function ensureVaultFolder(accessToken: string, meta: DirectDriveMeta): Promise<DirectDriveMeta> {
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  if (meta.folderId) {
    const check = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(meta.folderId)}?fields=id,name,trashed,webViewLink`,
      { headers },
    );
    if (check.ok) {
      const found = (await check.json()) as { id: string; trashed?: boolean; webViewLink?: string };
      if (!found.trashed) {
        return { ...meta, folderId: found.id, folderWebUrl: found.webViewLink ?? meta.folderWebUrl };
      }
    }
  }

  // Search existing "Ledgerly Vault" folder created by Ledgerly
  const q = encodeURIComponent(
    `name='${VAULT_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=1`,
    { headers },
  );
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: Array<{ id: string; webViewLink?: string }> };
    if (data.files?.[0]?.id) {
      const updated = {
        ...meta,
        folderId: data.files[0].id,
        folderName: VAULT_FOLDER_NAME,
        folderWebUrl: data.files[0].webViewLink,
      };
      saveDirectDriveMeta(updated);
      return updated;
    }
  }

  // Create fresh "Ledgerly Vault" folder
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: VAULT_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) throw new Error(`Could not create Drive folder: ${await createRes.text()}`);
  const created = (await createRes.json()) as { id: string; webViewLink?: string };
  const updated = {
    ...meta,
    folderId: created.id,
    folderName: VAULT_FOLDER_NAME,
    folderWebUrl: created.webViewLink,
  };
  saveDirectDriveMeta(updated);
  return updated;
}

/**
 * Syncs a workspace snapshot directly to Google Drive inside "Ledgerly Vault".
 * Updates the workspace's live file in-place (zero duplicate clutter) and optionally
 * writes a dated snapshot copy.
 */
export async function syncSnapshotToDirectDrive(
  snapshot: WorkspaceSnapshot,
  datedCopy = false,
  sharedCloudIds?: { folderId?: string | null; spreadsheetId?: string | null },
): Promise<{ fileId: string; sheetId?: string; sheetUrl?: string; meta: DirectDriveMeta }> {
  const token = loadDirectDriveToken();
  if (!token) throw new Error('Refresh your Google Drive session on this device to sync.');

  const localMeta = loadDirectDriveMeta();
  const seededMeta: DirectDriveMeta = {
    ...localMeta,
    folderId: sharedCloudIds?.folderId || localMeta.folderId,
    sheetIdsByWorkspace:
      sharedCloudIds?.spreadsheetId
        ? { ...(localMeta.sheetIdsByWorkspace ?? {}), [snapshot.workspace.id]: sharedCloudIds.spreadsheetId }
        : localMeta.sheetIdsByWorkspace ?? {},
  };

  const meta = await ensureVaultFolder(token.accessToken, seededMeta);
  const folderId = meta.folderId!;
  const jsonContent = JSON.stringify(snapshot, null, 2);

  const fileName = datedCopy
    ? `ledgerly-snapshot-${snapshot.workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json`
    : `ledgerly-workspace-${snapshot.workspace.id}.json`;

  let existingFileId = datedCopy ? undefined : meta.fileIdsByWorkspace[snapshot.workspace.id];

  // If no cached fileId, search inside Ledgerly Vault to prevent duplicates across devices
  if (!datedCopy && !existingFileId) {
    const q = encodeURIComponent(`name='${fileName}' and '${folderId}' in parents and trashed=false`);
    const findRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`,
      { headers: { Authorization: `Bearer ${token.accessToken}` } },
    );
    if (findRes.ok) {
      const data = (await findRes.json()) as { files?: Array<{ id: string }> };
      existingFileId = data.files?.[0]?.id;
    }
  }

  let fileId: string;

  if (existingFileId) {
    const patchRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: jsonContent,
      },
    );
    if (!patchRes.ok) throw new Error(`Drive update failed: ${await patchRes.text()}`);
    const data = (await patchRes.json()) as { id: string };
    fileId = data.id;
  } else {
    const boundary = `ledgerly_${crypto.randomUUID()}`;
    const metadata = JSON.stringify({ name: fileName, parents: [folderId] });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonContent}\r\n` +
      `--${boundary}--`;
    const upRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );
    if (!upRes.ok) throw new Error(`Drive upload failed: ${await upRes.text()}`);
    const data = (await upRes.json()) as { id: string };
    fileId = data.id;
  }

  // Also upload/update a formatted multi-tab Google Sheet (converted from Excel .xlsx)
  // right inside Ledgerly Vault so the user can open and view it directly in Google Sheets!
  let sheetId = datedCopy ? undefined : meta.sheetIdsByWorkspace?.[snapshot.workspace.id];
  let sheetUrl = datedCopy ? undefined : meta.sheetUrlsByWorkspace?.[snapshot.workspace.id];

  try {
    const xlsxBuffer = await buildLedgerlyWorkbookBuffer({
      workspace: snapshot.workspace,
      projects: snapshot.projects,
      categories: snapshot.categories,
      contacts: snapshot.contacts,
      transactions: snapshot.transactions,
      obligations: snapshot.obligations,
      reportTitle: snapshot.workspace.name,
    });
    const sheetTitle = datedCopy
      ? `${snapshot.workspace.name} — Backup ${new Date().toISOString().slice(0, 10)}`
      : `Ledgerly — ${snapshot.workspace.name}`;

    const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    if (!datedCopy && !sheetId) {
      const qSheet = encodeURIComponent(
        `name='${sheetTitle.replace(/'/g, "\\'")}' and '${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`,
      );
      const findSheet = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${qSheet}&fields=files(id,webViewLink)&pageSize=1`,
        { headers: { Authorization: `Bearer ${token.accessToken}` } },
      );
      if (findSheet.ok) {
        const d = (await findSheet.json()) as { files?: Array<{ id: string; webViewLink?: string }> };
        sheetId = d.files?.[0]?.id;
        sheetUrl = d.files?.[0]?.webViewLink;
      }
    }

    if (sheetId) {
      const patchSheet = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(sheetId)}?uploadType=media&fields=id,webViewLink`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token.accessToken}`,
            'Content-Type': xlsxMime,
          },
          body: xlsxBuffer,
        },
      );
      if (patchSheet.ok) {
        const updatedSheet = (await patchSheet.json()) as { id: string; webViewLink?: string };
        sheetId = updatedSheet.id;
        sheetUrl = updatedSheet.webViewLink ?? sheetUrl;
      }
    } else {
      const boundary = `ledgerly_xlsx_${crypto.randomUUID()}`;
      const metaPart = new TextEncoder().encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
          JSON.stringify({
            name: sheetTitle,
            mimeType: 'application/vnd.google-apps.spreadsheet',
            parents: [folderId],
          }) +
          `\r\n--${boundary}\r\nContent-Type: ${xlsxMime}\r\n\r\n`,
      );
      const endPart = new TextEncoder().encode(`\r\n--${boundary}--`);
      const combined = new Uint8Array(metaPart.byteLength + xlsxBuffer.byteLength + endPart.byteLength);
      combined.set(metaPart, 0);
      combined.set(new Uint8Array(xlsxBuffer), metaPart.byteLength);
      combined.set(endPart, metaPart.byteLength + xlsxBuffer.byteLength);

      const createSheet = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token.accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: combined,
        },
      );
      if (createSheet.ok) {
        const createdSheet = (await createSheet.json()) as { id: string; webViewLink?: string };
        sheetId = createdSheet.id;
        sheetUrl = createdSheet.webViewLink;
      }
    }
  } catch {
    // JSON backup already succeeded; keep non-blocking
  }

  const nextMeta: DirectDriveMeta = {
    ...meta,
    lastSyncedAt: new Date().toISOString(),
    lastError: undefined,
    fileIdsByWorkspace: datedCopy
      ? meta.fileIdsByWorkspace
      : { ...meta.fileIdsByWorkspace, [snapshot.workspace.id]: fileId },
    sheetIdsByWorkspace:
      !datedCopy && sheetId
        ? { ...(meta.sheetIdsByWorkspace ?? {}), [snapshot.workspace.id]: sheetId }
        : meta.sheetIdsByWorkspace ?? {},
    sheetUrlsByWorkspace:
      !datedCopy && sheetUrl
        ? { ...(meta.sheetUrlsByWorkspace ?? {}), [snapshot.workspace.id]: sheetUrl }
        : meta.sheetUrlsByWorkspace ?? {},
  };
  saveDirectDriveMeta(nextMeta);
  return { fileId, sheetId, sheetUrl, meta: nextMeta };
}

/**
 * Pulls all workspace files from the user's "Ledgerly Vault" Google Drive folder.
 * Enables full cross-device recovery even when Supabase is paused, full, or unconfigured.
 */
export async function pullWorkspacesFromDirectDrive(): Promise<WorkspaceSnapshot[]> {
  const token = loadDirectDriveToken();
  if (!token) throw new Error('Connect Google Drive first to restore workspaces.');

  const meta = await ensureVaultFolder(token.accessToken, loadDirectDriveMeta());
  const folderId = meta.folderId!;
  const q = encodeURIComponent(
    `'${folderId}' in parents and name contains 'ledgerly-workspace-' and trashed=false`,
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`,
    { headers: { Authorization: `Bearer ${token.accessToken}` } },
  );
  if (!listRes.ok) throw new Error(`Could not list Drive vault: ${await listRes.text()}`);
  const listData = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };

  const restored: WorkspaceSnapshot[] = [];
  for (const file of listData.files ?? []) {
    const dlRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
      { headers: { Authorization: `Bearer ${token.accessToken}` } },
    );
    if (!dlRes.ok) continue;
    try {
      const text = await dlRes.text();
      restored.push(parseAndValidateSnapshot(text));
    } catch {
      // skip non-snapshot files
    }
  }
  return restored;
}

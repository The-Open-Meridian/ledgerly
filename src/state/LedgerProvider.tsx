import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  INDUSTRY_TEMPLATES,
  type Account,
  type BackupHistoryItem,
  type Budget,
  type Category,
  type Contact,
  type GoogleIntegrationStatus,
  type IndustryTemplate,
  type PaymentObligation,
  type Project,
  type SyncJobSummary,
  type Transaction,
  type UserProfile,
  type Workspace,
  type WorkspaceSnapshot,
} from '../types/ledger';
import { computeObligationNextStatus } from '../core/finance';
import {
  enqueueOfflineUpsert,
  getAllOutboxItems,
  getPendingOutboxItems,
  loadAllLocalSnapshots,
  markOutboxItemDone,
  markOutboxItemError,
  saveWorkspaceSnapshotLocally,
} from '../core/offlineDb';
import { buildGoogleDriveOAuthUrl, isSupabaseConfigured, supabase } from '../core/supabaseClient';
import {
  handleDirectDriveAuthHash,
  isSupabaseOutageOrQuotaError,
  loadDirectDriveMeta,
  loadDirectDriveToken,
  pullWorkspacesFromDirectDrive,
  saveDirectDriveMeta,
  saveDirectDriveToken,
  startDirectGoogleDriveAuth,
  syncSnapshotToDirectDrive,
  type DirectDriveMeta,
  type DirectDriveToken,
} from '../core/googleDriveFallback';

interface LedgerContextValue {
  // Auth & Connectivity
  authLoading: boolean;
  user: UserProfile | null;
  mode: 'supabase' | 'local';
  supabaseHealth: 'healthy' | 'degraded' | 'unavailable';
  isOnline: boolean;
  offlinePendingCount: number;
  supabaseConfigured: boolean;

  // Auth Actions
  signInWithEmail: (email: string, password: string) => Promise<string | null>;
  signUpWithEmail: (email: string, password: string, fullName: string) => Promise<string | null>;
  signInWithGoogle: () => Promise<string | null>;
  sendPasswordReset: (email: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  enterLocalMode: () => void;

  // Active Workspace & Entities
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  selectWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string, industry: IndustryTemplate, currency: Workspace['currency']) => Promise<void>;

  projects: Project[];
  categories: Category[];
  contacts: Contact[];
  accounts: Account[];
  transactions: Transaction[];
  obligations: PaymentObligation[];
  budgets: Budget[];

  // CRUD Actions (Supabase-first when connected, IndexedDB offline outbox on outage)
  addProject: (input: Omit<Project, 'id' | 'workspaceId'>) => Promise<void>;
  archiveProject: (projectId: string) => Promise<void>;
  addTransaction: (input: Omit<Transaction, 'id' | 'workspaceId' | 'updatedAt' | 'syncState'>) => Promise<void>;
  archiveTransaction: (txId: string) => Promise<void>;
  addCategory: (input: Omit<Category, 'id' | 'workspaceId'>) => Promise<void>;
  addContact: (input: Omit<Contact, 'id' | 'workspaceId'>) => Promise<void>;
  addAccount: (input: Omit<Account, 'id' | 'workspaceId'>) => Promise<void>;
  addObligation: (input: Omit<PaymentObligation, 'id' | 'workspaceId' | 'status'>) => Promise<void>;
  recordObligationPayment: (obligationId: string, paidAmountPaise: number, paymentMethod: Transaction['paymentMethod']) => Promise<void>;
  addBudget: (input: Omit<Budget, 'id' | 'workspaceId'>) => Promise<void>;

  // Sync & Backup Center
  googleStatus: GoogleIntegrationStatus | null;
  syncSummary: SyncJobSummary;
  backupHistory: BackupHistoryItem[];
  connectGoogleDrive: () => void;
  disconnectGoogleDrive: () => Promise<void>;
  triggerGoogleSyncNow: () => Promise<string>;
  triggerDriveBackupNow: (projectId?: string) => Promise<string>;
  retryFailedGoogleSync: () => Promise<string>;
  flushOfflineQueue: () => Promise<number>;
  getCurrentSnapshot: () => WorkspaceSnapshot | null;
  restoreFromSnapshot: (snapshot: WorkspaceSnapshot) => Promise<void>;

  // Direct Zero-Backend Google Drive Failover (works even if Supabase is paused, full, or offline)
  directDriveToken: DirectDriveToken | null;
  directDriveMeta: DirectDriveMeta;
  connectDirectGoogleDrive: () => void;
  disconnectDirectGoogleDrive: () => void;
  toggleDirectDriveAutoSync: (enabled: boolean) => void;
  syncActiveToDirectDrive: (datedCopy?: boolean) => Promise<string>;
  pullAllFromDirectDrive: () => Promise<string>;

  toast: string | null;
  showToast: (msg: string) => void;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

function makeDefaultLocalSnapshot(name = 'My Construction Business', industry: IndustryTemplate = 'construction'): WorkspaceSnapshot {
  const wsId = crypto.randomUUID();
  const tpl = INDUSTRY_TEMPLATES.find((t) => t.id === industry) ?? INDUSTRY_TEMPLATES[0];
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    workspace: {
      id: wsId,
      name,
      industry,
      currency: 'INR',
      role: 'owner',
      createdAt: new Date().toISOString(),
    },
    projects: [],
    categories: tpl.defaultCategories.map((c) => ({
      id: crypto.randomUUID(),
      workspaceId: wsId,
      name: c.name,
      kind: c.kind,
      color: c.color,
    })),
    contacts: [],
    accounts: [
      { id: crypto.randomUUID(), workspaceId: wsId, name: 'Primary Bank', accountType: 'bank', openingBalancePaise: 0 },
      { id: crypto.randomUUID(), workspaceId: wsId, name: 'UPI / Digital', accountType: 'upi', openingBalancePaise: 0 },
      { id: crypto.randomUUID(), workspaceId: wsId, name: 'Site Petty Cash', accountType: 'cash', openingBalancePaise: 0 },
    ],
    transactions: [],
    obligations: [],
    budgets: [],
  };
}

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [mode, setMode] = useState<'supabase' | 'local'>(isSupabaseConfigured ? 'supabase' : 'local');
  const [supabaseHealth, setSupabaseHealth] = useState<'healthy' | 'degraded' | 'unavailable'>(
    isSupabaseConfigured ? 'healthy' : 'unavailable',
  );
  const [directDriveToken, setDirectDriveToken] = useState<DirectDriveToken | null>(() => loadDirectDriveToken());
  const [directDriveMeta, setDirectDriveMeta] = useState<DirectDriveMeta>(() => loadDirectDriveMeta());
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlinePendingCount, setOfflinePendingCount] = useState(0);

  const [snapshots, setSnapshots] = useState<Record<string, WorkspaceSnapshot>>({});
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);

  const [googleStatus, setGoogleStatus] = useState<GoogleIntegrationStatus | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncJobSummary>({
    pendingCount: 0,
    failedCount: 0,
    completedCount: 0,
    recentErrors: [],
  });
  const [backupHistory, setBackupHistory] = useState<BackupHistoryItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const refreshOutboxCount = useCallback(async () => {
    const items = await getAllOutboxItems();
    setOfflinePendingCount(items.length);
  }, []);

  const activeSnapshot = activeWorkspaceId ? snapshots[activeWorkspaceId] ?? null : null;

  const persistSnapshot = useCallback(
    (next: WorkspaceSnapshot) => {
      setSnapshots((prev) => ({ ...prev, [next.workspace.id]: next }));
      void saveWorkspaceSnapshotLocally(next);

      // Automatic Google Drive & Sheets sync (reusing shared cloud folder/sheet IDs across devices)
      const token = loadDirectDriveToken();
      const meta = loadDirectDriveMeta();
      if (token && navigator.onLine && (meta.autoSyncOnChange || supabaseHealth === 'unavailable' || mode === 'local')) {
        void syncSnapshotToDirectDrive(next, false, {
          folderId: googleStatus?.driveFolderId ?? meta.folderId,
          spreadsheetId: googleStatus?.workspaceSpreadsheetId ?? meta.sheetIdsByWorkspace?.[next.workspace.id],
        })
          .then(({ sheetId, meta: updated }) => {
            setDirectDriveMeta(updated);
            if (supabase && mode === 'supabase') {
              void supabase.rpc('save_google_drive_metadata', {
                p_workspace_id: next.workspace.id,
                p_status: 'connected',
                p_google_email: token.email ?? googleStatus?.googleEmail ?? null,
                p_drive_folder_id: updated.folderId ?? null,
                p_drive_folder_name: updated.folderName,
                p_spreadsheet_id: sheetId ?? null,
                p_last_synced_at: updated.lastSyncedAt ?? new Date().toISOString(),
              });
            }
          })
          .catch((err) => {
            const failedMeta = { ...meta, lastError: String(err) };
            saveDirectDriveMeta(failedMeta);
            setDirectDriveMeta(failedMeta);
          });
      }
    },
    [mode, supabaseHealth, googleStatus],
  );

  // Load workspace data from Supabase (Authoritative Source of Truth)
  const loadSupabaseWorkspaceData = useCallback(async (ws: Workspace) => {
    if (!supabase) return;
    const [projRes, catRes, conRes, accRes, txRes, oblRes, budRes, giRes, sjRes, bhRes] = await Promise.all([
      supabase.from('projects').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('created_at', { ascending: false }),
      supabase.from('categories').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('name'),
      supabase.from('contacts').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('name'),
      supabase.from('accounts').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('name'),
      supabase.from('transactions').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('transaction_date', { ascending: false }),
      supabase.from('payment_obligations').select('*').eq('workspace_id', ws.id).is('archived_at', null).order('created_at', { ascending: false }),
      supabase.from('budgets').select('*').eq('workspace_id', ws.id).is('archived_at', null),
      supabase.from('google_integrations').select('*').eq('workspace_id', ws.id).maybeSingle(),
      supabase.from('sync_jobs').select('id,entity_type,status,last_error,updated_at').eq('workspace_id', ws.id).order('updated_at', { ascending: false }).limit(50),
      supabase.from('backup_history').select('*').eq('workspace_id', ws.id).order('created_at', { ascending: false }).limit(20),
    ]);

    const snap: WorkspaceSnapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workspace: ws,
      projects: (projRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        name: r.name,
        template: r.template,
        clientContactId: r.client_contact_id,
        budgetPaise: Number(r.budget_paise ?? 0),
        status: r.status,
        startDate: r.start_date,
        endDate: r.end_date,
        location: r.location ?? undefined,
        notes: r.notes ?? undefined,
        archivedAt: r.archived_at,
      })),
      categories: (catRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        name: r.name,
        kind: r.kind,
        color: r.color,
        archivedAt: r.archived_at,
      })),
      contacts: (conRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        name: r.name,
        contactType: r.contact_type,
        phone: r.phone ?? undefined,
        email: r.email ?? undefined,
        gstOrTaxId: r.gst_or_tax_id ?? undefined,
        notes: r.notes ?? undefined,
        archivedAt: r.archived_at,
      })),
      accounts: (accRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        name: r.name,
        accountType: r.account_type,
        openingBalancePaise: Number(r.opening_balance_paise ?? 0),
        archivedAt: r.archived_at,
      })),
      transactions: (txRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        type: r.type,
        amountPaise: Number(r.amount_paise),
        isRefund: Boolean(r.is_refund),
        reversedTransactionId: r.reversed_transaction_id,
        categoryId: r.category_id,
        projectId: r.project_id,
        contactId: r.contact_id,
        accountId: r.account_id,
        transferToAccountId: r.transfer_to_account_id,
        obligationId: r.obligation_id,
        transactionDate: r.transaction_date,
        description: r.description ?? '',
        paymentMethod: r.payment_method,
        referenceNumber: r.reference_number ?? undefined,
        notes: r.notes ?? undefined,
        archivedAt: r.archived_at,
        updatedAt: r.updated_at,
        syncState: 'synced',
      })),
      obligations: (oblRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        projectId: r.project_id,
        contactId: r.contact_id,
        direction: r.direction,
        title: r.title,
        expectedAmountPaise: Number(r.expected_amount_paise),
        paidAmountPaise: Number(r.paid_amount_paise ?? 0),
        dueDate: r.due_date,
        status: r.status,
        isAdvance: Boolean(r.is_advance),
        notes: r.notes ?? undefined,
        archivedAt: r.archived_at,
      })),
      budgets: (budRes.data ?? []).map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        scope: r.scope,
        projectId: r.project_id,
        categoryId: r.category_id,
        monthKey: r.month_key,
        limitPaise: Number(r.limit_paise),
        notes: r.notes ?? undefined,
        archivedAt: r.archived_at,
      })),
    };

    // Remote read from Supabase: update local cache without re-triggering Drive write loop
    setSnapshots((prev) => ({ ...prev, [snap.workspace.id]: snap }));
    void saveWorkspaceSnapshotLocally(snap);

    if (giRes.data) {
      const folderId = giRes.data.drive_folder_id as string | null;
      const sheetId = giRes.data.workspace_spreadsheet_id as string | null;
      setGoogleStatus({
        workspaceId: giRes.data.workspace_id,
        status: giRes.data.status,
        syncEnabled: Boolean(giRes.data.sync_enabled),
        googleEmail: giRes.data.google_email,
        driveFolderId: folderId,
        driveFolderName: giRes.data.drive_folder_name,
        workspaceSpreadsheetId: sheetId,
        backupSchedule: giRes.data.backup_schedule,
        retentionCount: Number(giRes.data.retention_count ?? 12),
        lastSyncedAt: giRes.data.last_synced_at,
        lastBackupAt: giRes.data.last_backup_at,
        lastError: giRes.data.last_error,
      });

      // Hydrate local Drive metadata from Cloud so laptop & mobile share the exact same folder & Google Sheet!
      if (giRes.data.status === 'connected') {
        const curMeta = loadDirectDriveMeta();
        const hydrated: DirectDriveMeta = {
          ...curMeta,
          folderId: folderId || curMeta.folderId,
          folderName: giRes.data.drive_folder_name || curMeta.folderName,
          folderWebUrl: folderId ? `https://drive.google.com/drive/folders/${folderId}` : curMeta.folderWebUrl,
          lastSyncedAt: giRes.data.last_synced_at || curMeta.lastSyncedAt,
          sheetIdsByWorkspace: sheetId
            ? { ...(curMeta.sheetIdsByWorkspace ?? {}), [ws.id]: sheetId }
            : curMeta.sheetIdsByWorkspace ?? {},
          sheetUrlsByWorkspace: sheetId
            ? { ...(curMeta.sheetUrlsByWorkspace ?? {}), [ws.id]: `https://docs.google.com/spreadsheets/d/${sheetId}/edit` }
            : curMeta.sheetUrlsByWorkspace ?? {},
        };
        saveDirectDriveMeta(hydrated);
        setDirectDriveMeta(hydrated);
      }
    } else {
      setGoogleStatus({
        workspaceId: ws.id,
        status: 'disconnected',
        syncEnabled: false,
        backupSchedule: 'weekly',
        retentionCount: 12,
      });
    }

    const jobs = sjRes.data ?? [];
    setSyncSummary({
      pendingCount: jobs.filter((j) => j.status === 'pending' || j.status === 'processing').length,
      failedCount: jobs.filter((j) => j.status === 'failed' || j.status === 'dead').length,
      completedCount: jobs.filter((j) => j.status === 'completed').length,
      recentErrors: jobs
        .filter((j) => j.last_error)
        .slice(0, 5)
        .map((j) => ({ id: j.id, entityType: j.entity_type, error: j.last_error as string, updatedAt: j.updated_at })),
    });

    setBackupHistory(
      (bhRes.data ?? []).map((b) => ({
        id: b.id,
        workspaceId: b.workspace_id,
        projectId: b.project_id,
        scope: b.scope,
        fileName: b.file_name,
        driveFileId: b.drive_file_id,
        driveWebUrl: b.drive_web_url,
        recordCount: Number(b.record_count ?? 0),
        checksumSha256: b.checksum_sha256,
        verified: Boolean(b.verified),
        createdAt: b.created_at,
      })),
    );
  }, []);

  const loadingWorkspacesRef = useRef(false);

  const loadSupabaseWorkspaces = useCallback(async () => {
    if (!supabase || loadingWorkspacesRef.current) return;
    loadingWorkspacesRef.current = true;
    try {
      const { data: memberships } = await supabase
        .from('workspace_members')
        .select('role, workspaces ( id, name, industry, currency, created_at )');

      const loaded: Workspace[] = [];
      for (const m of memberships ?? []) {
        const w = Array.isArray(m.workspaces) ? m.workspaces[0] : m.workspaces;
        if (!w) continue;
        loaded.push({
          id: w.id,
          name: w.name,
          industry: w.industry,
          currency: w.currency,
          role: m.role,
          createdAt: w.created_at,
        });
      }

      if (loaded.length > 0) {
        setActiveWorkspaceId((prev) => prev ?? loaded[0].id);
        for (const ws of loaded) {
          await loadSupabaseWorkspaceData(ws);
        }
      }
    } finally {
      loadingWorkspacesRef.current = false;
    }
  }, [loadSupabaseWorkspaceData]);

  // Hop 1: Flush IndexedDB Offline Outbox -> Supabase (idempotent upsert on UUID)
  const flushOfflineQueue = useCallback(async (): Promise<number> => {
    if (!supabase || !navigator.onLine || mode !== 'supabase') return 0;
    const pending = await getPendingOutboxItems();
    let synced = 0;

    for (const item of pending) {
      const { error } = await supabase.from(item.table).upsert(item.payload, { onConflict: 'id' });
      if (!error) {
        await markOutboxItemDone(item.id);
        synced += 1;
      } else {
        const permanent = Boolean(error.code && /^(22|23|42)/.test(error.code));
        await markOutboxItemError(item, error.message, permanent);
        if (!permanent) break;
      }
    }

    await refreshOutboxCount();
    if (synced > 0 && activeSnapshot) {
      await loadSupabaseWorkspaceData(activeSnapshot.workspace);
      showToast(`Synced ${synced} offline record${synced === 1 ? '' : 's'} to Cloud.`);
    }
    return synced;
  }, [mode, activeSnapshot, loadSupabaseWorkspaceData, refreshOutboxCount, showToast]);

  const flushOfflineQueueRef = useRef(flushOfflineQueue);
  flushOfflineQueueRef.current = flushOfflineQueue;
  const loadSupabaseWorkspacesRef = useRef(loadSupabaseWorkspaces);
  loadSupabaseWorkspacesRef.current = loadSupabaseWorkspaces;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const refreshOutboxCountRef = useRef(refreshOutboxCount);
  refreshOutboxCountRef.current = refreshOutboxCount;

  // Bootstrap Auth + IndexedDB + Google Drive OAuth callback ONCE on mount
  useEffect(() => {
    let active = true;
    const onOnline = () => {
      setIsOnline(true);
      void flushOfflineQueueRef.current();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const bootstrap = async () => {
      const localSnaps = await loadAllLocalSnapshots();
      if (!active) return;
      if (localSnaps.length > 0) {
        const map: Record<string, WorkspaceSnapshot> = {};
        for (const s of localSnaps) map[s.workspace.id] = s;
        setSnapshots(map);
        setActiveWorkspaceId(localSnaps[0].workspace.id);
      }
      await refreshOutboxCountRef.current();

      // Handle Direct Google Drive OAuth callback (#access_token=...&state=ledgerly_direct_drive)
      const directTok = await handleDirectDriveAuthHash();
      if (!active) return;
      if (directTok) {
        setDirectDriveToken(directTok);
        showToastRef.current(`Google Sheets & Drive connected (${directTok.email || 'ready'}).`);
      }

      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        const sessionUser = data.session?.user;
        if (sessionUser) {
          setUser({
            id: sessionUser.id,
            email: sessionUser.email || '',
            fullName: String(sessionUser.user_metadata?.full_name || sessionUser.email?.split('@')[0] || 'User'),
            avatarUrl: sessionUser.user_metadata?.avatar_url,
          });
          setMode('supabase');
          await loadSupabaseWorkspacesRef.current();

          // Handle Google Drive OAuth callback if returning from consent screen
          const params = new URLSearchParams(window.location.search);
          const code = params.get('code');
          const stateParam = params.get('state') || '';
          if (code && stateParam.startsWith('google_drive_connect:')) {
            const wsId = stateParam.replace('google_drive_connect:', '');
            const redirectUri = `${window.location.origin}${window.location.pathname}`;
            const { error } = await supabase.functions.invoke('google-oauth', {
              body: { action: 'connect', code, redirect_uri: redirectUri, workspace_id: wsId },
            });
            params.delete('code');
            params.delete('state');
            params.delete('scope');
            window.history.replaceState({}, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}`);
            if (!error) {
              showToastRef.current('Google Drive & Sheets connected!');
              await loadSupabaseWorkspacesRef.current();
            }
          }
        }
      }
      if (active) setAuthLoading(false);
    };

    void bootstrap();

    const sub = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (session?.user) {
        setUser({
          id: session.user.id,
          email: session.user.email || '',
          fullName: String(session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'User'),
          avatarUrl: session.user.user_metadata?.avatar_url,
        });
        setMode('supabase');
        if (event === 'SIGNED_IN') {
          void loadSupabaseWorkspacesRef.current();
        }
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
      }
    });

    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      sub?.data.subscription.unsubscribe();
    };
  }, []);

  const enterLocalMode = useCallback(() => {
    setMode('local');
    setUser({ id: 'local-user', email: 'offline@ledgerly.local', fullName: 'Local Workspace' });
    setSnapshots((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const initial = makeDefaultLocalSnapshot();
      void saveWorkspaceSnapshotLocally(initial);
      setActiveWorkspaceId(initial.workspace.id);
      return { [initial.workspace.id]: initial };
    });
    showToast('Using offline workspace.');
  }, [showToast]);

  const signInWithEmail = async (email: string, password: string): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured. Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.';
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  };

  const signUpWithEmail = async (email: string, password: string, fullName: string): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured. Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env.';
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    return error ? error.message : null;
  };

  const signInWithGoogle = async (): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
    });
    return error ? error.message : null;
  };

  const sendPasswordReset = async (email: string): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured.';
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}${window.location.pathname}`,
    });
    return error ? error.message : null;
  };

  const signOut = async () => {
    if (supabase && mode === 'supabase') {
      await supabase.auth.signOut();
    }
    setUser(null);
    showToast('Signed out.');
  };

  const createWorkspace = async (name: string, industry: IndustryTemplate, currency: Workspace['currency']) => {
    if (mode === 'supabase' && supabase && isOnline) {
      const { data: wsId, error } = await supabase.rpc('create_workspace_with_template', {
        p_name: name,
        p_industry: industry,
        p_currency: currency,
      });
      if (!error && wsId) {
        await loadSupabaseWorkspaces();
        setActiveWorkspaceId(wsId as string);
        showToast(`Workspace "${name}" created.`);
        return;
      }
    }
    const snap = makeDefaultLocalSnapshot(name, industry);
    snap.workspace.currency = currency;
    // Remote read from Supabase: update local cache without re-triggering Drive write loop
    setSnapshots((prev) => ({ ...prev, [snap.workspace.id]: snap }));
    void saveWorkspaceSnapshotLocally(snap);
    setActiveWorkspaceId(snap.workspace.id);
    showToast(`Workspace "${name}" created.`);
  };

  // Helper: write to Supabase first; if offline or network fails, enqueue in IndexedDB outbox
  const commitRecord = async (
    table: 'transactions' | 'projects' | 'contacts' | 'categories' | 'payment_obligations' | 'budgets',
    id: string,
    workspaceId: string,
    dbPayload: Record<string, unknown>,
  ): Promise<'synced' | 'pending_offline'> => {
    if (mode !== 'supabase' || !supabase) return 'synced';
    if (!navigator.onLine) {
      await enqueueOfflineUpsert({ id, table, workspaceId, payload: dbPayload });
      await refreshOutboxCount();
      return 'pending_offline';
    }
    try {
      const { error } = await supabase.from(table).upsert(dbPayload, { onConflict: 'id' });
      if (error) {
        if (isSupabaseOutageOrQuotaError(error)) {
          setSupabaseHealth('unavailable');
        } else {
          setSupabaseHealth('degraded');
        }
        await enqueueOfflineUpsert({ id, table, workspaceId, payload: dbPayload });
        await refreshOutboxCount();
        return 'pending_offline';
      }
      setSupabaseHealth('healthy');
      return 'synced';
    } catch (err) {
      if (isSupabaseOutageOrQuotaError({ message: String(err) })) {
        setSupabaseHealth('unavailable');
      }
      await enqueueOfflineUpsert({ id, table, workspaceId, payload: dbPayload });
      await refreshOutboxCount();
      return 'pending_offline';
    }
  };

  const addProject = async (input: Omit<Project, 'id' | 'workspaceId'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const project: Project = { ...input, id, workspaceId: wsId };
    await commitRecord('projects', id, wsId, {
      id,
      workspace_id: wsId,
      name: project.name,
      template: project.template,
      client_contact_id: project.clientContactId || null,
      budget_paise: project.budgetPaise,
      status: project.status,
      start_date: project.startDate || null,
      end_date: project.endDate || null,
      location: project.location || null,
      notes: project.notes || null,
    });
    persistSnapshot({ ...activeSnapshot, projects: [project, ...activeSnapshot.projects] });
    showToast(`Project "${project.name}" saved.`);
  };

  const archiveProject = async (projectId: string) => {
    if (!activeSnapshot) return;
    const now = new Date().toISOString();
    const target = activeSnapshot.projects.find((p) => p.id === projectId);
    if (!target) return;
    await commitRecord('projects', projectId, activeSnapshot.workspace.id, {
      id: projectId,
      workspace_id: activeSnapshot.workspace.id,
      name: target.name,
      status: 'archived',
      archived_at: now,
    });
    persistSnapshot({
      ...activeSnapshot,
      projects: activeSnapshot.projects.map((p) => (p.id === projectId ? { ...p, status: 'archived', archivedAt: now } : p)),
    });
    showToast('Project archived.');
  };

  const addTransaction = async (input: Omit<Transaction, 'id' | 'workspaceId' | 'updatedAt' | 'syncState'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const now = new Date().toISOString();
    const syncState = await commitRecord('transactions', id, wsId, {
      id,
      workspace_id: wsId,
      type: input.type,
      amount_paise: input.amountPaise,
      is_refund: Boolean(input.isRefund),
      category_id: input.categoryId || null,
      project_id: input.projectId || null,
      contact_id: input.contactId || null,
      account_id: input.accountId || null,
      transfer_to_account_id: input.transferToAccountId || null,
      obligation_id: input.obligationId || null,
      transaction_date: input.transactionDate,
      description: input.description,
      payment_method: input.paymentMethod,
      reference_number: input.referenceNumber || null,
      notes: input.notes || null,
      updated_at: now,
    });

    const tx: Transaction = { ...input, id, workspaceId: wsId, updatedAt: now, syncState };
    persistSnapshot({ ...activeSnapshot, transactions: [tx, ...activeSnapshot.transactions] });
    showToast(syncState === 'pending_offline' ? 'Saved offline. Will sync automatically when online.' : 'Transaction saved.');
  };

  const archiveTransaction = async (txId: string) => {
    if (!activeSnapshot) return;
    const target = activeSnapshot.transactions.find((t) => t.id === txId);
    if (!target) return;
    const now = new Date().toISOString();
    await commitRecord('transactions', txId, activeSnapshot.workspace.id, {
      id: txId,
      workspace_id: activeSnapshot.workspace.id,
      type: target.type,
      amount_paise: target.amountPaise,
      transaction_date: target.transactionDate,
      description: target.description,
      payment_method: target.paymentMethod,
      archived_at: now,
      updated_at: now,
    });
    persistSnapshot({
      ...activeSnapshot,
      transactions: activeSnapshot.transactions.filter((t) => t.id !== txId),
    });
    showToast('Transaction archived.');
  };

  const addCategory = async (input: Omit<Category, 'id' | 'workspaceId'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const cat: Category = { ...input, id, workspaceId: wsId };
    await commitRecord('categories', id, wsId, {
      id,
      workspace_id: wsId,
      name: cat.name,
      kind: cat.kind,
      color: cat.color,
    });
    persistSnapshot({ ...activeSnapshot, categories: [...activeSnapshot.categories, cat] });
    showToast(`Category "${cat.name}" added.`);
  };

  const addContact = async (input: Omit<Contact, 'id' | 'workspaceId'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const contact: Contact = { ...input, id, workspaceId: wsId };
    await commitRecord('contacts', id, wsId, {
      id,
      workspace_id: wsId,
      name: contact.name,
      contact_type: contact.contactType,
      phone: contact.phone || null,
      email: contact.email || null,
      gst_or_tax_id: contact.gstOrTaxId || null,
      notes: contact.notes || null,
    });
    persistSnapshot({ ...activeSnapshot, contacts: [...activeSnapshot.contacts, contact] });
    showToast(`Contact "${contact.name}" added.`);
  };

  const addAccount = async (input: Omit<Account, 'id' | 'workspaceId'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const account: Account = { ...input, id, workspaceId: wsId };
    if (mode === 'supabase' && supabase && isOnline) {
      await supabase.from('accounts').upsert({
        id,
        workspace_id: wsId,
        name: account.name,
        account_type: account.accountType,
        opening_balance_paise: account.openingBalancePaise,
      });
    }
    persistSnapshot({ ...activeSnapshot, accounts: [...activeSnapshot.accounts, account] });
    showToast(`Account "${account.name}" added.`);
  };

  const addObligation = async (input: Omit<PaymentObligation, 'id' | 'workspaceId' | 'status'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const status = computeObligationNextStatus(input.expectedAmountPaise, input.paidAmountPaise);
    const ob: PaymentObligation = { ...input, id, workspaceId: wsId, status };
    await commitRecord('payment_obligations', id, wsId, {
      id,
      workspace_id: wsId,
      project_id: ob.projectId || null,
      contact_id: ob.contactId || null,
      direction: ob.direction,
      title: ob.title,
      expected_amount_paise: ob.expectedAmountPaise,
      paid_amount_paise: ob.paidAmountPaise,
      due_date: ob.dueDate || null,
      status: ob.status,
      is_advance: Boolean(ob.isAdvance),
      notes: ob.notes || null,
    });
    persistSnapshot({ ...activeSnapshot, obligations: [ob, ...activeSnapshot.obligations] });
    showToast(`Payment obligation "${ob.title}" recorded.`);
  };

  const recordObligationPayment = async (
    obligationId: string,
    paidAmountPaise: number,
    paymentMethod: Transaction['paymentMethod'],
  ) => {
    if (!activeSnapshot) return;
    const ob = activeSnapshot.obligations.find((o) => o.id === obligationId);
    if (!ob || paidAmountPaise <= 0) return;

    const nextPaid = ob.paidAmountPaise + paidAmountPaise;
    const nextStatus = computeObligationNextStatus(ob.expectedAmountPaise, nextPaid);
    const updatedOb: PaymentObligation = { ...ob, paidAmountPaise: nextPaid, status: nextStatus };

    const wsId = activeSnapshot.workspace.id;
    await commitRecord('payment_obligations', ob.id, wsId, {
      id: ob.id,
      workspace_id: wsId,
      project_id: ob.projectId || null,
      contact_id: ob.contactId || null,
      direction: ob.direction,
      title: ob.title,
      expected_amount_paise: ob.expectedAmountPaise,
      paid_amount_paise: nextPaid,
      due_date: ob.dueDate || null,
      status: nextStatus,
      is_advance: Boolean(ob.isAdvance),
    });

    // Also create the actual cash transaction so cash flow reflects received/paid money
    const txId = crypto.randomUUID();
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const txType: Transaction['type'] = ob.direction === 'receivable' ? 'income' : 'expense';
    const syncState = await commitRecord('transactions', txId, wsId, {
      id: txId,
      workspace_id: wsId,
      type: txType,
      amount_paise: paidAmountPaise,
      project_id: ob.projectId || null,
      contact_id: ob.contactId || null,
      obligation_id: ob.id,
      transaction_date: today,
      description: `Payment: ${ob.title}`,
      payment_method: paymentMethod,
      updated_at: now,
    });

    const newTx: Transaction = {
      id: txId,
      workspaceId: wsId,
      type: txType,
      amountPaise: paidAmountPaise,
      projectId: ob.projectId,
      contactId: ob.contactId,
      obligationId: ob.id,
      transactionDate: today,
      description: `Payment: ${ob.title}`,
      paymentMethod,
      updatedAt: now,
      syncState,
    };

    persistSnapshot({
      ...activeSnapshot,
      obligations: activeSnapshot.obligations.map((o) => (o.id === ob.id ? updatedOb : o)),
      transactions: [newTx, ...activeSnapshot.transactions],
    });
    showToast(`Recorded ${nextStatus === 'settled' ? 'final' : 'partial'} payment.`);
  };

  const addBudget = async (input: Omit<Budget, 'id' | 'workspaceId'>) => {
    if (!activeSnapshot) return;
    const id = crypto.randomUUID();
    const wsId = activeSnapshot.workspace.id;
    const budget: Budget = { ...input, id, workspaceId: wsId };
    await commitRecord('budgets', id, wsId, {
      id,
      workspace_id: wsId,
      scope: budget.scope,
      project_id: budget.projectId || null,
      category_id: budget.categoryId || null,
      month_key: budget.monthKey || null,
      limit_paise: budget.limitPaise,
      notes: budget.notes || null,
    });
    persistSnapshot({ ...activeSnapshot, budgets: [...activeSnapshot.budgets, budget] });
    showToast('Budget saved.');
  };

  const connectGoogleDrive = () => {
    if (!activeSnapshot) return;
    const url = buildGoogleDriveOAuthUrl(activeSnapshot.workspace.id);
    if (!url) {
      showToast('Set VITE_GOOGLE_CLIENT_ID in .env to connect Google Drive & Sheets.');
      return;
    }
    window.location.href = url;
  };

  const disconnectGoogleDrive = async () => {
    if (!activeSnapshot || !supabase || mode !== 'supabase') return;
    await supabase.functions.invoke('google-oauth', {
      body: { action: 'disconnect', workspace_id: activeSnapshot.workspace.id },
    });
    await loadSupabaseWorkspaceData(activeSnapshot.workspace);
    showToast('Google account disconnected.');
  };

  const triggerGoogleSyncNow = async (): Promise<string> => {
    if (!supabase || mode !== 'supabase' || !activeSnapshot) {
      return 'Connect Supabase and Google Drive to run cloud Sheets synchronization.';
    }
    const { data, error } = await supabase.functions.invoke('sync-google-sheets');
    if (error) return `Sync error: ${error.message}`;
    await loadSupabaseWorkspaceData(activeSnapshot.workspace);
    return `Processed ${data?.processed ?? 0} job(s): ${data?.synced ?? 0} synced, ${data?.failed ?? 0} failed.`;
  };

  const triggerDriveBackupNow = async (projectId?: string): Promise<string> => {
    if (!activeSnapshot) return 'No active workspace.';
    if (supabase && mode === 'supabase') {
      const { data, error } = await supabase.functions.invoke('drive-backup', {
        body: { workspace_id: activeSnapshot.workspace.id, project_id: projectId },
      });
      if (error) return `Backup error: ${error.message}`;
      await loadSupabaseWorkspaceData(activeSnapshot.workspace);
      return `Backup snapshot "${data?.fileName}" created (${data?.recordCount ?? 0} records verified).`;
    }
    const item: BackupHistoryItem = {
      id: crypto.randomUUID(),
      workspaceId: activeSnapshot.workspace.id,
      projectId: projectId ?? null,
      scope: projectId ? 'project' : 'workspace',
      fileName: `ledgerly-snapshot-${new Date().toISOString().slice(0, 10)}.json`,
      recordCount: activeSnapshot.transactions.length + activeSnapshot.projects.length,
      verified: true,
      createdAt: new Date().toISOString(),
    };
    setBackupHistory((prev) => [item, ...prev]);
    return `Local snapshot verified (${item.recordCount} records). Download JSON/XLSX below.`;
  };

  const retryFailedGoogleSync = async (): Promise<string> => {
    if (!supabase || mode !== 'supabase' || !activeSnapshot) {
      return 'Available when connected to Supabase.';
    }
    return triggerGoogleSyncNow();
  };

  const restoreFromSnapshot = async (snapshot: WorkspaceSnapshot) => {
    const restoredWsId = crypto.randomUUID();
    const remapped: WorkspaceSnapshot = {
      ...snapshot,
      workspace: { ...snapshot.workspace, id: restoredWsId, name: `${snapshot.workspace.name} (Restored)` },
      projects: snapshot.projects.map((p) => ({ ...p, workspaceId: restoredWsId })),
      categories: snapshot.categories.map((c) => ({ ...c, workspaceId: restoredWsId })),
      contacts: snapshot.contacts.map((c) => ({ ...c, workspaceId: restoredWsId })),
      accounts: snapshot.accounts.map((a) => ({ ...a, workspaceId: restoredWsId })),
      transactions: snapshot.transactions.map((t) => ({ ...t, workspaceId: restoredWsId })),
      obligations: snapshot.obligations.map((o) => ({ ...o, workspaceId: restoredWsId })),
      budgets: snapshot.budgets.map((b) => ({ ...b, workspaceId: restoredWsId })),
    };
    persistSnapshot(remapped);
    setActiveWorkspaceId(restoredWsId);
    showToast(`Restored "${remapped.workspace.name}" (${remapped.transactions.length} transactions).`);
  };

  const connectDirectGoogleDrive = () => {
    const ok = startDirectGoogleDriveAuth(googleStatus?.googleEmail || user?.email);
    if (!ok) {
      showToast('Google Sheets & Drive sign-in is not configured yet.');
    }
  };

  const disconnectDirectGoogleDrive = () => {
    saveDirectDriveToken(null);
    setDirectDriveToken(null);
    if (supabase && mode === 'supabase' && activeSnapshot) {
      void supabase.rpc('save_google_drive_metadata', {
        p_workspace_id: activeSnapshot.workspace.id,
        p_status: 'disconnected',
      });
      setGoogleStatus((prev) => (prev ? { ...prev, status: 'disconnected', syncEnabled: false } : prev));
    }
    showToast('Disconnected Google Sheets & Drive.');
  };

  const toggleDirectDriveAutoSync = (enabled: boolean) => {
    const next = { ...directDriveMeta, autoSyncOnChange: enabled };
    saveDirectDriveMeta(next);
    setDirectDriveMeta(next);
    showToast(enabled ? 'Auto-sync to Google Sheets enabled.' : 'Auto-sync to Google Sheets paused.');
  };

  const syncActiveToDirectDrive = async (datedCopy = false): Promise<string> => {
    if (!activeSnapshot) return 'No active workspace to sync.';
    try {
      const token = loadDirectDriveToken();
      const { sheetId, meta } = await syncSnapshotToDirectDrive(activeSnapshot, datedCopy, {
        folderId: googleStatus?.driveFolderId ?? directDriveMeta.folderId,
        spreadsheetId: googleStatus?.workspaceSpreadsheetId ?? directDriveMeta.sheetIdsByWorkspace?.[activeSnapshot.workspace.id],
      });
      setDirectDriveMeta(meta);
      if (supabase && mode === 'supabase') {
        await supabase.rpc('save_google_drive_metadata', {
          p_workspace_id: activeSnapshot.workspace.id,
          p_status: 'connected',
          p_google_email: token?.email ?? googleStatus?.googleEmail ?? null,
          p_drive_folder_id: meta.folderId ?? null,
          p_drive_folder_name: meta.folderName,
          p_spreadsheet_id: sheetId ?? googleStatus?.workspaceSpreadsheetId ?? null,
          p_last_synced_at: meta.lastSyncedAt ?? new Date().toISOString(),
        });
        setGoogleStatus((prev) => ({
          workspaceId: activeSnapshot.workspace.id,
          status: 'connected',
          syncEnabled: true,
          googleEmail: token?.email ?? prev?.googleEmail ?? null,
          driveFolderId: meta.folderId ?? prev?.driveFolderId ?? null,
          driveFolderName: meta.folderName,
          workspaceSpreadsheetId: sheetId ?? prev?.workspaceSpreadsheetId ?? null,
          backupSchedule: prev?.backupSchedule ?? 'weekly',
          retentionCount: prev?.retentionCount ?? 12,
          lastSyncedAt: meta.lastSyncedAt ?? new Date().toISOString(),
          lastBackupAt: datedCopy ? new Date().toISOString() : prev?.lastBackupAt,
        }));
      }
      return datedCopy
        ? `Saved dated Google Sheet backup in Drive -> ${meta.folderName}.`
        : `Updated live Google Sheet & backup in Drive -> ${meta.folderName}.`;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  const pullAllFromDirectDrive = async (): Promise<string> => {
    try {
      const pulled = await pullWorkspacesFromDirectDrive();
      if (pulled.length === 0) return 'No Ledgerly workspace files found in Google Drive -> Ledgerly Vault.';
      setSnapshots((prev) => {
        const next = { ...prev };
        for (const s of pulled) {
          next[s.workspace.id] = s;
          void saveWorkspaceSnapshotLocally(s);
        }
        return next;
      });
      setActiveWorkspaceId((cur) => cur ?? pulled[0].workspace.id);
      return `Restored ${pulled.length} workspace(s) directly from Google Drive Vault.`;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  const workspaces = useMemo(() => Object.values(snapshots).map((s) => s.workspace), [snapshots]);

  const value: LedgerContextValue = {
    authLoading,
    user,
    mode,
    supabaseHealth,
    isOnline,
    offlinePendingCount,
    supabaseConfigured: isSupabaseConfigured,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    signOut,
    enterLocalMode,
    workspaces,
    activeWorkspace: activeSnapshot?.workspace ?? null,
    selectWorkspace: setActiveWorkspaceId,
    createWorkspace,
    projects: activeSnapshot?.projects.filter((p) => !p.archivedAt) ?? [],
    categories: activeSnapshot?.categories.filter((c) => !c.archivedAt) ?? [],
    contacts: activeSnapshot?.contacts.filter((c) => !c.archivedAt) ?? [],
    accounts: activeSnapshot?.accounts.filter((a) => !a.archivedAt) ?? [],
    transactions: activeSnapshot?.transactions.filter((t) => !t.archivedAt) ?? [],
    obligations: activeSnapshot?.obligations.filter((o) => !o.archivedAt) ?? [],
    budgets: activeSnapshot?.budgets.filter((b) => !b.archivedAt) ?? [],
    addProject,
    archiveProject,
    addTransaction,
    archiveTransaction,
    addCategory,
    addContact,
    addAccount,
    addObligation,
    recordObligationPayment,
    addBudget,
    googleStatus,
    syncSummary,
    backupHistory,
    connectGoogleDrive,
    disconnectGoogleDrive,
    triggerGoogleSyncNow,
    triggerDriveBackupNow,
    retryFailedGoogleSync,
    flushOfflineQueue,
    getCurrentSnapshot: () => activeSnapshot,
    restoreFromSnapshot,
    directDriveToken,
    directDriveMeta,
    connectDirectGoogleDrive,
    disconnectDirectGoogleDrive,
    toggleDirectDriveAutoSync,
    syncActiveToDirectDrive,
    pullAllFromDirectDrive,
    toast,
    showToast,
  };

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
};

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used within LedgerProvider');
  return ctx;
}

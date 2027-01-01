import React, { useState } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  LogOut,
  Plus,
  RefreshCw,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useLedger } from '../state/LedgerProvider';
import { downloadJsonSnapshot, exportLedgerlyWorkbook, parseAndValidateSnapshot } from '../core/excelExport';
import { INDUSTRY_TEMPLATES, type AccountType, type ContactType, type IndustryTemplate, type Workspace } from '../types/ledger';

export const ContactsPage: React.FC = () => {
  const { contacts, addContact } = useLedger();
  const [name, setName] = useState('');
  const [type, setType] = useState<ContactType>('client');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addContact({
      name: name.trim(),
      contactType: type,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
    });
    setName('');
    setPhone('');
    setEmail('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1C1F1D]">Contacts</h1>
        <p className="text-sm text-[#5C635E]">Clients, suppliers, subcontractors, and workers linked to your ledger.</p>
      </div>

      <form onSubmit={handleAdd} className="rounded-2xl bg-white border border-[#E5DFD0] p-5 grid sm:grid-cols-5 gap-3">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
          className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ContactType)}
          className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
        >
          <option value="client">Client</option>
          <option value="supplier">Supplier</option>
          <option value="contractor">Contractor</option>
          <option value="worker">Worker</option>
          <option value="other">Other</option>
        </select>
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone (Optional)"
          className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
        />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email (Optional)"
          className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
        >
          <UserPlus className="w-4 h-4" /> Add Contact
        </button>
      </form>

      <div className="rounded-2xl bg-white border border-[#E5DFD0] divide-y divide-[#F3EFE4]">
        {contacts.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C635E]">No contacts added yet.</div>
        ) : (
          contacts.map((c) => (
            <div key={c.id} className="p-4 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-[#1C1F1D]">{c.name}</div>
                <div className="text-xs text-[#5C635E]">
                  {c.phone || 'No phone'} {c.email ? `· ${c.email}` : ''}
                </div>
              </div>
              <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#E7F0EC] text-[#1B4D3E] font-semibold capitalize">
                {c.contactType}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const BackupSyncPage: React.FC = () => {
  const {
    activeWorkspace,
    projects,
    categories,
    contacts,
    transactions,
    obligations,
    mode,
    supabaseHealth,
    isOnline,
    offlinePendingCount,
    googleStatus,
    syncSummary,
    backupHistory,
    connectGoogleDrive,
    disconnectGoogleDrive,
    triggerGoogleSyncNow,
    triggerDriveBackupNow,
    retryFailedGoogleSync,
    flushOfflineQueue,
    getCurrentSnapshot,
    restoreFromSnapshot,
    directDriveToken,
    directDriveMeta,
    connectDirectGoogleDrive,
    disconnectDirectGoogleDrive,
    toggleDirectDriveAutoSync,
    syncActiveToDirectDrive,
    pullAllFromDirectDrive,
    showToast,
  } = useLedger();

  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = parseAndValidateSnapshot(text);
      await restoreFromSnapshot(snapshot);
    } catch (err) {
      showToast(`Restore failed: ${err instanceof Error ? err.message : 'Invalid file'}`);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1C1F1D]">Backup &amp; Sync Center</h1>
        <p className="text-sm text-[#5C635E]">
          Supabase PostgreSQL is your primary database. Google Sheets mirrors changes via a durable outbox; Google
          Drive stores independent dated backups.
        </p>
      </div>

      {/* Hop 1: Offline -> Supabase Queue */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isOnline ? <Cloud className="w-5 h-5 text-[#15803D]" /> : <CloudOff className="w-5 h-5 text-[#B45309]" />}
          <div>
            <div className="text-sm font-bold text-[#1C1F1D]">
              Hop 1: Device Offline Queue → Supabase ({mode === 'supabase' ? supabaseHealth : 'Local Mode'})
            </div>
            <div className="text-xs text-[#5C635E]">
              {isOnline ? 'Online' : 'Offline'} · {offlinePendingCount} record(s) queued locally in IndexedDB
            </div>
          </div>
        </div>
        {offlinePendingCount > 0 && (
          <button
            type="button"
            onClick={() => void flushOfflineQueue()}
            className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            Flush Offline Queue Now
          </button>
        )}
      </div>

      {/* Zero-Dependency Google Drive Failover Vault (No Supabase Required!) */}
      <div className="rounded-2xl bg-[#E7F0EC]/60 border border-[#1B4D3E]/30 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-5 h-5 text-[#1B4D3E]" />
            <div>
              <div className="text-sm font-bold text-[#1C1F1D]">
                Zero-Dependency Google Drive Failover ({directDriveMeta.folderName})
              </div>
              <div className="text-xs text-[#5C635E]">
                {directDriveToken
                  ? `Connected directly as ${directDriveToken.email || 'Google Drive user'} · Works even if Supabase is paused, full, or offline`
                  : 'Connect directly from your browser so Ledgerly auto-syncs to your Google Drive folder with zero Supabase dependency.'}
              </div>
            </div>
          </div>

          {directDriveToken ? (
            <button
              type="button"
              onClick={disconnectDirectGoogleDrive}
              className="px-3.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-semibold text-[#B91C1C]"
            >
              Disconnect Drive Vault
            </button>
          ) : (
            <button
              type="button"
              onClick={connectDirectGoogleDrive}
              className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
            >
              Connect Drive Failover Directly
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#1C1F1D]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={directDriveMeta.autoSyncOnChange}
              onChange={(e) => toggleDirectDriveAutoSync(e.target.checked)}
              className="accent-[#1B4D3E]"
            />
            <span>Auto-sync every change directly to Google Drive ({directDriveMeta.folderName})</span>
          </label>
          {directDriveMeta.lastSyncedAt && (
            <span className="text-[#5C635E]">
              Last Drive Vault sync: <strong>{new Date(directDriveMeta.lastSyncedAt).toLocaleString()}</strong>
            </span>
          )}
          {directDriveMeta.folderWebUrl && (
            <a
              href={directDriveMeta.folderWebUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#1B4D3E] font-semibold hover:underline"
            >
              Open Folder in Drive →
            </a>
          )}
        </div>

        {directDriveToken && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                setBusyMsg('Syncing workspace directly to Google Drive...');
                const msg = await syncActiveToDirectDrive(false);
                setBusyMsg(null);
                showToast(msg);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync to Drive Vault Now
            </button>
            <button
              type="button"
              onClick={async () => {
                setBusyMsg('Saving dated backup copy to Google Drive...');
                const msg = await syncActiveToDirectDrive(true);
                setBusyMsg(null);
                showToast(msg);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DFD0] text-[#1C1F1D] text-xs font-semibold"
            >
              <HardDrive className="w-3.5 h-3.5" /> Save Dated Drive Copy
            </button>
            <button
              type="button"
              onClick={async () => {
                setBusyMsg('Pulling workspaces from Google Drive Vault...');
                const msg = await pullAllFromDirectDrive();
                setBusyMsg(null);
                showToast(msg);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#1B4D3E]/40 text-[#1B4D3E] text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Pull Workspaces from Drive
            </button>
          </div>
        )}
      </div>

      {/* Hop 2: Supabase -> Google Sheets & Drive */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-5 h-5 text-[#1B4D3E]" />
            <div>
              <div className="text-sm font-bold text-[#1C1F1D]">
                Hop 2: Supabase → Google Sheets Mirror &amp; Drive Backups
              </div>
              <div className="text-xs text-[#5C635E]">
                Status:{' '}
                <strong className="capitalize">{googleStatus?.status ?? 'disconnected'}</strong>
                {googleStatus?.googleEmail ? ` (${googleStatus.googleEmail})` : ''}
                {googleStatus?.driveFolderName ? ` · Folder: ${googleStatus.driveFolderName}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {googleStatus?.status === 'connected' ? (
              <button
                type="button"
                onClick={() => void disconnectGoogleDrive()}
                className="px-3.5 py-2 rounded-xl border border-[#E5DFD0] text-xs font-semibold text-[#B91C1C]"
              >
                Disconnect Google
              </button>
            ) : (
              <button
                type="button"
                onClick={connectGoogleDrive}
                className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
              >
                Connect Google Account
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#FAF7F0] p-3">
            <div className="text-[#5C635E]">Pending Sync Jobs</div>
            <div className="text-lg font-bold tabular-nums text-[#1C1F1D]">{syncSummary.pendingCount}</div>
          </div>
          <div className="rounded-xl bg-[#FAF7F0] p-3">
            <div className="text-[#5C635E]">Failed Sync Jobs</div>
            <div className="text-lg font-bold tabular-nums text-[#B91C1C]">{syncSummary.failedCount}</div>
          </div>
          <div className="rounded-xl bg-[#FAF7F0] p-3">
            <div className="text-[#5C635E]">Last Sync</div>
            <div className="text-xs font-semibold text-[#1C1F1D] mt-1">
              {googleStatus?.lastSyncedAt ? new Date(googleStatus.lastSyncedAt).toLocaleString() : 'Not yet'}
            </div>
          </div>
          <div className="rounded-xl bg-[#FAF7F0] p-3">
            <div className="text-[#5C635E]">Last Drive Backup</div>
            <div className="text-xs font-semibold text-[#1C1F1D] mt-1">
              {googleStatus?.lastBackupAt ? new Date(googleStatus.lastBackupAt).toLocaleString() : 'Not yet'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              setBusyMsg('Running Sheets sync...');
              const res = await triggerGoogleSyncNow();
              setBusyMsg(null);
              showToast(res);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E7F0EC] text-[#1B4D3E] text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync Sheets Now
          </button>
          <button
            type="button"
            onClick={async () => {
              setBusyMsg('Creating verified backup snapshot...');
              const res = await triggerDriveBackupNow();
              setBusyMsg(null);
              showToast(res);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            <HardDrive className="w-3.5 h-3.5" /> Backup Snapshot Now
          </button>
          {syncSummary.failedCount > 0 && (
            <button
              type="button"
              onClick={async () => showToast(await retryFailedGoogleSync())}
              className="px-3.5 py-2 rounded-xl border border-[#B91C1C]/40 text-[#B91C1C] text-xs font-semibold"
            >
              Retry Failed Syncs
            </button>
          )}
        </div>
        {busyMsg && <p className="text-xs text-[#1B4D3E] font-medium">{busyMsg}</p>}
      </div>

      {/* Downloadable XLSX & JSON Backup / Restore */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
        <h2 className="text-sm font-bold text-[#1C1F1D]">Independent Downloads &amp; Backup Restoration</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              if (!activeWorkspace) return;
              await exportLedgerlyWorkbook({
                workspace: activeWorkspace,
                projects,
                categories,
                contacts,
                transactions,
                obligations,
              });
              showToast('Downloaded full workspace Excel (.xlsx) workbook.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Export Workspace Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => {
              const snap = getCurrentSnapshot();
              if (snap) {
                const fn = downloadJsonSnapshot(snap);
                showToast(`Downloaded backup ${fn}`);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#E5DFD0] text-xs font-semibold text-[#1C1F1D]"
          >
            <Download className="w-4 h-4" /> Download JSON Backup
          </button>

          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FAF7F0] border border-[#E5DFD0] text-xs font-semibold text-[#1B4D3E] cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Restore from JSON Backup</span>
            <input type="file" accept="application/json" onChange={handleRestoreFile} className="hidden" />
          </label>
        </div>

        {backupHistory.length > 0 && (
          <div className="divide-y divide-[#F3EFE4] text-xs pt-2">
            {backupHistory.map((b) => (
              <div key={b.id} className="py-2 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-[#1C1F1D]">{b.fileName}</div>
                  <div className="text-[#5C635E]">
                    {new Date(b.createdAt).toLocaleString()} · {b.recordCount} records ·{' '}
                    {b.verified ? 'Verified' : 'Unverified'}
                  </div>
                </div>
                {b.driveWebUrl && (
                  <a
                    href={b.driveWebUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#1B4D3E] font-semibold hover:underline"
                  >
                    Open in Drive
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const {
    user,
    workspaces,
    activeWorkspace,
    selectWorkspace,
    createWorkspace,
    categories,
    accounts,
    addCategory,
    addAccount,
    signOut,
  } = useLedger();

  const [wsName, setWsName] = useState('');
  const [wsIndustry, setWsIndustry] = useState<IndustryTemplate>('construction');
  const [wsCurrency, setWsCurrency] = useState<Workspace['currency']>('INR');

  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<'income' | 'expense'>('expense');

  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('bank');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D]">Settings</h1>
          <p className="text-sm text-[#5C635E]">
            Signed in as <strong>{user?.fullName}</strong> ({user?.email})
          </p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-semibold text-[#B91C1C]"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>

      {/* Workspaces */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
        <h2 className="text-sm font-bold text-[#1C1F1D]">Workspaces</h2>
        <div className="flex flex-wrap gap-2">
          {workspaces.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => selectWorkspace(w.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                w.id === activeWorkspace?.id
                  ? 'bg-[#1B4D3E] text-white border-[#1B4D3E]'
                  : 'bg-[#FAF7F0] text-[#1C1F1D] border-[#E5DFD0]'
              }`}
            >
              {w.name} ({w.role})
            </button>
          ))}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!wsName.trim()) return;
            await createWorkspace(wsName.trim(), wsIndustry, wsCurrency);
            setWsName('');
          }}
          className="grid sm:grid-cols-4 gap-2 pt-2"
        >
          <input
            type="text"
            required
            value={wsName}
            onChange={(e) => setWsName(e.target.value)}
            placeholder="New Workspace Name"
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          />
          <select
            value={wsIndustry}
            onChange={(e) => setWsIndustry(e.target.value as IndustryTemplate)}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          >
            {INDUSTRY_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={wsCurrency}
            onChange={(e) => setWsCurrency(e.target.value as Workspace['currency'])}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          >
            <option value="INR">INR (₹)</option>
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
            <option value="GBP">GBP (£)</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Create Workspace
          </button>
        </form>
      </div>

      {/* Custom Categories */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-3">
        <h2 className="text-sm font-bold text-[#1C1F1D]">Custom Categories ({categories.length})</h2>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <span
              key={c.id}
              className="px-3 py-1 rounded-full text-xs font-medium bg-[#FAF7F0] border border-[#E5DFD0] text-[#1C1F1D]"
            >
              {c.name} <span className="text-[#5C635E]">({c.kind})</span>
            </span>
          ))}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!catName.trim()) return;
            await addCategory({ name: catName.trim(), kind: catKind, color: catKind === 'income' ? '#15803D' : '#1B4D3E' });
            setCatName('');
          }}
          className="flex flex-wrap gap-2 pt-2"
        >
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="Category Name (e.g. Steel, Plumbing, Ads)"
            className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          />
          <select
            value={catKind}
            onChange={(e) => setCatKind(e.target.value as 'income' | 'expense')}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold">
            Add Category
          </button>
        </form>
      </div>

      {/* Accounts */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-3">
        <h2 className="text-sm font-bold text-[#1C1F1D]">Accounts ({accounts.length})</h2>
        <div className="flex flex-wrap gap-2">
          {accounts.map((a) => (
            <span
              key={a.id}
              className="px-3 py-1 rounded-full text-xs font-medium bg-[#E7F0EC] text-[#1B4D3E]"
            >
              {a.name} ({a.accountType})
            </span>
          ))}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!accName.trim()) return;
            await addAccount({ name: accName.trim(), accountType: accType, openingBalancePaise: 0 });
            setAccName('');
          }}
          className="flex flex-wrap gap-2 pt-2"
        >
          <input
            type="text"
            required
            value={accName}
            onChange={(e) => setAccName(e.target.value)}
            placeholder="Account Name (e.g. HDFC Business, Site Cash)"
            className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          />
          <select
            value={accType}
            onChange={(e) => setAccType(e.target.value as AccountType)}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-xs"
          >
            <option value="bank">Bank</option>
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="petty_cash">Petty Cash</option>
            <option value="credit">Credit</option>
          </select>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold">
            Add Account
          </button>
        </form>
      </div>
    </div>
  );
};

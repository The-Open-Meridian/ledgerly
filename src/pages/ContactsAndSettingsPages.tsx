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

  const isCloudConnected = googleStatus?.status === 'connected';
  const isDriveConnectedAnywhere = Boolean(directDriveToken || isCloudConnected);
  const connectedEmail = directDriveToken?.email || googleStatus?.googleEmail;
  const activeSheetUrl =
    (activeWorkspace ? directDriveMeta.sheetUrlsByWorkspace?.[activeWorkspace.id] : undefined) ||
    (googleStatus?.workspaceSpreadsheetId
      ? `https://docs.google.com/spreadsheets/d/${googleStatus.workspaceSpreadsheetId}/edit`
      : undefined);
  const activeFolderUrl =
    directDriveMeta.folderWebUrl ||
    (googleStatus?.driveFolderId ? `https://drive.google.com/drive/folders/${googleStatus.driveFolderId}` : undefined);
  const lastSyncDisplay = directDriveMeta.lastSyncedAt || googleStatus?.lastSyncedAt;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1C1F1D]">Backup &amp; Sync</h1>
        <p className="text-sm text-[#5C635E]">
          Your records stay safely synced in the Cloud and automatically mirrored to Google Sheets &amp; Google Drive across all devices.
        </p>
      </div>

      {/* Cloud Sync Status */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isOnline ? <Cloud className="w-5 h-5 text-[#15803D]" /> : <CloudOff className="w-5 h-5 text-[#B45309]" />}
          <div>
            <div className="text-sm font-bold text-[#1C1F1D]">
              Cloud Sync ({!isOnline ? 'Offline' : mode === 'supabase' && supabaseHealth === 'healthy' ? 'Connected' : isDriveConnectedAnywhere ? 'Synced via Google Drive' : 'Local Only'})
            </div>
            <div className="text-xs text-[#5C635E]">
              {offlinePendingCount > 0
                ? `${offlinePendingCount} offline entry(s) waiting to upload`
                : 'All recent entries are safely saved'}
            </div>
          </div>
        </div>
        {offlinePendingCount > 0 && (
          <button
            type="button"
            onClick={() => void flushOfflineQueue()}
            className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            Sync Pending Now
          </button>
        )}
      </div>

      {/* Google Sheets & Google Drive Live Sync */}
      <div className="rounded-2xl bg-[#E7F0EC]/60 border border-[#1B4D3E]/30 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-5 h-5 text-[#1B4D3E]" />
            <div>
              <div className="text-sm font-bold text-[#1C1F1D]">
                Google Sheets &amp; Drive ({googleStatus?.driveFolderName || directDriveMeta.folderName})
              </div>
              <div className="text-xs text-[#5C635E]">
                {isDriveConnectedAnywhere
                  ? `Connected as ${connectedEmail || 'Google Account'} · All devices sync to this same folder & Google Sheet`
                  : 'Connect your Google Account to keep a live Google Sheet and automatic backups in your Google Drive.'}
              </div>
            </div>
          </div>

          {isDriveConnectedAnywhere ? (
            <button
              type="button"
              onClick={disconnectDirectGoogleDrive}
              className="px-3.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-semibold text-[#B91C1C]"
            >
              Disconnect Google
            </button>
          ) : (
            <button
              type="button"
              onClick={connectDirectGoogleDrive}
              className="px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
            >
              Connect Google Sheets &amp; Drive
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
            <span>Auto-update Google Sheet &amp; Drive backup on every change</span>
          </label>
          {lastSyncDisplay && (
            <span className="text-[#5C635E]">
              Last synced: <strong>{new Date(lastSyncDisplay).toLocaleString()}</strong>
            </span>
          )}
          {activeSheetUrl && (
            <a
              href={activeSheetUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#1B4D3E] font-semibold hover:underline"
            >
              Open Google Sheet →
            </a>
          )}
          {activeFolderUrl && (
            <a
              href={activeFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#1B4D3E] font-semibold hover:underline"
            >
              Open Drive Folder →
            </a>
          )}
        </div>

        {isDriveConnectedAnywhere && (
          <div className="flex flex-wrap gap-2">
            {!directDriveToken ? (
              <button
                type="button"
                onClick={connectDirectGoogleDrive}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Authorize Sync on This Device ({connectedEmail || 'Google'})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    setBusyMsg('Updating your Google Sheet & Drive backup...');
                    const msg = await syncActiveToDirectDrive(false);
                    setBusyMsg(null);
                    showToast(msg);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Sync to Google Sheets Now
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setBusyMsg('Saving dated spreadsheet copy to Google Drive...');
                    const msg = await syncActiveToDirectDrive(true);
                    setBusyMsg(null);
                    showToast(msg);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DFD0] text-[#1C1F1D] text-xs font-semibold"
                >
                  <HardDrive className="w-3.5 h-3.5" /> Save Dated Backup Copy
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setBusyMsg('Restoring workspaces from Google Drive...');
                    const msg = await pullAllFromDirectDrive();
                    setBusyMsg(null);
                    showToast(msg);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#1B4D3E]/40 text-[#1B4D3E] text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" /> Restore from Google Drive
                </button>
              </>
            )}
          </div>
        )}
        {busyMsg && <p className="text-xs text-[#1B4D3E] font-medium">{busyMsg}</p>}
      </div>

      {/* Excel Export & Backup File */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
        <h2 className="text-sm font-bold text-[#1C1F1D]">Excel Export &amp; Local Backup</h2>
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
              showToast('Downloaded full workspace Excel (.xlsx) file.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Download Excel (.xlsx)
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
            <Download className="w-4 h-4" /> Download Backup File
          </button>

          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FAF7F0] border border-[#E5DFD0] text-xs font-semibold text-[#1B4D3E] cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Restore Backup File</span>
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
                    {new Date(b.createdAt).toLocaleString()} · {b.recordCount} records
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

export const SettingsPage: React.FC<{ onOpenContacts?: () => void }> = ({ onOpenContacts }) => {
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
      <div>
        <h1 className="text-2xl font-bold text-[#1C1F1D]">Account &amp; Settings</h1>
        <p className="text-sm text-[#5C635E]">Manage your account, workspaces, contacts, categories, and accounts.</p>
      </div>

      {/* Prominent Account & Sign Out Card (always visible on Mobile & Desktop) */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-bold text-[#1C1F1D]">{user?.fullName || 'Account'}</div>
          <div className="text-xs text-[#5C635E]">{user?.email}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenContacts && (
            <button
              type="button"
              onClick={onOpenContacts}
              className="px-3.5 py-2 rounded-xl bg-[#E7F0EC] text-[#1B4D3E] text-xs font-semibold"
            >
              Manage Contacts
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#B91C1C]/30 bg-white text-xs font-semibold text-[#B91C1C]"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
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

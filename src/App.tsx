import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Cloud,
  CloudOff,
  FolderKanban,
  HardDrive,
  LayoutDashboard,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import { LedgerProvider, useLedger } from './state/LedgerProvider';
import { AuthScreen, WorkspaceOnboarding } from './components/AuthScreen';
import { QuickAddTransactionSheet } from './components/QuickAddTransactionSheet';
import { OverviewPage } from './pages/OverviewPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { BackupSyncPage, ContactsPage, SettingsPage } from './pages/ContactsAndSettingsPages';

type NavKey = 'overview' | 'projects' | 'transactions' | 'reports' | 'contacts' | 'sync' | 'settings';

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'projects', label: 'Projects', icon: FolderKanban },
  { key: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'contacts', label: 'Contacts', icon: Users },
  { key: 'sync', label: 'Backup & Sync', icon: HardDrive },
  { key: 'settings', label: 'Settings', icon: Settings },
];

const LedgerlyShell: React.FC = () => {
  const { authLoading, user, activeWorkspace, isOnline, offlinePendingCount, mode, supabaseHealth, directDriveToken, toast } = useLedger();
  const [nav, setNav] = useState<NavKey>('overview');
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddProjectId, setQuickAddProjectId] = useState<string | undefined>(undefined);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#FAF7F0] flex items-center justify-center text-sm font-medium text-[#1B4D3E]">
        Loading Ledgerly...
      </div>
    );
  }

  if (!user) return <AuthScreen />;
  if (!activeWorkspace) return <WorkspaceOnboarding />;

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C1F1D] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white border-r border-[#E5DFD0] p-5 justify-between">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-9 h-9 rounded-xl bg-[#1B4D3E] text-[#FAF7F0] font-bold flex items-center justify-center text-lg">
              L
            </div>
            <div>
              <div className="text-base font-bold text-[#1C1F1D] leading-tight">Ledgerly</div>
              <div className="text-[11px] text-[#5C635E]">Know where every rupee goes.</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setQuickAddProjectId(undefined);
              setQuickAddOpen(true);
            }}
            className="mt-5 w-full py-2.5 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" /> Quick Entry
          </button>

          <nav className="mt-5 space-y-1">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setNav(key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  nav === key
                    ? 'bg-[#E7F0EC] text-[#1B4D3E] font-semibold'
                    : 'text-[#5C635E] hover:bg-[#FAF7F0] hover:text-[#1C1F1D]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="rounded-xl bg-[#FAF7F0] border border-[#E5DFD0] p-3 text-xs space-y-1">
          <div className="font-semibold text-[#1C1F1D] truncate">{activeWorkspace.name}</div>
          <div className="flex items-center gap-1.5 text-[#5C635E]">
            {isOnline ? <Cloud className="w-3.5 h-3.5 text-[#15803D]" /> : <CloudOff className="w-3.5 h-3.5 text-[#B45309]" />}
            <span>
              {!isOnline
                ? 'Offline'
                : supabaseHealth === 'unavailable' && directDriveToken
                  ? 'Google Drive Synced'
                  : mode === 'supabase'
                    ? 'Cloud Synced'
                    : directDriveToken
                      ? 'Google Drive Synced'
                      : 'Local Mode'}
              {offlinePendingCount > 0 ? ` · ${offlinePendingCount} pending` : ''}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10">
        {/* Mobile Top Header */}
        <header className="md:hidden sticky top-0 z-30 bg-[#FAF7F0]/95 backdrop-blur border-b border-[#E5DFD0] px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#1B4D3E] text-[#FAF7F0] font-bold flex items-center justify-center text-sm shrink-0">
              L
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight">Ledgerly</div>
              <div className="text-[10px] text-[#5C635E] truncate">{activeWorkspace.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setNav('settings')}
              aria-label="Account & Settings"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                nav === 'settings'
                  ? 'bg-[#E7F0EC] border-[#1B4D3E]/40 text-[#1B4D3E]'
                  : 'bg-white border-[#E5DFD0] text-[#1C1F1D]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="max-w-[70px] truncate">{user.fullName.split(' ')[0]}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickAddProjectId(undefined);
                setQuickAddOpen(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </header>

        <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8">
          {nav === 'overview' && (
            <OverviewPage
              onQuickAdd={() => {
                setQuickAddProjectId(undefined);
                setQuickAddOpen(true);
              }}
              onNavigateProjects={() => setNav('projects')}
              onNavigateTransactions={() => setNav('transactions')}
            />
          )}
          {nav === 'projects' && (
            <ProjectsPage
              onQuickAddForProject={(pid) => {
                setQuickAddProjectId(pid);
                setQuickAddOpen(true);
              }}
            />
          )}
          {nav === 'transactions' && (
            <TransactionsPage
              onQuickAdd={() => {
                setQuickAddProjectId(undefined);
                setQuickAddOpen(true);
              }}
            />
          )}
          {nav === 'reports' && <ReportsPage />}
          {nav === 'contacts' && <ContactsPage />}
          {nav === 'sync' && <BackupSyncPage />}
          {nav === 'settings' && <SettingsPage onOpenContacts={() => setNav('contacts')} />}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E5DFD0] grid grid-cols-5 px-1 py-1.5">
        {(['overview', 'projects', 'transactions', 'reports', 'sync'] as NavKey[]).map((key) => {
          const item = NAV_ITEMS.find((n) => n.key === key)!;
          const Icon = item.icon;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setNav(key)}
              className={`flex flex-col items-center py-1 rounded-xl text-[10px] font-medium ${
                nav === key ? 'text-[#1B4D3E] font-bold' : 'text-[#5C635E]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>

      <QuickAddTransactionSheet
        open={quickAddOpen}
        defaultProjectId={quickAddProjectId}
        onClose={() => setQuickAddOpen(false)}
      />

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 px-4 py-2.5 rounded-xl bg-[#1C1F1D] text-[#FAF7F0] text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <LedgerProvider>
    <LedgerlyShell />
  </LedgerProvider>
);

export default App;

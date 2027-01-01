import React, { useState } from 'react';
import { ArrowRight, Building2, CheckCircle2, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { useLedger } from '../state/LedgerProvider';
import { INDUSTRY_TEMPLATES, type IndustryTemplate, type Workspace } from '../types/ledger';

export const AuthScreen: React.FC = () => {
  const {
    supabaseConfigured,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    enterLocalMode,
  } = useLedger();

  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (tab === 'login') {
        const err = await signInWithEmail(email.trim(), password);
        if (err) setError(err);
      } else if (tab === 'register') {
        const err = await signUpWithEmail(email.trim(), password, fullName.trim());
        if (err) setError(err);
        else setMessage('Account created! Check your inbox if email confirmation is enabled, or sign in now.');
      } else {
        const err = await sendPasswordReset(email.trim());
        if (err) setError(err);
        else setMessage('Password recovery email sent.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6 items-stretch">
        {/* Left Brand Panel */}
        <div className="rounded-3xl bg-[#1B4D3E] text-[#FAF7F0] p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-white/10 text-xs font-medium tracking-wide">
              <ShieldCheck className="w-4 h-4 text-[#A7D7C5]" />
              <span>Supabase Primary DB · Offline-First PWA</span>
            </div>
            <h1 className="mt-6 text-3xl font-bold tracking-tight">Ledgerly</h1>
            <p className="mt-2 text-[#D5E6DF] text-base">Know where every rupee goes.</p>
            <p className="mt-4 text-sm text-[#B8D4C9] leading-relaxed">
              Built for construction contractors, freelancers, event teams, and small businesses. Track project
              budgets, labour, materials, client advances, and outstanding payments with automatic Google Sheets sync
              and dated Drive backups.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 text-sm text-[#E7F0EC]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#A7D7C5] shrink-0" />
              <span>Exact integer currency math (zero float drift)</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#A7D7C5] shrink-0" />
              <span>Record site expenses offline; auto-syncs when online</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#A7D7C5] shrink-0" />
              <span>One-click Excel (.xlsx) reports &amp; Google Drive backups</span>
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="rounded-3xl bg-white border border-[#E5DFD0] p-7 flex flex-col justify-center">
          <div className="flex gap-2 p-1 rounded-xl bg-[#F3EFE4] mb-6">
            {(['login', 'register', 'reset'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTab(t);
                  setError(null);
                  setMessage(null);
                }}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition ${
                  tab === t ? 'bg-white text-[#1B4D3E] shadow-xs' : 'text-[#5C635E]'
                }`}
              >
                {t === 'login' ? 'Sign In' : t === 'register' ? 'Register' : 'Recover'}
              </button>
            ))}
          </div>

          {!supabaseConfigured && (
            <div className="mb-4 rounded-xl bg-[#FAF7F0] border border-[#E5DFD0] p-3 text-xs text-[#5C635E]">
              Supabase credentials are not configured in <code className="font-mono">.env</code> yet. You can start
              immediately in persistent local IndexedDB mode below, or add{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> &amp;{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-[#5C635E] mb-1">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#5C635E] absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajesh Sharma"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#5C635E] absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
                />
              </div>
            </div>

            {tab !== 'reset' && (
              <div>
                <label className="block text-xs font-semibold text-[#5C635E] mb-1">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#5C635E] absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
                  />
                </div>
              </div>
            )}

            {error && <p className="text-xs text-[#B91C1C] font-medium">{error}</p>}
            {message && <p className="text-xs text-[#15803D] font-medium">{message}</p>}

            <button
              type="submit"
              disabled={busy || !supabaseConfigured}
              className="w-full py-2.5 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              <span>
                {tab === 'login' ? 'Sign In' : tab === 'register' ? 'Create Account' : 'Send Recovery Link'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {supabaseConfigured && (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="mt-3 w-full py-2.5 rounded-xl border border-[#E5DFD0] hover:bg-[#FAF7F0] text-sm font-semibold text-[#1C1F1D] transition"
            >
              Continue with Google
            </button>
          )}

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#E5DFD0]" />
            <span className="text-[11px] uppercase tracking-wider text-[#5C635E]">Or</span>
            <div className="h-px flex-1 bg-[#E5DFD0]" />
          </div>

          <button
            type="button"
            onClick={enterLocalMode}
            className="w-full py-2.5 rounded-xl bg-[#E7F0EC] hover:bg-[#d8e8e1] text-[#1B4D3E] text-sm font-semibold transition"
          >
            Open Persistent Offline Workspace
          </button>
        </div>
      </div>
    </div>
  );
};

export const WorkspaceOnboarding: React.FC = () => {
  const { createWorkspace } = useLedger();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState<IndustryTemplate>('construction');
  const [currency, setCurrency] = useState<Workspace['currency']>('INR');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    await createWorkspace(name.trim(), industry, currency);
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white border border-[#E5DFD0] p-8">
        <div className="w-12 h-12 rounded-2xl bg-[#E7F0EC] text-[#1B4D3E] flex items-center justify-center mb-4">
          <Building2 className="w-6 h-6" />
        </div>
        <h2 className="text-2xl font-bold text-[#1C1F1D]">Create Your First Workspace</h2>
        <p className="mt-1 text-sm text-[#5C635E]">
          Choose an industry template to pre-load editable categories and accounts. You can customize everything later.
        </p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#5C635E] mb-1">Workspace Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sharma Builders, Studio Craft, Personal"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C635E] mb-1">Industry Template</label>
            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value as IndustryTemplate)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
            >
              {INDUSTRY_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C635E] mb-1">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Workspace['currency'])}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-sm font-semibold transition"
          >
            {busy ? 'Creating Workspace...' : 'Create Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
};

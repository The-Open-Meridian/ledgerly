import React, { useMemo, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLedger } from '../state/LedgerProvider';
import {
  computeBudgetStatuses,
  computeCategoryBreakdown,
  computeFinancialSummary,
  computeMonthlySeries,
  computeProjectSummary,
  formatMoney,
  toPaise,
} from '../core/finance';
import { exportLedgerlyWorkbook } from '../core/excelExport';
import type { BudgetScope } from '../types/ledger';

type PeriodPreset = 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'all' | 'custom';

function getPresetDates(preset: PeriodPreset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-indexed
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastDay = (year: number, monthIdx: number) => new Date(year, monthIdx + 1, 0).getDate();

  if (preset === 'this_month') {
    return { from: `${y}-${pad(m + 1)}-01`, to: `${y}-${pad(m + 1)}-${pad(lastDay(y, m))}` };
  }
  if (preset === 'last_month') {
    const lm = m === 0 ? 11 : m - 1;
    const ly = m === 0 ? y - 1 : y;
    return { from: `${ly}-${pad(lm + 1)}-01`, to: `${ly}-${pad(lm + 1)}-${pad(lastDay(ly, lm))}` };
  }
  if (preset === 'this_quarter') {
    const qStart = Math.floor(m / 3) * 3;
    const qEnd = qStart + 2;
    return { from: `${y}-${pad(qStart + 1)}-01`, to: `${y}-${pad(qEnd + 1)}-${pad(lastDay(y, qEnd))}` };
  }
  if (preset === 'this_year') {
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  return { from: '', to: '' };
}

export const ReportsPage: React.FC = () => {
  const {
    activeWorkspace,
    projects,
    categories,
    contacts,
    transactions,
    obligations,
    budgets,
    addBudget,
    showToast,
  } = useLedger();

  const [period, setPeriod] = useState<PeriodPreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [projectId, setProjectId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [catKind, setCatKind] = useState<'expense' | 'income'>('expense');
  const [viewMode, setViewMode] = useState<'category' | 'period' | 'projects'>('category');
  const [exporting, setExporting] = useState(false);

  // Add Budget form
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [bScope, setBScope] = useState<BudgetScope>('category');
  const [bProjectId, setBProjectId] = useState('');
  const [bCategoryId, setBCategoryId] = useState('');
  const [bMonth, setBMonth] = useState(new Date().toISOString().slice(0, 7));
  const [bLimit, setBLimit] = useState('');

  const currency = activeWorkspace?.currency ?? 'INR';
  const resolvedDates = period === 'custom' ? { from: customFrom, to: customTo } : getPresetDates(period);

  const filter = useMemo(
    () => ({
      projectId: projectId || null,
      categoryId: categoryId || null,
      fromDate: resolvedDates.from || null,
      toDate: resolvedDates.to || null,
    }),
    [projectId, categoryId, resolvedDates.from, resolvedDates.to],
  );

  const summary = useMemo(
    () => computeFinancialSummary(transactions, obligations, filter),
    [transactions, obligations, filter],
  );
  const monthly = useMemo(() => computeMonthlySeries(transactions, filter), [transactions, filter]);
  const catBreakdown = useMemo(
    () => computeCategoryBreakdown(transactions, categories, catKind, filter),
    [transactions, categories, catKind, filter],
  );
  const projSummaries = useMemo(
    () => projects.map((p) => computeProjectSummary(p, transactions, obligations)),
    [projects, transactions, obligations],
  );
  const budgetRows = useMemo(
    () => computeBudgetStatuses(budgets, transactions, projects, categories),
    [budgets, transactions, projects, categories],
  );

  const handleExport = async () => {
    if (!activeWorkspace) return;
    setExporting(true);
    try {
      await exportLedgerlyWorkbook({
        workspace: activeWorkspace,
        projects,
        categories,
        contacts,
        transactions,
        obligations,
        filter,
        reportTitle: projectId ? projects.find((p) => p.id === projectId)?.name : 'Financial Report',
      });
      showToast('Formatted Excel (.xlsx) report downloaded.');
    } finally {
      setExporting(false);
    }
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number(bLimit)) return;
    await addBudget({
      scope: bScope,
      projectId: bScope === 'project' ? bProjectId || null : null,
      categoryId: bScope === 'category' ? bCategoryId || null : null,
      monthKey: bScope === 'monthly' ? bMonth : null,
      limitPaise: toPaise(Number(bLimit)),
    });
    setBLimit('');
    setShowBudgetForm(false);
  };

  const PERIOD_OPTIONS: Array<{ id: PeriodPreset; label: string }> = [
    { id: 'this_month', label: 'This Month' },
    { id: 'last_month', label: 'Last Month' },
    { id: 'this_quarter', label: 'Quarter' },
    { id: 'this_year', label: 'This Year' },
    { id: 'all', label: 'All Time' },
    { id: 'custom', label: 'Custom' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D]">Reports</h1>
          <p className="text-sm text-[#5C635E]">Filter by period, category, or project and export clean Excel files.</p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold"
        >
          <Download className="w-4 h-4" />
          <span>{exporting ? 'Generating...' : 'Export Excel (.xlsx)'}</span>
        </button>
      </div>

      {/* Compact Period + Category + Project Filter Bar */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-3.5 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                period === opt.id
                  ? 'bg-[#1B4D3E] text-white'
                  : 'bg-[#FAF7F0] text-[#5C635E] hover:text-[#1C1F1D]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-xs font-medium"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-xs font-medium"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {period === 'custom' && (
            <>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E5DFD0] bg-white text-xs"
              />
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E5DFD0] bg-white text-xs"
              />
            </>
          )}
        </div>
      </div>

      {/* Compact 4-Metric Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
          <div className="text-xs text-[#5C635E]">Income Received</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[#15803D]">
            {formatMoney(summary.totalIncomePaise, currency)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
          <div className="text-xs text-[#5C635E]">Expenses Paid</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[#B91C1C]">
            {formatMoney(summary.totalExpensePaise, currency)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#E7F0EC]/60 border border-[#1B4D3E]/30 p-4">
          <div className="text-xs text-[#5C635E]">Net Cash Flow</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[#1B4D3E]">
            {formatMoney(summary.netCashFlowPaise, currency)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
          <div className="text-xs text-[#5C635E]">Pending (Rec - Pay)</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[#B45309]">
            {formatMoney(summary.outstandingReceivablesPaise - summary.outstandingPayablesPaise, currency)}
          </div>
        </div>
      </div>

      {/* Simple Classification Switcher */}
      <div className="flex gap-1.5 p-1 rounded-xl bg-[#F3EFE4] w-fit">
        {(
          [
            ['category', 'By Category'],
            ['period', 'By Period'],
            ['projects', 'By Project & Budgets'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setViewMode(id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              viewMode === id ? 'bg-white text-[#1B4D3E]' : 'text-[#5C635E]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {viewMode === 'category' && (
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#1C1F1D]">Category Breakdown</h2>
            <div className="flex gap-1 p-0.5 rounded-lg bg-[#F3EFE4] text-xs">
              <button
                type="button"
                onClick={() => setCatKind('expense')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  catKind === 'expense' ? 'bg-white text-[#B91C1C]' : 'text-[#5C635E]'
                }`}
              >
                Expenses
              </button>
              <button
                type="button"
                onClick={() => setCatKind('income')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  catKind === 'income' ? 'bg-white text-[#15803D]' : 'text-[#5C635E]'
                }`}
              >
                Income
              </button>
            </div>
          </div>

          {catBreakdown.length === 0 ? (
            <p className="text-sm text-[#5C635E] py-6 text-center">No {catKind} records in this period.</p>
          ) : (
            <div className="space-y-3">
              {catBreakdown.map((c) => (
                <div key={c.categoryId}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-semibold text-[#1C1F1D]">{c.name}</span>
                    <span className="tabular-nums font-semibold">
                      {formatMoney(c.amountPaise, currency)} ({c.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F3EFE4] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${c.pct}%`, backgroundColor: c.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {viewMode === 'period' && (
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#1C1F1D]">Monthly Cash Flow</h2>
          {monthly.length === 0 ? (
            <p className="text-sm text-[#5C635E] py-6 text-center">No transactions in selected period.</p>
          ) : (
            <>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5DFD0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5C635E' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#5C635E' }} />
                    <Tooltip />
                    <Bar dataKey="income" name="Income" fill="#1B4D3E" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="expense" name="Expenses" fill="#B45309" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="divide-y divide-[#F3EFE4] text-xs">
                {monthly.map((m) => (
                  <div key={m.month} className="py-2 flex items-center justify-between tabular-nums">
                    <span className="font-semibold text-[#1C1F1D]">{m.label}</span>
                    <span className="text-[#15803D]">+{formatMoney(toPaise(m.income), currency)}</span>
                    <span className="text-[#B91C1C]">-{formatMoney(toPaise(m.expense), currency)}</span>
                    <span className="font-bold text-[#1B4D3E]">{formatMoney(toPaise(m.net), currency)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {viewMode === 'projects' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
            <h2 className="text-sm font-bold text-[#1C1F1D] mb-3">Project-Wise Summary</h2>
            {projSummaries.length === 0 ? (
              <p className="text-sm text-[#5C635E]">No projects created yet.</p>
            ) : (
              <div className="divide-y divide-[#F3EFE4] text-xs">
                {projSummaries.map((ps) => (
                  <div key={ps.project.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#1C1F1D]">{ps.project.name}</div>
                      <div className="text-[#5C635E] tabular-nums">
                        In {formatMoney(ps.incomeReceivedPaise, currency)} · Out{' '}
                        {formatMoney(ps.expensesPaidPaise, currency)}
                      </div>
                    </div>
                    <div className="font-bold tabular-nums text-[#1B4D3E]">
                      {formatMoney(ps.cashPositionPaise, currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#1C1F1D]">Budgets vs Actual</h2>
              <button
                type="button"
                onClick={() => setShowBudgetForm((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#E7F0EC] text-[#1B4D3E] text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add Budget
              </button>
            </div>

            {showBudgetForm && (
              <form onSubmit={handleCreateBudget} className="grid sm:grid-cols-4 gap-2 p-3 rounded-xl bg-[#FAF7F0]">
                <select
                  value={bScope}
                  onChange={(e) => setBScope(e.target.value as BudgetScope)}
                  className="px-2.5 py-2 rounded-lg border border-[#E5DFD0] bg-white text-xs"
                >
                  <option value="category">Category Budget</option>
                  <option value="project">Project Budget</option>
                  <option value="monthly">Monthly Budget</option>
                </select>
                {bScope === 'category' && (
                  <select
                    value={bCategoryId}
                    onChange={(e) => setBCategoryId(e.target.value)}
                    className="px-2.5 py-2 rounded-lg border border-[#E5DFD0] bg-white text-xs"
                  >
                    <option value="">Select Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {bScope === 'project' && (
                  <select
                    value={bProjectId}
                    onChange={(e) => setBProjectId(e.target.value)}
                    className="px-2.5 py-2 rounded-lg border border-[#E5DFD0] bg-white text-xs"
                  >
                    <option value="">Select Project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                {bScope === 'monthly' && (
                  <input
                    type="month"
                    value={bMonth}
                    onChange={(e) => setBMonth(e.target.value)}
                    className="px-2.5 py-2 rounded-lg border border-[#E5DFD0] bg-white text-xs"
                  />
                )}
                <input
                  type="number"
                  required
                  value={bLimit}
                  onChange={(e) => setBLimit(e.target.value)}
                  placeholder="Limit (₹)"
                  className="px-2.5 py-2 rounded-lg border border-[#E5DFD0] bg-white text-xs tabular-nums"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#1B4D3E] text-white text-xs font-semibold">
                  Save
                </button>
              </form>
            )}

            {budgetRows.length === 0 ? (
              <p className="text-sm text-[#5C635E]">No custom budgets added yet.</p>
            ) : (
              <div className="space-y-3">
                {budgetRows.map((row) => (
                  <div key={row.budget.id}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-semibold text-[#1C1F1D]">{row.label}</span>
                      <span
                        className={`tabular-nums font-semibold ${row.overBudget ? 'text-[#B91C1C]' : 'text-[#5C635E]'}`}
                      >
                        {formatMoney(row.spentPaise, currency)} / {formatMoney(row.limitPaise, currency)} ({row.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F3EFE4] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.overBudget ? 'bg-[#B91C1C]' : 'bg-[#1B4D3E]'}`}
                        style={{ width: `${Math.min(100, row.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

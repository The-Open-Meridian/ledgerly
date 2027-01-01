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

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [projectId, setProjectId] = useState('');
  const [exporting, setExporting] = useState(false);

  // Add Budget form
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [bScope, setBScope] = useState<BudgetScope>('category');
  const [bProjectId, setBProjectId] = useState('');
  const [bCategoryId, setBCategoryId] = useState('');
  const [bMonth, setBMonth] = useState(new Date().toISOString().slice(0, 7));
  const [bLimit, setBLimit] = useState('');

  const currency = activeWorkspace?.currency ?? 'INR';
  const filter = useMemo(
    () => ({ projectId: projectId || null, fromDate: fromDate || null, toDate: toDate || null }),
    [projectId, fromDate, toDate],
  );

  const summary = useMemo(() => computeFinancialSummary(transactions, obligations, filter), [transactions, obligations, filter]);
  const monthly = useMemo(() => computeMonthlySeries(transactions, filter), [transactions, filter]);
  const catBreakdown = useMemo(
    () => computeCategoryBreakdown(transactions, categories, 'expense', filter),
    [transactions, categories, filter],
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D]">Financial Reports &amp; Budgets</h1>
          <p className="text-sm text-[#5C635E]">Export formatted multi-sheet Excel workbooks for any date range or project.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
          />
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Generating XLSX...' : 'Export Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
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
          <div className="text-xs text-[#5C635E]">Pending Net (Rec - Pay)</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[#B45309]">
            {formatMoney(summary.outstandingReceivablesPaise - summary.outstandingPayablesPaise, currency)}
          </div>
        </div>
      </div>

      {/* Monthly Cash Flow Chart */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
        <h2 className="text-sm font-bold text-[#1C1F1D] mb-4">Monthly Cash Flow</h2>
        {monthly.length === 0 ? (
          <p className="text-sm text-[#5C635E] py-8 text-center">No transactions in selected date range.</p>
        ) : (
          <div className="h-60">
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
        )}
      </div>

      {/* Project-wise Performance & Category Breakdown */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
          <h2 className="text-sm font-bold text-[#1C1F1D] mb-3">Project-Wise Performance</h2>
          {projSummaries.length === 0 ? (
            <p className="text-sm text-[#5C635E]">No projects created yet.</p>
          ) : (
            <div className="divide-y divide-[#F3EFE4] text-xs">
              {projSummaries.map((ps) => (
                <div key={ps.project.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#1C1F1D]">{ps.project.name}</div>
                    <div className="text-[#5C635E] tabular-nums">
                      In {formatMoney(ps.incomeReceivedPaise, currency)} · Out {formatMoney(ps.expensesPaidPaise, currency)}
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

        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
          <h2 className="text-sm font-bold text-[#1C1F1D] mb-3">Expense Category Breakdown</h2>
          {catBreakdown.length === 0 ? (
            <p className="text-sm text-[#5C635E]">No categorized expenses yet.</p>
          ) : (
            <div className="space-y-2.5">
              {catBreakdown.map((c) => (
                <div key={c.categoryId} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1C1F1D]">{c.name}</span>
                  <span className="tabular-nums font-semibold">
                    {formatMoney(c.amountPaise, currency)} ({c.pct}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Budgets vs Actual */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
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
                  <span className={`tabular-nums font-semibold ${row.overBudget ? 'text-[#B91C1C]' : 'text-[#5C635E]'}`}>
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
  );
};

import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  FolderKanban,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLedger } from '../state/LedgerProvider';
import {
  computeCategoryBreakdown,
  computeFinancialSummary,
  computeMonthlySeries,
  filterTransactions,
  formatMoney,
} from '../core/finance';

interface Props {
  onQuickAdd: () => void;
  onNavigateProjects: () => void;
  onNavigateTransactions: () => void;
}

export const OverviewPage: React.FC<Props> = ({
  onQuickAdd,
  onNavigateProjects,
  onNavigateTransactions,
}) => {
  const { activeWorkspace, projects, categories, transactions, obligations } = useLedger();
  const [projectId, setProjectId] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const currency = activeWorkspace?.currency ?? 'INR';
  const filter = useMemo(
    () => ({
      projectId: projectId || null,
      fromDate: fromDate || null,
      toDate: toDate || null,
    }),
    [projectId, fromDate, toDate],
  );

  const summary = useMemo(
    () => computeFinancialSummary(transactions, obligations, filter),
    [transactions, obligations, filter],
  );
  const monthly = useMemo(() => computeMonthlySeries(transactions, filter), [transactions, filter]);
  const catBreakdown = useMemo(
    () => computeCategoryBreakdown(transactions, categories, 'expense', filter),
    [transactions, categories, filter],
  );
  const recentTx = useMemo(() => filterTransactions(transactions, filter).slice(0, 6), [transactions, filter]);
  const activeProjects = useMemo(() => projects.filter((p) => p.status === 'active'), [projects]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D] tracking-tight">Financial Overview</h1>
          <p className="text-sm text-[#5C635E]">
            {activeWorkspace?.name} · Cash-basis truth (transfers &amp; pending bills separated)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-medium text-[#1C1F1D]"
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
            aria-label="From date"
            className="px-2.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="px-2.5 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
          />
          <button
            type="button"
            onClick={onQuickAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold transition"
          >
            <Plus className="w-4 h-4" />
            <span>Add Entry</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          label="Total Income Received"
          value={formatMoney(summary.totalIncomePaise, currency)}
          icon={<ArrowDownLeft className="w-4 h-4 text-[#15803D]" />}
          tone="text-[#15803D]"
        />
        <KpiCard
          label="Total Expenses Paid"
          value={formatMoney(summary.totalExpensePaise, currency)}
          icon={<ArrowUpRight className="w-4 h-4 text-[#B91C1C]" />}
          tone="text-[#B91C1C]"
        />
        <KpiCard
          label="Net Cash Flow"
          value={formatMoney(summary.netCashFlowPaise, currency)}
          icon={<Wallet className="w-4 h-4 text-[#1B4D3E]" />}
          tone={summary.netCashFlowPaise >= 0 ? 'text-[#1B4D3E]' : 'text-[#B91C1C]'}
          highlight
        />
        <KpiCard
          label="Outstanding Receivables"
          value={formatMoney(summary.outstandingReceivablesPaise, currency)}
          icon={<Clock className="w-4 h-4 text-[#B45309]" />}
          tone="text-[#B45309]"
        />
        <KpiCard
          label="Unpaid Expenses (Payables)"
          value={formatMoney(summary.outstandingPayablesPaise, currency)}
          icon={<TrendingUp className="w-4 h-4 text-[#5C635E]" />}
          tone="text-[#1C1F1D]"
        />
        <button
          type="button"
          onClick={onNavigateProjects}
          className="text-left rounded-2xl bg-white border border-[#E5DFD0] hover:border-[#1B4D3E]/40 p-4 transition"
        >
          <div className="flex items-center justify-between text-xs text-[#5C635E] font-medium">
            <span>Active Projects</span>
            <FolderKanban className="w-4 h-4 text-[#4A7C6B]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#1C1F1D]">{activeProjects.length}</div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 rounded-2xl bg-white border border-[#E5DFD0] p-5">
          <h2 className="text-sm font-bold text-[#1C1F1D] mb-4">Monthly Income vs Expenses</h2>
          {monthly.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-[#5C635E]">
              Record income or expenses to see your monthly cash flow chart.
            </div>
          ) : (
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
          )}
        </div>

        <div className="lg:col-span-2 rounded-2xl bg-white border border-[#E5DFD0] p-5">
          <h2 className="text-sm font-bold text-[#1C1F1D] mb-4">Expense Category Breakdown</h2>
          {catBreakdown.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-[#5C635E]">
              No expenses recorded in this period.
            </div>
          ) : (
            <div className="space-y-3">
              {catBreakdown.slice(0, 6).map((item) => (
                <div key={item.categoryId}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-[#1C1F1D]">{item.name}</span>
                    <span className="tabular-nums font-semibold text-[#5C635E]">
                      {formatMoney(item.amountPaise, currency)} ({item.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F3EFE4] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-[#1C1F1D]">Recent Transactions</h2>
          <button
            type="button"
            onClick={onNavigateTransactions}
            className="text-xs font-semibold text-[#1B4D3E] hover:underline"
          >
            View All →
          </button>
        </div>
        {recentTx.length === 0 ? (
          <p className="text-sm text-[#5C635E] py-6 text-center">
            No transactions yet. Tap <strong>Add Entry</strong> to record your first income or expense in under 15 seconds.
          </p>
        ) : (
          <div className="divide-y divide-[#F3EFE4]">
            {recentTx.map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1C1F1D] truncate">
                    {tx.description}
                    {tx.syncState === 'pending_offline' && (
                      <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309]">
                        Offline Pending
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5C635E]">
                    {tx.transactionDate} · {tx.categoryId ? catMap.get(tx.categoryId) ?? 'Category' : tx.type} ·{' '}
                    {tx.paymentMethod.toUpperCase()}
                  </div>
                </div>
                <div
                  className={`text-sm font-bold tabular-nums shrink-0 ${
                    tx.type === 'income'
                      ? 'text-[#15803D]'
                      : tx.type === 'expense'
                        ? 'text-[#B91C1C]'
                        : 'text-[#475569]'
                  }`}
                >
                  {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                  {formatMoney(tx.amountPaise, currency)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string;
  icon: React.ReactNode;
  tone: string;
  highlight?: boolean;
}> = ({ label, value, icon, tone, highlight }) => (
  <div
    className={`rounded-2xl p-4 border ${
      highlight ? 'bg-[#E7F0EC]/60 border-[#1B4D3E]/30' : 'bg-white border-[#E5DFD0]'
    }`}
  >
    <div className="flex items-center justify-between text-xs text-[#5C635E] font-medium">
      <span>{label}</span>
      {icon}
    </div>
    <div className={`mt-2 text-xl sm:text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
  </div>
);

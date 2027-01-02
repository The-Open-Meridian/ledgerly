import type {
  Budget,
  Category,
  PaymentObligation,
  Project,
  Transaction,
} from '../types/ledger';

/** Convert major currency units (e.g. ₹1250.50) to exact integer minor units (paise = 125050). */
export function toPaise(amountMajor: number): number {
  if (!Number.isFinite(amountMajor)) return 0;
  return Math.round(amountMajor * 100);
}

/** Convert integer minor units (paise) back to major currency units for display/export. */
export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatMoney(paise: number, currency: 'INR' | 'USD' | 'EUR' | 'GBP' = 'INR'): string {
  const major = fromPaise(paise);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: major % 1 === 0 ? 0 : 2,
  }).format(major);
}

export interface FinancialFilter {
  projectId?: string | null;
  categoryId?: string | null;
  fromDate?: string | null; // YYYY-MM-DD
  toDate?: string | null; // YYYY-MM-DD
}

export interface FinancialSummary {
  totalIncomePaise: number;
  totalExpensePaise: number;
  netCashFlowPaise: number;
  totalTransfersPaise: number;
  outstandingReceivablesPaise: number;
  outstandingPayablesPaise: number;
}

export function filterTransactions(transactions: Transaction[], filter?: FinancialFilter): Transaction[] {
  return transactions.filter((tx) => {
    if (tx.archivedAt) return false;
    if (filter?.projectId && tx.projectId !== filter.projectId) return false;
    if (filter?.categoryId && tx.categoryId !== filter.categoryId) return false;
    if (filter?.fromDate && tx.transactionDate < filter.fromDate) return false;
    if (filter?.toDate && tx.transactionDate > filter.toDate) return false;
    return true;
  });
}

/**
 * Centralized financial calculation engine.
 * Rules strictly enforced:
 * - Net cash flow = Income received - Expenses paid
 * - Transfers NEVER count as income or expenses
 * - Refunds/reversals subtract from their respective income/expense bucket
 * - Pending income is NEVER counted as received income
 * - Unpaid expenses are NEVER counted as paid expenses
 */
export function computeFinancialSummary(
  transactions: Transaction[],
  obligations: PaymentObligation[],
  filter?: FinancialFilter,
): FinancialSummary {
  const scopedTx = filterTransactions(transactions, filter);
  let totalIncomePaise = 0;
  let totalExpensePaise = 0;
  let totalTransfersPaise = 0;

  for (const tx of scopedTx) {
    const signed = tx.isRefund ? -tx.amountPaise : tx.amountPaise;
    if (tx.type === 'income') totalIncomePaise += signed;
    else if (tx.type === 'expense') totalExpensePaise += signed;
    else if (tx.type === 'transfer') totalTransfersPaise += tx.amountPaise;
  }

  let outstandingReceivablesPaise = 0;
  let outstandingPayablesPaise = 0;

  for (const ob of obligations) {
    if (ob.archivedAt || ob.status === 'cancelled' || ob.status === 'settled') continue;
    if (filter?.projectId && ob.projectId !== filter.projectId) continue;
    const remaining = Math.max(0, ob.expectedAmountPaise - ob.paidAmountPaise);
    if (ob.direction === 'receivable') outstandingReceivablesPaise += remaining;
    else outstandingPayablesPaise += remaining;
  }

  return {
    totalIncomePaise,
    totalExpensePaise,
    netCashFlowPaise: totalIncomePaise - totalExpensePaise,
    totalTransfersPaise,
    outstandingReceivablesPaise,
    outstandingPayablesPaise,
  };
}

export interface ProjectFinancialSummary {
  project: Project;
  incomeReceivedPaise: number;
  expensesPaidPaise: number;
  cashPositionPaise: number;
  outstandingReceivablesPaise: number;
  outstandingPayablesPaise: number;
  budgetUsedPct: number;
  budgetRemainingPaise: number;
}

export function computeProjectSummary(
  project: Project,
  transactions: Transaction[],
  obligations: PaymentObligation[],
): ProjectFinancialSummary {
  const summary = computeFinancialSummary(transactions, obligations, { projectId: project.id });
  const budgetUsedPct =
    project.budgetPaise > 0
      ? Math.round((summary.totalExpensePaise / project.budgetPaise) * 100)
      : 0;

  return {
    project,
    incomeReceivedPaise: summary.totalIncomePaise,
    expensesPaidPaise: summary.totalExpensePaise,
    cashPositionPaise: summary.netCashFlowPaise,
    outstandingReceivablesPaise: summary.outstandingReceivablesPaise,
    outstandingPayablesPaise: summary.outstandingPayablesPaise,
    budgetUsedPct,
    budgetRemainingPaise: project.budgetPaise - summary.totalExpensePaise,
  };
}

export interface MonthlyCashFlowPoint {
  month: string; // YYYY-MM
  label: string;
  income: number; // major units for Recharts
  expense: number;
  net: number;
}

export function computeMonthlySeries(
  transactions: Transaction[],
  filter?: FinancialFilter,
): MonthlyCashFlowPoint[] {
  const scoped = filterTransactions(transactions, filter);
  const buckets = new Map<string, { incomePaise: number; expensePaise: number }>();

  for (const tx of scoped) {
    if (tx.type === 'transfer') continue;
    const month = tx.transactionDate.slice(0, 7);
    const entry = buckets.get(month) ?? { incomePaise: 0, expensePaise: 0 };
    const signed = tx.isRefund ? -tx.amountPaise : tx.amountPaise;
    if (tx.type === 'income') entry.incomePaise += signed;
    else if (tx.type === 'expense') entry.expensePaise += signed;
    buckets.set(month, entry);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      label: month,
      income: fromPaise(v.incomePaise),
      expense: fromPaise(v.expensePaise),
      net: fromPaise(v.incomePaise - v.expensePaise),
    }));
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  color: string;
  amountPaise: number;
  pct: number;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  kind: 'expense' | 'income' = 'expense',
  filter?: FinancialFilter,
): CategoryBreakdownItem[] {
  const scoped = filterTransactions(transactions, filter).filter((t) => t.type === kind);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string, number>();
  let grandTotal = 0;

  for (const tx of scoped) {
    const signed = tx.isRefund ? -tx.amountPaise : tx.amountPaise;
    const cid = tx.categoryId || 'uncategorized';
    totals.set(cid, (totals.get(cid) ?? 0) + signed);
    grandTotal += signed;
  }

  return [...totals.entries()]
    .filter(([, amt]) => amt > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([cid, amountPaise]) => {
      const cat = catMap.get(cid);
      return {
        categoryId: cid,
        name: cat?.name ?? 'Uncategorized',
        color: cat?.color ?? '#4A7C6B',
        amountPaise,
        pct: grandTotal > 0 ? Math.round((amountPaise / grandTotal) * 100) : 0,
      };
    });
}

export interface BudgetStatusRow {
  budget: Budget;
  label: string;
  spentPaise: number;
  limitPaise: number;
  pct: number;
  overBudget: boolean;
}

export function computeBudgetStatuses(
  budgets: Budget[],
  transactions: Transaction[],
  projects: Project[],
  categories: Category[],
): BudgetStatusRow[] {
  const projMap = new Map(projects.map((p) => [p.id, p.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  return budgets
    .filter((b) => !b.archivedAt)
    .map((b) => {
      let spentPaise = 0;
      for (const tx of transactions) {
        if (tx.archivedAt || tx.type !== 'expense') continue;
        const signed = tx.isRefund ? -tx.amountPaise : tx.amountPaise;
        if (b.scope === 'project' && tx.projectId === b.projectId) spentPaise += signed;
        else if (b.scope === 'category' && tx.categoryId === b.categoryId) spentPaise += signed;
        else if (b.scope === 'monthly' && b.monthKey && tx.transactionDate.startsWith(b.monthKey)) spentPaise += signed;
      }

      const label =
        b.scope === 'project'
          ? `Project: ${projMap.get(b.projectId || '') ?? 'Unknown'}`
          : b.scope === 'category'
            ? `Category: ${catMap.get(b.categoryId || '') ?? 'Unknown'}`
            : `Monthly: ${b.monthKey ?? ''}`;

      const pct = b.limitPaise > 0 ? Math.round((spentPaise / b.limitPaise) * 100) : 0;
      return {
        budget: b,
        label,
        spentPaise,
        limitPaise: b.limitPaise,
        pct,
        overBudget: spentPaise > b.limitPaise,
      };
    });
}

export function computeObligationNextStatus(
  expectedPaise: number,
  paidPaise: number,
): PaymentObligation['status'] {
  if (paidPaise <= 0) return 'pending';
  if (paidPaise >= expectedPaise) return 'settled';
  return 'partial';
}

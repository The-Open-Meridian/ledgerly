import type {
  Category,
  Contact,
  PaymentObligation,
  Project,
  Transaction,
  Workspace,
  WorkspaceSnapshot,
} from '../types/ledger';
import {
  computeCategoryBreakdown,
  computeFinancialSummary,
  filterTransactions,
  fromPaise,
  type FinancialFilter,
} from './finance';

export interface ExcelExportOptions {
  workspace: Workspace;
  projects: Project[];
  categories: Category[];
  contacts: Contact[];
  transactions: Transaction[];
  obligations: PaymentObligation[];
  filter?: FinancialFilter;
  reportTitle?: string;
}

/**
 * Builds a professionally formatted multi-sheet XLSX ArrayBuffer using ExcelJS
 * (used for both local .xlsx download and live Google Sheets sync in Drive).
 */
export async function buildLedgerlyWorkbookBuffer(opts: ExcelExportOptions): Promise<ArrayBuffer> {
  const ExcelJSModule = (await import('exceljs/dist/exceljs.min.js')) as unknown as {
    default?: typeof import('exceljs');
    Workbook?: typeof import('exceljs').Workbook;
  };
  const WorkbookCtor = ExcelJSModule.default?.Workbook ?? ExcelJSModule.Workbook;
  if (!WorkbookCtor) throw new Error('Failed to load Excel workbook engine.');

  const wb = new WorkbookCtor();
  wb.creator = 'Ledgerly';
  wb.created = new Date();

  const scopedTx = filterTransactions(opts.transactions, opts.filter);
  const summary = computeFinancialSummary(opts.transactions, opts.obligations, opts.filter);
  const expenseBreakdown = computeCategoryBreakdown(opts.transactions, opts.categories, 'expense', opts.filter);
  const projMap = new Map(opts.projects.map((p) => [p.id, p.name]));
  const catMap = new Map(opts.categories.map((c) => [c.id, c.name]));
  const contactMap = new Map(opts.contacts.map((c) => [c.id, c.name]));
  const numFmt = opts.workspace.currency === 'INR' ? '₹#,##0.00' : '$#,##0.00';

  // 1. Summary Sheet
  const wsSummary = wb.addWorksheet('Summary');
  wsSummary.columns = [
    { header: 'Metric', key: 'metric', width: 32 },
    { header: 'Amount', key: 'amount', width: 22 },
  ];
  wsSummary.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsSummary.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4D3E' } };

  const summaryRows = [
    { metric: 'Workspace', amount: opts.workspace.name },
    { metric: 'Report Scope', amount: opts.reportTitle || 'Full Workspace' },
    { metric: 'Generated At', amount: new Date().toISOString().slice(0, 19).replace('T', ' ') },
    { metric: 'Total Income Received', amount: fromPaise(summary.totalIncomePaise) },
    { metric: 'Total Expenses Paid', amount: fromPaise(summary.totalExpensePaise) },
    { metric: 'Net Cash Flow', amount: fromPaise(summary.netCashFlowPaise) },
    { metric: 'Outstanding Receivables', amount: fromPaise(summary.outstandingReceivablesPaise) },
    { metric: 'Outstanding Payables', amount: fromPaise(summary.outstandingPayablesPaise) },
    { metric: 'Internal Transfers (Excluded from Cash Flow)', amount: fromPaise(summary.totalTransfersPaise) },
  ];
  summaryRows.forEach((r, idx) => {
    const row = wsSummary.addRow(r);
    if (idx >= 3) {
      row.getCell(2).numFmt = numFmt;
      if (idx === 5) row.font = { bold: true };
    }
  });

  // 2. Transactions Sheet
  const wsTx = wb.addWorksheet('Transactions');
  wsTx.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Type', key: 'type', width: 12 },
    { header: 'Project', key: 'project', width: 24 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Contact', key: 'contact', width: 20 },
    { header: 'Description', key: 'description', width: 32 },
    { header: 'Method', key: 'method', width: 14 },
    { header: 'Reference', key: 'ref', width: 18 },
    { header: 'Amount', key: 'amount', width: 18 },
  ];
  wsTx.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsTx.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4D3E' } };
  wsTx.autoFilter = 'A1:I1';

  for (const tx of scopedTx) {
    const signed = tx.isRefund ? -tx.amountPaise : tx.amountPaise;
    const row = wsTx.addRow({
      date: tx.transactionDate,
      type: tx.isRefund ? `${tx.type} (refund)` : tx.type,
      project: tx.projectId ? projMap.get(tx.projectId) ?? '' : '',
      category: tx.categoryId ? catMap.get(tx.categoryId) ?? '' : '',
      contact: tx.contactId ? contactMap.get(tx.contactId) ?? '' : '',
      description: tx.description,
      method: tx.paymentMethod.toUpperCase(),
      ref: tx.referenceNumber ?? '',
      amount: fromPaise(signed),
    });
    row.getCell('amount').numFmt = numFmt;
  }

  // 3. Category Breakdown Sheet
  const wsCat = wb.addWorksheet('Category Breakdown');
  wsCat.columns = [
    { header: 'Category', key: 'name', width: 26 },
    { header: 'Total Spent', key: 'amount', width: 20 },
    { header: 'Share %', key: 'pct', width: 14 },
  ];
  wsCat.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsCat.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4D3E' } };
  for (const item of expenseBreakdown) {
    const row = wsCat.addRow({ name: item.name, amount: fromPaise(item.amountPaise), pct: `${item.pct}%` });
    row.getCell('amount').numFmt = numFmt;
  }

  // 4. Payment Obligations Sheet
  const wsObl = wb.addWorksheet('Payment Obligations');
  wsObl.columns = [
    { header: 'Direction', key: 'direction', width: 14 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Project', key: 'project', width: 22 },
    { header: 'Contact', key: 'contact', width: 20 },
    { header: 'Expected', key: 'expected', width: 18 },
    { header: 'Paid', key: 'paid', width: 18 },
    { header: 'Outstanding', key: 'outstanding', width: 18 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Due Date', key: 'dueDate', width: 14 },
  ];
  wsObl.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsObl.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B4D3E' } };
  for (const ob of opts.obligations.filter((o) => !o.archivedAt)) {
    if (opts.filter?.projectId && ob.projectId !== opts.filter.projectId) continue;
    const row = wsObl.addRow({
      direction: ob.direction,
      title: ob.title,
      project: ob.projectId ? projMap.get(ob.projectId) ?? '' : '',
      contact: ob.contactId ? contactMap.get(ob.contactId) ?? '' : '',
      expected: fromPaise(ob.expectedAmountPaise),
      paid: fromPaise(ob.paidAmountPaise),
      outstanding: fromPaise(Math.max(0, ob.expectedAmountPaise - ob.paidAmountPaise)),
      status: ob.status.toUpperCase(),
      dueDate: ob.dueDate ?? '',
    });
    row.getCell('expected').numFmt = numFmt;
    row.getCell('paid').numFmt = numFmt;
    row.getCell('outstanding').numFmt = numFmt;
  }

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

export async function exportLedgerlyWorkbook(opts: ExcelExportOptions): Promise<void> {
  const buffer = await buildLedgerlyWorkbookBuffer(opts);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const slug = (opts.reportTitle || opts.workspace.name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(blob, `ledgerly-${slug}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadJsonSnapshot(snapshot: WorkspaceSnapshot): string {
  const json = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const slug = snapshot.workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const fileName = `ledgerly-backup-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
  triggerDownload(blob, fileName);
  return fileName;
}

export function parseAndValidateSnapshot(rawJson: string): WorkspaceSnapshot {
  const parsed = JSON.parse(rawJson) as Partial<WorkspaceSnapshot>;
  if (parsed.schemaVersion !== 1 || !parsed.workspace?.id || !Array.isArray(parsed.transactions)) {
    throw new Error('Invalid Ledgerly backup snapshot format.');
  }
  return {
    schemaVersion: 1,
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    workspace: parsed.workspace,
    projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
    accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
    transactions: parsed.transactions,
    obligations: Array.isArray(parsed.obligations) ? parsed.obligations : [],
    budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
  };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import { describe, expect, it } from 'vitest';
import {
  computeBudgetStatuses,
  computeCategoryBreakdown,
  computeFinancialSummary,
  computeMonthlySeries,
  computeObligationNextStatus,
  computeProjectSummary,
  fromPaise,
  toPaise,
} from './finance';
import { parseAndValidateSnapshot } from './excelExport';
import { isSupabaseOutageOrQuotaError } from './googleDriveFallback';
import type { Budget, Category, PaymentObligation, Project, Transaction, WorkspaceSnapshot } from '../types/ledger';

const WS_ID = '11111111-1111-1111-1111-111111111111';
const PROJ_A = '22222222-2222-2222-2222-222222222222';
const CAT_LABOUR = '33333333-3333-3333-3333-333333333333';
const CAT_MATERIALS = '44444444-4444-4444-4444-444444444444';

const sampleCategories: Category[] = [
  { id: CAT_LABOUR, workspaceId: WS_ID, name: 'Labour Wages', kind: 'expense', color: '#1B4D3E' },
  { id: CAT_MATERIALS, workspaceId: WS_ID, name: 'Materials', kind: 'expense', color: '#B45309' },
];

const sampleProject: Project = {
  id: PROJ_A,
  workspaceId: WS_ID,
  name: 'Greenfield Villa Construction',
  template: 'construction',
  budgetPaise: toPaise(500000),
  status: 'active',
};

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-1',
    workspaceId: WS_ID,
    type: 'income',
    amountPaise: toPaise(250000),
    projectId: PROJ_A,
    transactionDate: '2026-01-10',
    description: 'Client Advance',
    paymentMethod: 'bank_transfer',
    updatedAt: '2026-01-10T10:00:00Z',
  },
  {
    id: 'tx-2',
    workspaceId: WS_ID,
    type: 'expense',
    amountPaise: toPaise(85000.5),
    projectId: PROJ_A,
    categoryId: CAT_MATERIALS,
    transactionDate: '2026-01-15',
    description: 'Cement & Steel',
    paymentMethod: 'upi',
    updatedAt: '2026-01-15T10:00:00Z',
  },
  {
    id: 'tx-3',
    workspaceId: WS_ID,
    type: 'expense',
    amountPaise: toPaise(5000.5),
    isRefund: true,
    projectId: PROJ_A,
    categoryId: CAT_MATERIALS,
    transactionDate: '2026-01-18',
    description: 'Returned damaged cement bags',
    paymentMethod: 'upi',
    updatedAt: '2026-01-18T10:00:00Z',
  },
  {
    id: 'tx-4',
    workspaceId: WS_ID,
    type: 'expense',
    amountPaise: toPaise(40000),
    projectId: PROJ_A,
    categoryId: CAT_LABOUR,
    transactionDate: '2026-02-02',
    description: 'Weekly Mason & Helper Wages',
    paymentMethod: 'cash',
    updatedAt: '2026-02-02T10:00:00Z',
  },
  {
    id: 'tx-5',
    workspaceId: WS_ID,
    type: 'transfer',
    amountPaise: toPaise(50000),
    projectId: PROJ_A,
    transactionDate: '2026-02-03',
    description: 'Bank to Site Petty Cash',
    paymentMethod: 'bank_transfer',
    updatedAt: '2026-02-03T10:00:00Z',
  },
];

const sampleObligations: PaymentObligation[] = [
  {
    id: 'ob-1',
    workspaceId: WS_ID,
    projectId: PROJ_A,
    direction: 'receivable',
    title: 'Slab Completion Milestone',
    expectedAmountPaise: toPaise(300000),
    paidAmountPaise: toPaise(100000),
    status: 'partial',
  },
  {
    id: 'ob-2',
    workspaceId: WS_ID,
    projectId: PROJ_A,
    direction: 'payable',
    title: 'Electrical Subcontractor Bill',
    expectedAmountPaise: toPaise(45000),
    paidAmountPaise: 0,
    status: 'pending',
  },
];

describe('Ledgerly financial engine', () => {
  it('converts integer paise accurately without float drift', () => {
    expect(toPaise(1999.99)).toBe(199999);
    expect(fromPaise(199999)).toBe(1999.99);
  });

  it('excludes transfers, subtracts refunds, and separates pending obligations from cash flow', () => {
    const summary = computeFinancialSummary(sampleTransactions, sampleObligations);
    // Income: 250,000
    expect(summary.totalIncomePaise).toBe(toPaise(250000));
    // Expenses: 85,000.50 - 5,000.50 (refund) + 40,000 = 120,000
    expect(summary.totalExpensePaise).toBe(toPaise(120000));
    // Net cash flow: 250,000 - 120,000 = 130,000 (transfer of 50,000 NOT counted!)
    expect(summary.netCashFlowPaise).toBe(toPaise(130000));
    expect(summary.totalTransfersPaise).toBe(toPaise(50000));
    // Receivables: 300,000 - 100,000 = 200,000 (NOT counted in totalIncomePaise!)
    expect(summary.outstandingReceivablesPaise).toBe(toPaise(200000));
    // Payables: 45,000 (NOT counted in totalExpensePaise!)
    expect(summary.outstandingPayablesPaise).toBe(toPaise(45000));
  });

  it('computes project cash position and budget usage accurately', () => {
    const proj = computeProjectSummary(sampleProject, sampleTransactions, sampleObligations);
    expect(proj.cashPositionPaise).toBe(toPaise(130000));
    expect(proj.budgetUsedPct).toBe(24); // 120,000 / 500,000 = 24%
    expect(proj.budgetRemainingPaise).toBe(toPaise(380000));
  });

  it('computes monthly cash flow series and category breakdown correctly', () => {
    const monthly = computeMonthlySeries(sampleTransactions);
    expect(monthly).toHaveLength(2);
    expect(monthly[0]).toEqual({ month: '2026-01', label: '2026-01', income: 250000, expense: 80000, net: 170000 });
    expect(monthly[1]).toEqual({ month: '2026-02', label: '2026-02', income: 0, expense: 40000, net: -40000 });

    const cats = computeCategoryBreakdown(sampleTransactions, sampleCategories, 'expense');
    expect(cats[0].name).toBe('Materials');
    expect(cats[0].amountPaise).toBe(toPaise(80000));
    expect(cats[1].name).toBe('Labour Wages');
    expect(cats[1].amountPaise).toBe(toPaise(40000));
  });

  it('tracks obligation partial payment transitions and budget overruns', () => {
    expect(computeObligationNextStatus(10000, 0)).toBe('pending');
    expect(computeObligationNextStatus(10000, 4000)).toBe('partial');
    expect(computeObligationNextStatus(10000, 10000)).toBe('settled');

    const budgets: Budget[] = [
      { id: 'b1', workspaceId: WS_ID, scope: 'category', categoryId: CAT_MATERIALS, limitPaise: toPaise(75000) },
    ];
    const rows = computeBudgetStatuses(budgets, sampleTransactions, [sampleProject], sampleCategories);
    expect(rows[0].overBudget).toBe(true);
    expect(rows[0].pct).toBe(107);
  });

  it('validates and restores a workspace backup snapshot cleanly', () => {
    const snap: WorkspaceSnapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      workspace: { id: WS_ID, name: 'BuildCo', industry: 'construction', currency: 'INR', role: 'owner', createdAt: '2026-01-01' },
      projects: [sampleProject],
      categories: sampleCategories,
      contacts: [],
      accounts: [],
      transactions: sampleTransactions,
      obligations: sampleObligations,
      budgets: [],
    };
    const restored = parseAndValidateSnapshot(JSON.stringify(snap));
    expect(restored.workspace.name).toBe('BuildCo');
    expect(restored.transactions).toHaveLength(5);
    expect(() => parseAndValidateSnapshot('{"invalid":true}')).toThrow();
  });

  it('detects Supabase outage, paused project, and quota-full errors for Google Drive failover', () => {
    expect(isSupabaseOutageOrQuotaError({ status: 507, message: 'Insufficient Storage' })).toBe(true);
    expect(isSupabaseOutageOrQuotaError({ status: 402, message: 'Plan quota exceeded' })).toBe(true);
    expect(isSupabaseOutageOrQuotaError({ message: 'Project is paused due to inactivity' })).toBe(true);
    expect(isSupabaseOutageOrQuotaError({ code: '53100', message: 'disk full' })).toBe(true);
    expect(isSupabaseOutageOrQuotaError({ message: 'TypeError: Failed to fetch' })).toBe(true);
    expect(isSupabaseOutageOrQuotaError({ status: 400, code: '23505', message: 'duplicate key value' })).toBe(false);
  });

  it('handles large construction crore amounts, floating-point precision, date & category filters, and project isolation', () => {
    // 0.1 + 0.2 floating point classic check in paise
    expect(toPaise(0.1) + toPaise(0.2)).toBe(toPaise(0.3));
    expect(toPaise(25000000.75)).toBe(2500000075);
    expect(fromPaise(2500000075)).toBe(25000000.75);

    const PROJ_B = '99999999-9999-9999-9999-999999999999';
    const extraTx: Transaction[] = [
      ...sampleTransactions,
      {
        id: 'tx-proj-b',
        workspaceId: WS_ID,
        type: 'expense',
        amountPaise: toPaise(99999),
        projectId: PROJ_B,
        categoryId: CAT_LABOUR,
        transactionDate: '2026-02-10',
        description: 'Other project expense',
        paymentMethod: 'cash',
        updatedAt: '2026-02-10T10:00:00Z',
      },
      {
        id: 'tx-archived',
        workspaceId: WS_ID,
        type: 'expense',
        amountPaise: toPaise(77777),
        projectId: PROJ_A,
        categoryId: CAT_LABOUR,
        transactionDate: '2026-02-11',
        description: 'Archived duplicate',
        paymentMethod: 'cash',
        archivedAt: '2026-02-12T00:00:00Z',
        updatedAt: '2026-02-12T00:00:00Z',
      },
    ];

    // Project A must not include Project B or archived transactions
    const projAOnly = computeFinancialSummary(extraTx, sampleObligations, { projectId: PROJ_A });
    expect(projAOnly.totalExpensePaise).toBe(toPaise(120000));

    // Category filter: only Materials in Jan 2026 (85,000.50 - 5,000.50 refund = 80,000)
    const janMaterials = computeFinancialSummary(extraTx, [], {
      projectId: PROJ_A,
      categoryId: CAT_MATERIALS,
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
    });
    expect(janMaterials.totalExpensePaise).toBe(toPaise(80000));
    expect(janMaterials.totalIncomePaise).toBe(0);
  });
});

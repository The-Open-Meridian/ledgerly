import React, { useMemo, useState } from 'react';
import { Archive, CheckCircle2, Plus, Search } from 'lucide-react';
import { useLedger } from '../state/LedgerProvider';
import { formatMoney, toPaise } from '../core/finance';
import type { ObligationDirection } from '../types/ledger';

interface Props {
  onQuickAdd: () => void;
}

export const TransactionsPage: React.FC<Props> = ({ onQuickAdd }) => {
  const {
    activeWorkspace,
    transactions,
    obligations,
    projects,
    categories,
    contacts,
    archiveTransaction,
    addObligation,
    recordObligationPayment,
  } = useLedger();

  const [subTab, setSubTab] = useState<'ledger' | 'obligations'>('ledger');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [projectFilter, setProjectFilter] = useState('');

  // New obligation form
  const [showOblForm, setShowOblForm] = useState(false);
  const [obDirection, setObDirection] = useState<ObligationDirection>('receivable');
  const [obTitle, setObTitle] = useState('');
  const [obExpected, setObExpected] = useState('');
  const [obPaid, setObPaid] = useState('');
  const [obProjectId, setObProjectId] = useState('');
  const [obContactId, setObContactId] = useState('');
  const [obDueDate, setObDueDate] = useState('');
  const [obIsAdvance, setObIsAdvance] = useState(false);

  const currency = activeWorkspace?.currency ?? 'INR';
  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c.name])), [contacts]);

  const filteredTx = useMemo(() => {
    return transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (projectFilter && tx.projectId !== projectFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          tx.description.toLowerCase().includes(q) ||
          (tx.referenceNumber ?? '').toLowerCase().includes(q) ||
          (tx.categoryId ? (catMap.get(tx.categoryId) ?? '').toLowerCase().includes(q) : false);
        if (!hit) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, projectFilter, search, catMap]);

  const handleCreateObligation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!obTitle.trim() || !Number(obExpected)) return;
    await addObligation({
      direction: obDirection,
      title: obTitle.trim(),
      expectedAmountPaise: toPaise(Number(obExpected)),
      paidAmountPaise: toPaise(Number(obPaid) || 0),
      projectId: obProjectId || null,
      contactId: obContactId || null,
      dueDate: obDueDate || null,
      isAdvance: obIsAdvance,
    });
    setObTitle('');
    setObExpected('');
    setObPaid('');
    setShowOblForm(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D]">Transactions &amp; Payments</h1>
          <p className="text-sm text-[#5C635E]">Completed cash movements vs. expected receivables &amp; payables.</p>
        </div>

        <div className="flex gap-2">
          <div className="flex p-1 rounded-xl bg-[#F3EFE4]">
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                subTab === 'ledger' ? 'bg-white text-[#1B4D3E]' : 'text-[#5C635E]'
              }`}
            >
              Ledger ({transactions.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('obligations')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                subTab === 'obligations' ? 'bg-white text-[#1B4D3E]' : 'text-[#5C635E]'
              }`}
            >
              Pending &amp; Dues ({obligations.filter((o) => o.status !== 'settled').length})
            </button>
          </div>

          <button
            type="button"
            onClick={subTab === 'ledger' ? onQuickAdd : () => setShowOblForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>{subTab === 'ledger' ? 'Add Entry' : 'Add Obligation'}</span>
          </button>
        </div>
      </div>

      {subTab === 'ledger' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#5C635E] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search description, category, reference..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className="px-3 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-medium"
            >
              <option value="all">All Types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="transfer">Transfer</option>
            </select>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#E5DFD0] bg-white text-xs font-medium"
            >
              <option value="">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-2xl bg-white border border-[#E5DFD0] divide-y divide-[#F3EFE4]">
            {filteredTx.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#5C635E]">No matching transactions found.</div>
            ) : (
              filteredTx.map((tx) => (
                <div key={tx.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1C1F1D] flex items-center gap-2 flex-wrap">
                      <span>{tx.description}</span>
                      {tx.isRefund && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F3EFE4] text-[#5C635E]">Refund</span>
                      )}
                      {tx.syncState === 'pending_offline' && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309]">
                          Offline Pending
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#5C635E] mt-0.5">
                      {tx.transactionDate}
                      {tx.projectId ? ` · ${projMap.get(tx.projectId) ?? ''}` : ''}
                      {tx.categoryId ? ` · ${catMap.get(tx.categoryId) ?? ''}` : ''}
                      {tx.contactId ? ` · ${contactMap.get(tx.contactId) ?? ''}` : ''}
                      {` · ${tx.paymentMethod.toUpperCase()}`}
                      {tx.referenceNumber ? ` · Ref ${tx.referenceNumber}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        tx.type === 'income'
                          ? 'text-[#15803D]'
                          : tx.type === 'expense'
                            ? 'text-[#B91C1C]'
                            : 'text-[#475569]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatMoney(tx.amountPaise, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void archiveTransaction(tx.id)}
                      className="p-1.5 rounded-lg text-[#5C635E] hover:bg-[#FAF7F0]"
                      title="Archive transaction"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {showOblForm && (
            <form onSubmit={handleCreateObligation} className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#1C1F1D]">New Payment Obligation (Expected Incoming / Outgoing)</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <select
                  value={obDirection}
                  onChange={(e) => setObDirection(e.target.value as ObligationDirection)}
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
                >
                  <option value="receivable">Receivable (Client owes you)</option>
                  <option value="payable">Payable (You owe vendor / worker)</option>
                </select>
                <input
                  type="text"
                  required
                  value={obTitle}
                  onChange={(e) => setObTitle(e.target.value)}
                  placeholder="Title (e.g. Slab Milestone, Steel Supplier Invoice)"
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
                />
                <input
                  type="number"
                  required
                  value={obExpected}
                  onChange={(e) => setObExpected(e.target.value)}
                  placeholder="Expected Total (₹)"
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm tabular-nums"
                />
                <input
                  type="number"
                  value={obPaid}
                  onChange={(e) => setObPaid(e.target.value)}
                  placeholder="Already Paid / Advance (₹, optional)"
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm tabular-nums"
                />
                <select
                  value={obProjectId}
                  onChange={(e) => setObProjectId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
                >
                  <option value="">Link Project (Optional)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  value={obContactId}
                  onChange={(e) => setObContactId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
                >
                  <option value="">Link Contact (Optional)</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={obDueDate}
                  onChange={(e) => setObDueDate(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#E5DFD0] text-sm"
                />
                <label className="flex items-center gap-2 text-xs text-[#5C635E]">
                  <input
                    type="checkbox"
                    checked={obIsAdvance}
                    onChange={(e) => setObIsAdvance(e.target.checked)}
                    className="accent-[#1B4D3E]"
                  />
                  <span>Mark as Client Advance</span>
                </label>
              </div>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold">
                Save Obligation
              </button>
            </form>
          )}

          <div className="rounded-2xl bg-white border border-[#E5DFD0] divide-y divide-[#F3EFE4]">
            {obligations.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#5C635E]">
                No payment obligations yet. Track client advances, pending bills, and partial payments here without
                inflating cash flow.
              </div>
            ) : (
              obligations.map((ob) => {
                const remaining = Math.max(0, ob.expectedAmountPaise - ob.paidAmountPaise);
                return (
                  <div key={ob.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#1C1F1D]">{ob.title}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                            ob.direction === 'receivable'
                              ? 'bg-[#E7F0EC] text-[#1B4D3E]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                          }`}
                        >
                          {ob.direction}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F3EFE4] text-[#5C635E] uppercase">
                          {ob.status}
                        </span>
                      </div>
                      <div className="text-xs text-[#5C635E] mt-1 tabular-nums">
                        Expected {formatMoney(ob.expectedAmountPaise, currency)} · Paid{' '}
                        {formatMoney(ob.paidAmountPaise, currency)} ·{' '}
                        <strong>Remaining {formatMoney(remaining, currency)}</strong>
                        {ob.dueDate ? ` · Due ${ob.dueDate}` : ''}
                      </div>
                    </div>

                    {remaining > 0 ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const raw = window.prompt(
                              `Enter payment amount in ₹ (Remaining: ${remaining / 100}):`,
                              String(remaining / 100),
                            );
                            const num = Number(raw);
                            if (num > 0) {
                              void recordObligationPayment(ob.id, toPaise(num), 'upi');
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
                        >
                          Record Payment
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                        <CheckCircle2 className="w-4 h-4" /> Settled
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

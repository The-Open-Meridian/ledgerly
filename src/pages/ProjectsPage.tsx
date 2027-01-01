import React, { useMemo, useState } from 'react';
import { Archive, ArrowLeft, Download, FolderPlus, Plus } from 'lucide-react';
import { useLedger } from '../state/LedgerProvider';
import { computeProjectSummary, formatMoney, toPaise } from '../core/finance';
import { exportLedgerlyWorkbook } from '../core/excelExport';
import { INDUSTRY_TEMPLATES, type IndustryTemplate } from '../types/ledger';

interface Props {
  onQuickAddForProject: (projectId: string) => void;
}

export const ProjectsPage: React.FC<Props> = ({ onQuickAddForProject }) => {
  const {
    activeWorkspace,
    projects,
    categories,
    contacts,
    transactions,
    obligations,
    addProject,
    archiveProject,
    showToast,
  } = useLedger();

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<IndustryTemplate>(activeWorkspace?.industry || 'construction');
  const [budget, setBudget] = useState('');
  const [clientId, setClientId] = useState('');
  const [location, setLocation] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));

  const currency = activeWorkspace?.currency ?? 'INR';
  const projectSummaries = useMemo(
    () => projects.map((p) => computeProjectSummary(p, transactions, obligations)),
    [projects, transactions, obligations],
  );

  const selectedSummary = projectSummaries.find((s) => s.project.id === selectedProjectId) ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addProject({
      name: name.trim(),
      template,
      clientContactId: clientId || null,
      budgetPaise: toPaise(Number(budget) || 0),
      status: 'active',
      startDate: startDate || null,
      location: location.trim() || undefined,
    });
    setName('');
    setBudget('');
    setLocation('');
    setShowCreate(false);
  };

  if (selectedSummary && activeWorkspace) {
    const p = selectedSummary.project;
    const pTx = transactions.filter((t) => t.projectId === p.id);
    const pObl = obligations.filter((o) => o.projectId === p.id);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedProjectId(null)}
              className="p-2 rounded-xl bg-white border border-[#E5DFD0] hover:bg-[#FAF7F0]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-[#1C1F1D]">{p.name}</h1>
              <p className="text-xs text-[#5C635E]">
                {p.template} {p.location ? `· ${p.location}` : ''} · Budget {formatMoney(p.budgetPaise, currency)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await exportLedgerlyWorkbook({
                  workspace: activeWorkspace,
                  projects,
                  categories,
                  contacts,
                  transactions,
                  obligations,
                  filter: { projectId: p.id },
                  reportTitle: p.name,
                });
                showToast(`Exported ${p.name} Excel report.`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E5DFD0] text-xs font-semibold text-[#1C1F1D]"
            >
              <Download className="w-4 h-4" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAddForProject(p.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>Add Entry</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
            <div className="text-xs text-[#5C635E]">Income Received</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[#15803D]">
              {formatMoney(selectedSummary.incomeReceivedPaise, currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
            <div className="text-xs text-[#5C635E]">Expenses Paid</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[#B91C1C]">
              {formatMoney(selectedSummary.expensesPaidPaise, currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-[#E7F0EC]/60 border border-[#1B4D3E]/30 p-4">
            <div className="text-xs text-[#5C635E]">Project Cash Position</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[#1B4D3E]">
              {formatMoney(selectedSummary.cashPositionPaise, currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-4">
            <div className="text-xs text-[#5C635E]">Budget Used</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[#1C1F1D]">
              {selectedSummary.budgetUsedPct}%
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
          <h2 className="text-sm font-bold text-[#1C1F1D] mb-3">Project Transactions ({pTx.length})</h2>
          {pTx.length === 0 ? (
            <p className="text-sm text-[#5C635E] py-4">No transactions linked to this project yet.</p>
          ) : (
            <div className="divide-y divide-[#F3EFE4]">
              {pTx.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold">{tx.description}</div>
                    <div className="text-xs text-[#5C635E]">
                      {tx.transactionDate} · {tx.paymentMethod.toUpperCase()}
                    </div>
                  </div>
                  <div
                    className={`text-sm font-bold tabular-nums ${
                      tx.type === 'income' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : '-'}
                    {formatMoney(tx.amountPaise, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {pObl.length > 0 && (
          <div className="rounded-2xl bg-white border border-[#E5DFD0] p-5">
            <h2 className="text-sm font-bold text-[#1C1F1D] mb-3">Project Payment Obligations ({pObl.length})</h2>
            <div className="divide-y divide-[#F3EFE4]">
              {pObl.map((ob) => (
                <div key={ob.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold">{ob.title}</div>
                    <div className="text-xs text-[#5C635E] capitalize">
                      {ob.direction} · {ob.status}
                    </div>
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    {formatMoney(Math.max(0, ob.expectedAmountPaise - ob.paidAmountPaise), currency)} due
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1F1D]">Projects</h1>
          <p className="text-sm text-[#5C635E]">Track budgets, cash position, and pending payments per project.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold"
        >
          <FolderPlus className="w-4 h-4" />
          <span>New Project</span>
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-2xl bg-white border border-[#E5DFD0] p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#1C1F1D]">Create Project</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project Name (e.g. Oakridge Villa Site)"
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm"
            />
            <input
              type="number"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Budget Amount (₹)"
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm tabular-nums"
            />
            <select
              value={template}
              onChange={(e) => setTemplate(e.target.value as IndustryTemplate)}
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm"
            >
              {INDUSTRY_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  Template: {t.label}
                </option>
              ))}
            </select>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm"
            >
              <option value="">Assign Client (Optional)</option>
              {contacts
                .filter((c) => c.contactType === 'client')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Site / Location (Optional)"
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm"
            />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#1B4D3E] text-white text-xs font-semibold">
              Save Project
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 rounded-xl border border-[#E5DFD0] text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {projectSummaries.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E5DFD0] p-10 text-center text-sm text-[#5C635E]">
          No projects yet. Create your first project (for example, a construction site, client engagement, or event) to
          track cash flow and budgets.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {projectSummaries.map((ps) => (
            <div
              key={ps.project.id}
              className="rounded-2xl bg-white border border-[#E5DFD0] hover:border-[#1B4D3E]/40 p-5 transition flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedProjectId(ps.project.id)}
                  className="text-left"
                >
                  <h3 className="text-base font-bold text-[#1C1F1D] hover:text-[#1B4D3E]">{ps.project.name}</h3>
                  <p className="text-xs text-[#5C635E] capitalize">
                    {ps.project.template.replace('_', ' ')} {ps.project.location ? `· ${ps.project.location}` : ''}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => void archiveProject(ps.project.id)}
                  className="p-1.5 rounded-lg text-[#5C635E] hover:bg-[#FAF7F0]"
                  title="Archive project"
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[#5C635E]">Received</div>
                  <div className="font-bold tabular-nums text-[#15803D]">
                    {formatMoney(ps.incomeReceivedPaise, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C635E]">Paid</div>
                  <div className="font-bold tabular-nums text-[#B91C1C]">
                    {formatMoney(ps.expensesPaidPaise, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C635E]">Cash Pos</div>
                  <div className="font-bold tabular-nums text-[#1B4D3E]">
                    {formatMoney(ps.cashPositionPaise, currency)}
                  </div>
                </div>
              </div>

              {ps.project.budgetPaise > 0 && (
                <div>
                  <div className="flex justify-between text-[11px] text-[#5C635E] mb-1">
                    <span>Budget Utilization</span>
                    <span className="tabular-nums font-semibold">
                      {ps.budgetUsedPct}% of {formatMoney(ps.project.budgetPaise, currency)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F3EFE4] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${ps.budgetUsedPct > 100 ? 'bg-[#B91C1C]' : 'bg-[#1B4D3E]'}`}
                      style={{ width: `${Math.min(100, ps.budgetUsedPct)}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectedProjectId(ps.project.id)}
                className="w-full py-2 rounded-xl bg-[#FAF7F0] hover:bg-[#E7F0EC] text-[#1B4D3E] text-xs font-semibold transition"
              >
                Open Project Dashboard →
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

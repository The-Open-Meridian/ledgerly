import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X } from 'lucide-react';
import { useLedger } from '../state/LedgerProvider';
import { toPaise } from '../core/finance';
import type { PaymentMethod, TransactionType } from '../types/ledger';

const txSchema = z.object({
  type: z.enum(['income', 'expense', 'transfer']),
  amount: z.coerce.number().positive('Enter an amount greater than 0'),
  transactionDate: z.string().min(10),
  description: z.string().min(1, 'Description is required').max(200),
  categoryId: z.string().optional(),
  projectId: z.string().optional(),
  contactId: z.string().optional(),
  accountId: z.string().optional(),
  transferToAccountId: z.string().optional(),
  paymentMethod: z.enum(['upi', 'cash', 'bank_transfer', 'cheque', 'card', 'other']),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
  isRefund: z.boolean().optional(),
});

type TxFormValues = z.infer<typeof txSchema>;

interface Props {
  open: boolean;
  defaultProjectId?: string;
  onClose: () => void;
}

export const QuickAddTransactionSheet: React.FC<Props> = ({ open, defaultProjectId, onClose }) => {
  const { projects, categories, contacts, accounts, addTransaction } = useLedger();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TxFormValues>({
    resolver: zodResolver(txSchema),
    defaultValues: {
      type: 'expense',
      transactionDate: new Date().toISOString().slice(0, 10),
      paymentMethod: 'upi',
      projectId: defaultProjectId || '',
      accountId: accounts[0]?.id || '',
      isRefund: false,
    },
  });

  if (!open) return null;

  const selectedType = watch('type');
  const filteredCategories = categories.filter(
    (c) => c.kind === 'both' || c.kind === (selectedType === 'income' ? 'income' : 'expense'),
  );

  const onSubmit = async (values: TxFormValues) => {
    await addTransaction({
      type: values.type as TransactionType,
      amountPaise: toPaise(values.amount),
      isRefund: Boolean(values.isRefund),
      categoryId: values.type === 'transfer' ? null : values.categoryId || null,
      projectId: values.projectId || null,
      contactId: values.contactId || null,
      accountId: values.accountId || null,
      transferToAccountId: values.type === 'transfer' ? values.transferToAccountId || null : null,
      transactionDate: values.transactionDate,
      description: values.description.trim(),
      paymentMethod: values.paymentMethod as PaymentMethod,
      referenceNumber: values.referenceNumber?.trim() || undefined,
      notes: values.notes?.trim() || undefined,
    });
    reset({
      type: 'expense',
      transactionDate: new Date().toISOString().slice(0, 10),
      paymentMethod: 'upi',
      projectId: defaultProjectId || '',
      accountId: accounts[0]?.id || '',
      isRefund: false,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-[#E5DFD0] max-h-[92vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-bold text-[#1C1F1D]">Quick Entry</h3>
            <p className="text-xs text-[#5C635E]">Saved automatically to Cloud &amp; synced to Google Sheets</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#FAF7F0] text-[#5C635E]"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Type Switcher */}
        <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#F3EFE4] mb-4">
          {(['expense', 'income', 'transfer'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setValue('type', t)}
              className={`py-2 text-xs font-semibold rounded-lg capitalize transition ${
                selectedType === t
                  ? t === 'income'
                    ? 'bg-[#15803D] text-white'
                    : t === 'expense'
                      ? 'bg-[#B91C1C] text-white'
                      : 'bg-[#1B4D3E] text-white'
                  : 'text-[#5C635E]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                autoFocus
                {...register('amount')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-base font-bold tabular-nums focus:outline-none focus:border-[#1B4D3E]"
              />
              {errors.amount && <p className="text-[11px] text-[#B91C1C] mt-0.5">{errors.amount.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Date</label>
              <input
                type="date"
                {...register('transactionDate')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C635E] mb-1">Description</label>
            <input
              type="text"
              placeholder="e.g. 50 bags cement, Weekly mason wages, Client advance"
              {...register('description')}
              className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
            />
            {errors.description && <p className="text-[11px] text-[#B91C1C] mt-0.5">{errors.description.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {selectedType !== 'transfer' ? (
              <div>
                <label className="block text-xs font-semibold text-[#5C635E] mb-1">Category</label>
                <select
                  {...register('categoryId')}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
                >
                  <option value="">Uncategorized</option>
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#5C635E] mb-1">To Account</label>
                <select
                  {...register('transferToAccountId')}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
                >
                  <option value="">Select destination</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Project</label>
              <select
                {...register('projectId')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              >
                <option value="">General / No Project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Payment Method</label>
              <select
                {...register('paymentMethod')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              >
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="card">Card</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Account</label>
              <select
                {...register('accountId')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              >
                <option value="">Default Account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Contact (Optional)</label>
              <select
                {...register('contactId')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              >
                <option value="">None</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.contactType})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C635E] mb-1">Reference / UPI UTR</label>
              <input
                type="text"
                placeholder="Optional ref #"
                {...register('referenceNumber')}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E5DFD0] bg-[#FAF7F0]/50 text-sm focus:outline-none focus:border-[#1B4D3E]"
              />
            </div>
          </div>

          {selectedType !== 'transfer' && (
            <label className="flex items-center gap-2 text-xs text-[#5C635E] cursor-pointer">
              <input type="checkbox" {...register('isRefund')} className="rounded accent-[#1B4D3E]" />
              <span>Mark as Refund / Reversal (subtracts from {selectedType})</span>
            </label>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 rounded-xl bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-sm font-semibold transition"
          >
            {isSubmitting ? 'Saving...' : 'Save Transaction'}
          </button>
        </form>
      </div>
    </div>
  );
};

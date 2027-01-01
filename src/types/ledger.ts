export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export type IndustryTemplate =
  | 'construction'
  | 'freelancer'
  | 'events'
  | 'small_business'
  | 'consulting'
  | 'property'
  | 'personal';

export type TransactionType = 'income' | 'expense' | 'transfer';
export type PaymentMethod = 'upi' | 'cash' | 'bank_transfer' | 'cheque' | 'card' | 'other';
export type ContactType = 'client' | 'supplier' | 'contractor' | 'worker' | 'other';
export type AccountType = 'bank' | 'cash' | 'upi' | 'petty_cash' | 'credit' | 'other';
export type ProjectStatus = 'active' | 'on_hold' | 'completed' | 'archived';
export type ObligationDirection = 'receivable' | 'payable';
export type ObligationStatus = 'pending' | 'partial' | 'settled' | 'cancelled';
export type BudgetScope = 'project' | 'category' | 'monthly';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string;
}

export interface Workspace {
  id: string;
  name: string;
  industry: IndustryTemplate;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  role: WorkspaceRole;
  createdAt: string;
}

export interface Contact {
  id: string;
  workspaceId: string;
  name: string;
  contactType: ContactType;
  phone?: string;
  email?: string;
  gstOrTaxId?: string;
  notes?: string;
  archivedAt?: string | null;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  template: IndustryTemplate;
  clientContactId?: string | null;
  budgetPaise: number;
  status: ProjectStatus;
  startDate?: string | null;
  endDate?: string | null;
  location?: string;
  notes?: string;
  archivedAt?: string | null;
}

export interface Category {
  id: string;
  workspaceId: string;
  name: string;
  kind: 'income' | 'expense' | 'both';
  color: string;
  archivedAt?: string | null;
}

export interface Account {
  id: string;
  workspaceId: string;
  name: string;
  accountType: AccountType;
  openingBalancePaise: number;
  archivedAt?: string | null;
}

export interface Transaction {
  id: string;
  workspaceId: string;
  type: TransactionType;
  amountPaise: number; // Always positive integer minor units; isRefund reverses impact
  isRefund?: boolean;
  reversedTransactionId?: string | null;
  categoryId?: string | null;
  projectId?: string | null;
  contactId?: string | null;
  accountId?: string | null;
  transferToAccountId?: string | null;
  obligationId?: string | null;
  transactionDate: string; // YYYY-MM-DD
  description: string;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  notes?: string;
  attachmentName?: string;
  archivedAt?: string | null;
  updatedAt: string;
  syncState?: 'synced' | 'pending_offline'; // Hop 1: IndexedDB -> Supabase status
}

export interface PaymentObligation {
  id: string;
  workspaceId: string;
  projectId?: string | null;
  contactId?: string | null;
  direction: ObligationDirection;
  title: string;
  expectedAmountPaise: number;
  paidAmountPaise: number;
  dueDate?: string | null;
  status: ObligationStatus;
  isAdvance?: boolean;
  notes?: string;
  archivedAt?: string | null;
}

export interface Budget {
  id: string;
  workspaceId: string;
  scope: BudgetScope;
  projectId?: string | null;
  categoryId?: string | null;
  monthKey?: string | null; // YYYY-MM
  limitPaise: number;
  notes?: string;
  archivedAt?: string | null;
}

export interface GoogleIntegrationStatus {
  workspaceId: string;
  status: 'connected' | 'disconnected' | 'error';
  syncEnabled: boolean;
  googleEmail?: string | null;
  driveFolderId?: string | null;
  driveFolderName?: string | null;
  workspaceSpreadsheetId?: string | null;
  backupSchedule: 'manual' | 'daily' | 'weekly' | 'monthly';
  retentionCount: number;
  lastSyncedAt?: string | null;
  lastBackupAt?: string | null;
  lastError?: string | null;
}

export interface SyncJobSummary {
  pendingCount: number;
  failedCount: number;
  completedCount: number;
  recentErrors: Array<{ id: string; entityType: string; error: string; updatedAt: string }>;
}

export interface BackupHistoryItem {
  id: string;
  workspaceId: string;
  projectId?: string | null;
  scope: 'workspace' | 'project';
  fileName: string;
  driveFileId?: string | null;
  driveWebUrl?: string | null;
  recordCount: number;
  checksumSha256?: string | null;
  verified: boolean;
  createdAt: string;
}

export interface WorkspaceSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  workspace: Workspace;
  projects: Project[];
  categories: Category[];
  contacts: Contact[];
  accounts: Account[];
  transactions: Transaction[];
  obligations: PaymentObligation[];
  budgets: Budget[];
}

export const INDUSTRY_TEMPLATES: Array<{
  id: IndustryTemplate;
  label: string;
  defaultCategories: Array<{ name: string; kind: 'income' | 'expense'; color: string }>;
}> = [
  {
    id: 'construction',
    label: 'Construction Contractor',
    defaultCategories: [
      { name: 'Client Payment', kind: 'income', color: '#15803D' },
      { name: 'Client Advance', kind: 'income', color: '#0D9488' },
      { name: 'Labour Wages', kind: 'expense', color: '#1B4D3E' },
      { name: 'Materials', kind: 'expense', color: '#B45309' },
      { name: 'Transportation', kind: 'expense', color: '#4A7C6B' },
      { name: 'Equipment Rental', kind: 'expense', color: '#6D28D9' },
      { name: 'Subcontractors', kind: 'expense', color: '#BE123C' },
      { name: 'Miscellaneous', kind: 'expense', color: '#475569' },
    ],
  },
  {
    id: 'freelancer',
    label: 'Freelancer / Studio',
    defaultCategories: [
      { name: 'Client Retainer', kind: 'income', color: '#15803D' },
      { name: 'Milestone Payment', kind: 'income', color: '#0D9488' },
      { name: 'Software & Tools', kind: 'expense', color: '#1B4D3E' },
      { name: 'Hardware', kind: 'expense', color: '#B45309' },
      { name: 'Travel', kind: 'expense', color: '#4A7C6B' },
      { name: 'Marketing', kind: 'expense', color: '#6D28D9' },
    ],
  },
  {
    id: 'events',
    label: 'Event Organizer',
    defaultCategories: [
      { name: 'Client Booking', kind: 'income', color: '#15803D' },
      { name: 'Sponsorship', kind: 'income', color: '#0D9488' },
      { name: 'Venue & Decor', kind: 'expense', color: '#1B4D3E' },
      { name: 'Catering', kind: 'expense', color: '#B45309' },
      { name: 'Audio / Lighting', kind: 'expense', color: '#4A7C6B' },
      { name: 'Logistics & Crew', kind: 'expense', color: '#BE123C' },
    ],
  },
  {
    id: 'small_business',
    label: 'Small Business',
    defaultCategories: [
      { name: 'Sales Revenue', kind: 'income', color: '#15803D' },
      { name: 'Inventory & Supplies', kind: 'expense', color: '#B45309' },
      { name: 'Staff Payroll', kind: 'expense', color: '#1B4D3E' },
      { name: 'Rent & Utilities', kind: 'expense', color: '#4A7C6B' },
      { name: 'Operations', kind: 'expense', color: '#475569' },
    ],
  },
  {
    id: 'consulting',
    label: 'Consulting Firm',
    defaultCategories: [
      { name: 'Advisory Fee', kind: 'income', color: '#15803D' },
      { name: 'Research & Tools', kind: 'expense', color: '#1B4D3E' },
      { name: 'Travel & Lodging', kind: 'expense', color: '#B45309' },
      { name: 'Contractors', kind: 'expense', color: '#4A7C6B' },
    ],
  },
  {
    id: 'property',
    label: 'Property Management',
    defaultCategories: [
      { name: 'Rent Collected', kind: 'income', color: '#15803D' },
      { name: 'Maintenance & Repairs', kind: 'expense', color: '#B45309' },
      { name: 'Property Tax & Insurance', kind: 'expense', color: '#1B4D3E' },
      { name: 'Utilities', kind: 'expense', color: '#4A7C6B' },
    ],
  },
  {
    id: 'personal',
    label: 'Personal Finance',
    defaultCategories: [
      { name: 'Salary / Income', kind: 'income', color: '#15803D' },
      { name: 'Housing & Bills', kind: 'expense', color: '#1B4D3E' },
      { name: 'Groceries & Dining', kind: 'expense', color: '#B45309' },
      { name: 'Transport', kind: 'expense', color: '#4A7C6B' },
    ],
  },
];

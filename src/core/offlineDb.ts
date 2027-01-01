import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Transaction, WorkspaceSnapshot } from '../types/ledger';

export interface OfflineOutboxItem {
  id: string; // Matches entity UUID -> coalesces repeated offline edits into 1 idempotent upsert
  table: 'transactions' | 'projects' | 'contacts' | 'categories' | 'payment_obligations' | 'budgets';
  workspaceId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'failed';
  retryCount: number;
  lastError?: string;
  enqueuedAt: number;
}

interface LedgerlyIDB extends DBSchema {
  workspaceSnapshots: {
    key: string; // workspaceId
    value: WorkspaceSnapshot;
  };
  outbox: {
    key: string;
    value: OfflineOutboxItem;
    indexes: { 'by-status': OfflineOutboxItem['status'] };
  };
  offlineTransactions: {
    key: string;
    value: Transaction;
  };
}

let dbInstance: Promise<IDBPDatabase<LedgerlyIDB>> | null = null;

function getDb(): Promise<IDBPDatabase<LedgerlyIDB>> {
  if (!dbInstance) {
    dbInstance = openDB<LedgerlyIDB>('ledgerly-pwa-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('workspaceSnapshots')) {
          db.createObjectStore('workspaceSnapshots', { keyPath: 'workspace.id' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const outbox = db.createObjectStore('outbox', { keyPath: 'id' });
          outbox.createIndex('by-status', 'status');
        }
        if (!db.objectStoreNames.contains('offlineTransactions')) {
          db.createObjectStore('offlineTransactions', { keyPath: 'id' });
        }
      },
    });
  }
  return dbInstance;
}

export async function saveWorkspaceSnapshotLocally(snapshot: WorkspaceSnapshot): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.put('workspaceSnapshots', snapshot);
}

export async function loadAllLocalSnapshots(): Promise<WorkspaceSnapshot[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  return db.getAll('workspaceSnapshots');
}

export async function enqueueOfflineUpsert(item: Omit<OfflineOutboxItem, 'status' | 'retryCount' | 'enqueuedAt'>): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.put('outbox', {
    ...item,
    status: 'pending',
    retryCount: 0,
    enqueuedAt: Date.now(),
  });
}

export async function getPendingOutboxItems(): Promise<OfflineOutboxItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const items = await db.getAllFromIndex('outbox', 'by-status', 'pending');
  return items.sort((a, b) => a.enqueuedAt - b.enqueuedAt);
}

export async function getAllOutboxItems(): Promise<OfflineOutboxItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  return db.getAll('outbox');
}

export async function markOutboxItemDone(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.delete('outbox', id);
}

export async function markOutboxItemError(item: OfflineOutboxItem, error: string, permanent: boolean): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.put('outbox', {
    ...item,
    status: permanent ? 'failed' : 'pending',
    retryCount: item.retryCount + 1,
    lastError: error,
  });
}

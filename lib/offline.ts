"use client";
import { db } from "./db";

const DB_NAME = "ahc-clinic-offline";
const DB_VERSION = 1;
const QUEUE_STORE = "queue";
const CACHE_STORE = "cache";

export type OfflineAction = {
  id: string;
  label: string;
  kind?: "rpc" | "insert" | "update" | "upsert";
  rpc?: string;
  args?: Record<string, unknown>;
  table?: string;
  values?: Record<string, unknown> | Record<string, unknown>[];
  match?: Record<string, unknown>;
  onConflict?: string;
  createdAt: string;
  lastError?: string;
};

type CacheRecord<T = unknown> = { key: string; value: T; savedAt: string };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(QUEUE_STORE)) {
        database.createObjectStore(QUEUE_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(CACHE_STORE)) {
        database.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

export function isNetworkError(err: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err ?? "");
  return /fetch|network|connection|offline|failed to load|timeout/i.test(msg);
}

export async function cacheSet(key: string, value: unknown) {
  if (typeof indexedDB === "undefined") return;
  try {
    const database = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(CACHE_STORE, "readwrite");
      const rec: CacheRecord = { key, value, savedAt: new Date().toISOString() };
      tx.objectStore(CACHE_STORE).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  const rec = await cacheGetWithMeta<T>(key);
  return rec?.value;
}

export async function cacheGetWithMeta<T>(key: string): Promise<CacheRecord<T> | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  try {
    const database = await openDb();
    return await new Promise<CacheRecord<T> | undefined>((resolve, reject) => {
      const tx = database.transaction(CACHE_STORE, "readonly");
      const req = tx.objectStore(CACHE_STORE).get(key);
      req.onsuccess = () => resolve(req.result as CacheRecord<T> | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function cacheClearAll() {
  if (typeof indexedDB === "undefined") return;
  try {
    const database = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function enqueueOffline(action: Omit<OfflineAction, "createdAt">) {
  const database = await openDb();
  const entry: OfflineAction = { kind: "rpc", ...action, createdAt: new Date().toISOString() };
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  window.dispatchEvent(new Event("ahc-queue-changed"));
}

export async function getPendingQueue(): Promise<OfflineAction[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const database = await openDb();
    const items = await new Promise<OfflineAction[]>((resolve, reject) => {
      const tx = database.transaction(QUEUE_STORE, "readonly");
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineAction[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeQueueItem(id: string) {
  const database = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  window.dispatchEvent(new Event("ahc-queue-changed"));
}

async function updateQueueError(item: OfflineAction, lastError: string) {
  const database = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).put({ ...item, lastError });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function runAction(item: OfflineAction): Promise<{ error: { message: string } | null }> {
  const kind = item.kind ?? "rpc";
  if (kind === "rpc") {
    if (!item.rpc) return { error: { message: "Missing RPC name." } };
    const { error } = await db.rpc(item.rpc, item.args ?? {});
    return { error };
  }
  if (!item.table) return { error: { message: "Missing table name." } };
  if (kind === "insert") {
    const { error } = await db.from(item.table).insert(item.values ?? {});
    return { error };
  }
  if (kind === "update") {
    const q = db.from(item.table).update(item.values ?? {});
    const { error } = await q.match(item.match ?? {});
    return { error };
  }
  if (kind === "upsert") {
    const { error } = await db.from(item.table).upsert(item.values ?? {}, item.onConflict ? { onConflict: item.onConflict } : undefined);
    return { error };
  }
  return { error: { message: `Unsupported offline action: ${kind}` } };
}

export async function flushOfflineQueue(): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  const items = await getPendingQueue();
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const { error } = await runAction(item);
      if (!error) {
        await removeQueueItem(item.id);
        synced += 1;
      } else if (isNetworkError(error)) {
        failed += 1;
        break;
      } else {
        await updateQueueError(item, error.message);
        failed += 1;
      }
    } catch (err) {
      if (isNetworkError(err)) {
        failed += 1;
        break;
      }
      await updateQueueError(item, err instanceof Error ? err.message : "Sync failed");
      failed += 1;
    }
  }

  window.dispatchEvent(new Event("ahc-queue-changed"));
  if (synced > 0) window.dispatchEvent(new Event("ahc-data-changed"));
  return { synced, failed };
}

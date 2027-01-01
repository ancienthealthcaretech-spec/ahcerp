"use client";
import { db } from "./db";

const DB_NAME = "ahc-clinic-offline";
const DB_VERSION = 1;
const QUEUE_STORE = "queue";
const CACHE_STORE = "cache";

export type OfflineAction = {
  id: string;
  label: string;
  rpc: string;
  args: Record<string, unknown>;
  createdAt: string;
  lastError?: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    req.onerror = () => reject(req.error);
  });
}

export function isNetworkError(err: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /fetch|network|connection|offline|failed to load/i.test(msg);
}

export async function cacheSet(key: string, value: unknown) {
  if (typeof indexedDB === "undefined") return;
  try {
    const database = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put({ key, value, savedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  try {
    const database = await openDb();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = database.transaction(CACHE_STORE, "readonly");
      const req = tx.objectStore(CACHE_STORE).get(key);
      req.onsuccess = () => resolve(req.result?.value as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function enqueueOffline(action: Omit<OfflineAction, "createdAt">) {
  const database = await openDb();
  const entry: OfflineAction = { ...action, createdAt: new Date().toISOString() };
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

async function removeQueueItem(id: string) {
  const database = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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

export async function flushOfflineQueue(): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  const items = await getPendingQueue();
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    const { error } = await db.rpc(item.rpc, item.args);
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
  }

  window.dispatchEvent(new Event("ahc-queue-changed"));
  return { synced, failed };
}

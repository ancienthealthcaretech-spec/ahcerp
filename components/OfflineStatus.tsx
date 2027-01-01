"use client";
import { useEffect, useState } from "react";
import { flushOfflineQueue, getPendingQueue, type OfflineAction, removeQueueItem } from "@/lib/offline";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function OfflineStatus() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState<OfflineAction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [showQueue, setShowQueue] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  const refreshQueue = async () => {
    setPending(await getPendingQueue());
  };

  const syncNow = async () => {
    if (syncing) return;
    setSyncing(true);
    setMessage("");
    const res = await flushOfflineQueue();
    await refreshQueue();
    if (res.synced > 0) setMessage(`Synced ${res.synced} offline item${res.synced === 1 ? "" : "s"}.`);
    else if (res.failed > 0) setMessage(`${res.failed} item${res.failed === 1 ? "" : "s"} could not sync yet.`);
    setSyncing(false);
  };

  useEffect(() => {
    setOnline(navigator.onLine);
    void refreshQueue();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onOnline = () => {
      setOnline(true);
      void syncNow();
    };
    const onOffline = () => setOnline(false);
    const onQueue = () => void refreshQueue();
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as InstallPromptEvent);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("ahc-queue-changed", onQueue);
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("ahc-queue-changed", onQueue);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, []);

  if (online && !pending.length && !message && !installEvent) return null;

  return (
    <div className="sync-bar no-print" role="status" aria-live="polite" style={{ flexDirection: "column", alignItems: "stretch" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px 12px" }}>
        <div className="actions" style={{ flex: 1 }}>
          {!online && <span className="badge red">Offline mode</span>}
          {!online && (
            <small>Viewing saved data. New bills, patients, queue updates, therapies, and expenses sync when online.</small>
          )}
          {pending.length > 0 && (
            <span className="badge gold">{pending.length} queued to sync</span>
          )}
          {message && <small>{message}</small>}
        </div>
        <div className="actions">
          {pending.length > 0 && (
            <button type="button" className="quiet" onClick={() => setShowQueue(!showQueue)}>
              {showQueue ? "Hide queue" : "View queue"}
            </button>
          )}
          {online && pending.length > 0 && (
            <button type="button" className="btn small" disabled={syncing} onClick={() => void syncNow()}>
              {syncing ? "Syncing…" : "Sync now"}
            </button>
          )}
          {installEvent && (
            <button
              type="button"
              className="btn line small"
              onClick={async () => {
                await installEvent.prompt();
                setInstallEvent(null);
              }}
            >
              Install app
            </button>
          )}
        </div>
      </div>

      {showQueue && pending.length > 0 && (
        <ul className="rows" style={{ marginTop: 4 }}>
          {pending.map((item) => (
            <li key={item.id} style={{ minHeight: 44, padding: "8px 0" }}>
              <div>
                <b style={{ fontSize: 13.5 }}>{item.label}</b>
                <small>
                  {new Date(item.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {item.lastError ? ` · Error: ${item.lastError}` : " · Waiting for connection"}
                </small>
              </div>
              <button
                type="button"
                className="quiet red"
                onClick={() => void removeQueueItem(item.id)}
              >
                Discard
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

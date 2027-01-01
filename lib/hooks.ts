import { useCallback, useEffect, useRef, useState } from "react";
import { cacheGet, cacheSet, isNetworkError } from "./offline";

const words = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Loads data when the page opens and when `key` changes.
 * Automatically caches successful responses in IndexedDB so the app keeps working offline.
 * A slow old answer never replaces a newer one.
 */
export function useLoad<T>(load: () => Promise<T>, key = "", cacheKey?: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [fromCache, setFromCache] = useState(false);
  const latest = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const getCacheKey = useCallback(() => {
    if (cacheKey) return `load:${cacheKey}`;
    if (typeof window === "undefined") return "";
    const sig = hashStr(loader.current.toString());
    return `load:${window.location.pathname}${window.location.search}|${key}|${sig}`;
  }, [cacheKey, key]);

  const reload = useCallback(async () => {
    const mine = ++latest.current;
    const ck = getCacheKey();

    if (typeof navigator !== "undefined" && !navigator.onLine && ck) {
      const cached = await cacheGet<T>(ck);
      if (mine !== latest.current) return;
      if (cached !== undefined) {
        setData(cached);
        setFromCache(true);
        setError("");
      } else {
        setError("You are offline and this screen has not been opened online yet.");
      }
      return;
    }

    try {
      const result = await loader.current();
      if (mine === latest.current) {
        setData(result);
        setFromCache(false);
        setError("");
        if (ck) void cacheSet(ck, result);
      }
    } catch (e) {
      if (mine !== latest.current) return;
      if (ck && isNetworkError(e)) {
        const cached = await cacheGet<T>(ck);
        if (mine !== latest.current) return;
        if (cached !== undefined) {
          setData(cached);
          setFromCache(true);
          setError("");
          return;
        }
      }
      setError(words(e));
    }
  }, [getCacheKey]);

  useEffect(() => {
    void reload();
  }, [key, reload]);

  useEffect(() => {
    const onSynced = () => void reload();
    window.addEventListener("ahc-data-changed", onSynced);
    return () => window.removeEventListener("ahc-data-changed", onSynced);
  }, [reload]);

  return { data, error, reload, fromCache };
}

/** Runs a save once at a time and keeps its error message for the form. Resolves to true when it worked. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const save = async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(words(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, save };
}

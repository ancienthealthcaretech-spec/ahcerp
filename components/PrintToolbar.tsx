"use client";
import { useEffect, useState } from "react";

export type PaperSize = "a4" | "a5" | "thermal80" | "thermal58";

const paperLabels: Record<PaperSize, string> = {
  a4: "A4 (Full page)",
  a5: "A5 (Half page)",
  thermal80: "Thermal 80mm",
  thermal58: "Thermal 58mm",
};

const pageRules: Record<PaperSize, string> = {
  a4: "@page { size: A4 portrait; margin: 12mm; }",
  a5: "@page { size: A5 portrait; margin: 8mm; }",
  thermal80: "@page { size: 80mm auto; margin: 3mm; }",
  thermal58: "@page { size: 58mm auto; margin: 2mm; }",
};

const STORAGE_KEY = "ahc-print-prefs";

export function PrintToolbar({
  title,
  allowThermal = false,
  allowLetterhead = true,
  defaultSize = "a4",
}: {
  title: string;
  allowThermal?: boolean;
  allowLetterhead?: boolean;
  defaultSize?: PaperSize;
}) {
  const [size, setSize] = useState<PaperSize>(defaultSize);
  const [letterhead, setLetterhead] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { size?: PaperSize; letterhead?: boolean };
      if (saved.size && (allowThermal || !saved.size.startsWith("thermal"))) {
        setSize(saved.size);
      }
      if (typeof saved.letterhead === "boolean") setLetterhead(saved.letterhead);
    } catch {
      // ignore storage errors
    }
  }, [allowThermal]);

  const updatePrefs = (nextSize: PaperSize, nextLetterhead: boolean) => {
    setSize(nextSize);
    setLetterhead(nextLetterhead);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ size: nextSize, letterhead: nextLetterhead }));
    } catch {
      // ignore storage errors
    }
  };

  const print = () => {
    const prevTitle = document.title;
    document.title = title;

    const style = document.createElement("style");
    style.id = "ahc-dynamic-page";
    style.textContent = `@media print { ${pageRules[size]} }`;
    document.head.appendChild(style);

    const classes = [`print-${size}`, ...(allowLetterhead && letterhead ? ["print-letterhead"] : [])];
    document.body.classList.add(...classes);

    const cleanup = () => {
      document.title = prevTitle;
      document.body.classList.remove(...classes);
      style.remove();
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    // Fallback cleanup in case afterprint doesn't fire in some browsers.
    setTimeout(cleanup, 1500);
  };

  const sizes: PaperSize[] = allowThermal ? ["a4", "a5", "thermal80", "thermal58"] : ["a4", "a5"];

  return (
    <div className="print-bar no-print" role="group" aria-label="Printing options">
      <button type="button" className="btn" onClick={print}>Print / Save PDF</button>
      <label className="print-opt">
        <span>Paper</span>
        <select value={size} onChange={(e) => updatePrefs(e.target.value as PaperSize, letterhead)}>
          {sizes.map((s) => (
            <option key={s} value={s}>{paperLabels[s]}</option>
          ))}
        </select>
      </label>
      {allowLetterhead && !size.startsWith("thermal") && (
        <label className="check" style={{ minHeight: 36, fontWeight: 500, fontSize: 13.5 }}>
          <input
            type="checkbox"
            checked={letterhead}
            onChange={(e) => updatePrefs(size, e.target.checked)}
          />
          Pre-printed letterhead
        </label>
      )}
    </div>
  );
}

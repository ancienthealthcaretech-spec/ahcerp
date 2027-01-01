import type { Item, Supplier, SupplierItemAlias } from "./db";
import { monthEnd } from "./format";

export type ScannedSupplier = {
  name: string;
  gst_no: string;
  phone: string;
  address: string;
};

export type ScannedLine = {
  raw_name: string;
  hsn: string;
  qty: number;
  free_qty: number;
  old_mrp?: number | null;
  mrp?: number | null;
  unit_price?: number | null;
  gross_value?: number | null;
  discount_amt?: number | null;
  gst_pct?: number | null;
  net_value: number;
  batch_no: string;
  expiry: string;
  confidence: "high" | "medium" | "low";
};

export type ScannedBill = {
  supplier: ScannedSupplier;
  invoice_no: string;
  invoice_date: string;
  bill_amount?: number | null;
  taxable_value?: number | null;
  cgst?: number | null;
  sgst?: number | null;
  old_balance?: number | null;
  lines: ScannedLine[];
  warnings: string[];
};

export type MatchSource = "alias" | "exact" | "fuzzy" | "none";

export type ReviewLine = {
  key: string;
  include: boolean;
  raw_name: string;
  hsn: string;
  item_id: string;
  match_source: MatchSource;
  qty: string;
  free_qty: string;
  batch_no: string;
  expiry: string;
  net_value: string;
  gst_pct: string;
  mrp: string;
  old_mrp: string;
  update_mrp: boolean;
  confidence: "high" | "medium" | "low";
};

/** Normalize names for matching: lowercase, keep letters/numbers as spaces. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "tab", "tabs", "tablet", "tablets", "cap", "caps", "capsule", "capsules",
  "oint", "ointment", "syrup", "syp", "gel", "oil", "taila", "tailam",
  "strip", "bottle", "btl", "pack", "nos", "gm", "g", "ml", "lt", "ltr", "kg",
  "avt", "moos", "vasu", "rajah", "win", "wintrust", "ayurlabs", "ayulabs", "fizikem",
]);

function tokens(s: string): string[] {
  return normalizeName(s)
    .split(" ")
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w));
}

function similarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;

  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;

  // Give higher weight to distinctive non-stop words (medicine names).
  const coreA = ta.filter((w) => !STOP_WORDS.has(w));
  const coreB = tb.filter((w) => !STOP_WORDS.has(w));
  const setB = new Set(coreB.length ? coreB : tb);
  const listA = coreA.length ? coreA : ta;

  let hits = 0;
  for (const w of listA) {
    if (setB.has(w)) {
      hits += 1;
    } else if (w.length >= 4 && [...setB].some((x) => x.length >= 4 && (x.startsWith(w.slice(0, 4)) || w.startsWith(x.slice(0, 4))))) {
      hits += 0.7;
    }
  }
  return hits / Math.max(listA.length, setB.size);
}

/** Match scanned supplier header by GSTIN first, then name similarity. */
export function matchSupplier(scanned: ScannedSupplier, suppliers: Supplier[]): Supplier | null {
  const gst = (scanned.gst_no || "").trim().toUpperCase().replace(/\s+/g, "");
  if (gst.length >= 10) {
    const byGst = suppliers.find((s) => (s.gst_no || "").trim().toUpperCase().replace(/\s+/g, "") === gst);
    if (byGst) return byGst;
  }
  const name = normalizeName(scanned.name || "");
  if (!name) return null;
  const exact = suppliers.find((s) => normalizeName(s.name) === name);
  if (exact) return exact;

  let best: { s: Supplier; score: number } | null = null;
  for (const s of suppliers) {
    const score = similarity(scanned.name, s.name);
    if (score >= 0.6 && (!best || score > best.score)) best = { s, score };
  }
  return best?.s ?? null;
}

/** Match a scanned line item using alias memory first, then exact name, then fuzzy score. */
export function matchItem(
  rawName: string,
  items: Item[],
  aliases: SupplierItemAlias[],
  supplierId: string,
): { item: Item | null; source: MatchSource } {
  const norm = normalizeName(rawName);
  if (!norm) return { item: null, source: "none" };

  if (supplierId) {
    const alias = aliases.find((a) => a.supplier_id === supplierId && normalizeName(a.raw_name) === norm);
    if (alias) {
      const found = items.find((i) => i.id === alias.item_id);
      if (found) return { item: found, source: "alias" };
    }
  }

  const exact = items.find((i) => normalizeName(i.name) === norm);
  if (exact) return { item: exact, source: "exact" };

  let best: { item: Item; score: number } | null = null;
  for (const item of items) {
    const score = similarity(rawName, item.name);
    if (score >= 0.45 && (!best || score > best.score)) best = { item, score };
  }
  if (best) return { item: best.item, source: "fuzzy" };
  return { item: null, source: "none" };
}

/** Compute effective line cost based on whether printed Net Value already includes GST. */
export function lineCost(line: Pick<ReviewLine, "net_value" | "gst_pct">, addGst: boolean): number {
  const net = Number(line.net_value) || 0;
  if (!addGst) return round2(net);
  const gst = Number(line.gst_pct) || 0;
  return round2(net * (1 + gst / 100));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Compare summed lines against printed bill amount. Returns mismatch warning or null. */
export function totalMismatchWarning(linesSum: number, billAmount?: number | null): string | null {
  if (billAmount == null || !Number.isFinite(billAmount) || billAmount <= 0) return null;
  const diff = Math.abs(round2(linesSum - billAmount));
  if (diff <= 2) return null;
  return `Lines sum to ₹${linesSum.toFixed(2)}, but printed bill total is ₹${billAmount.toFixed(2)} (difference ₹${diff.toFixed(2)}). Check for missing pages or GST.`;
}

/** Build the `add_stock` RPC payload from reviewed lines. */
export function buildAddStockPayload(opts: {
  requestId: string;
  supplierId: string;
  supplierName: string;
  invoiceNo: string;
  purchaseDate: string;
  paid: boolean;
  mode: string;
  addGst: boolean;
  lines: ReviewLine[];
}) {
  const chosen = opts.lines.filter((l) => l.include);
  return {
    request_id: opts.requestId,
    opening: false,
    supplier_id: opts.supplierId || "",
    supplier: opts.supplierName.trim(),
    invoice_no: opts.invoiceNo.trim(),
    purchase_date: opts.purchaseDate,
    paid: opts.paid,
    mode: opts.mode,
    lines: chosen.map((l) => ({
      item_id: l.item_id,
      batch_no: l.batch_no.trim(),
      expiry: l.expiry ? monthEnd(l.expiry) : null,
      qty: round2((Number(l.qty) || 0) + (Number(l.free_qty) || 0)),
      cost: lineCost(l, opts.addGst),
    })),
  };
}

/** Compress an image file in the browser (~1600px max side, JPEG 0.8) for fast Edge Function upload. */
export async function compressImage(file: File, maxDim = 1600, quality = 0.8): Promise<{ data: string; mimeType: string; dataUrl: string }> {
  if (!file.type.startsWith("image/")) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    const b64 = btoa(binary);
    return { data: b64, mimeType: file.type || "application/octet-stream", dataUrl: "" };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => { URL.revokeObjectURL(url); resolve(el); };
    el.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}.`)); };
    el.src = url;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { data: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg", dataUrl };
}

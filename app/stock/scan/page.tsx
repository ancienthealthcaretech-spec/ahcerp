"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useState } from "react";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import {
  buildAddStockPayload,
  compressImage,
  lineCost,
  matchItem,
  matchSupplier,
  normalizeName,
  normalizeScannedResponse,
  type ReviewLine,
  round2,
  type ScannedBill,
  type ScannedBillResponse,
  totalMismatchWarning,
} from "@/lib/billScan";
import { db, type Item, must, type Supplier, type SupplierItemAlias } from "@/lib/db";
import { money, today, uuid } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

type PageImage = { key: string; name: string; mimeType: string; data: string; dataUrl: string };

type InvoiceDraft = {
  key: string;
  requestId: string;
  scanned: ScannedBill;
  supplierId: string;
  supplierName: string;
  invoiceNo: string;
  purchaseDate: string;
  paid: boolean;
  mode: string;
  addGst: boolean;
  lines: ReviewLine[];
  savedPurchaseId: string | null;
};

export default function ScanBillPage() {
  const router = useRouter();
  const { can } = useMe();
  const [pages, setPages] = useState<PageImage[]>([]);
  const [activePage, setActivePage] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [drafts, setDrafts] = useState<InvoiceDraft[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [scanBatchId, setScanBatchId] = useState(uuid);
  const [uploadedPaths, setUploadedPaths] = useState<string[] | null>(null);
  const [uploadWarning, setUploadWarning] = useState("");

  const active = drafts[activeIdx] ?? null;
  const scanned = active?.scanned ?? null;
  const supplierId = active?.supplierId ?? "";
  const supplierName = active?.supplierName ?? "";
  const invoiceNo = active?.invoiceNo ?? "";
  const purchaseDate = active?.purchaseDate ?? today();
  const paid = active?.paid ?? false;
  const mode = active?.mode ?? "bank";
  const addGst = active?.addGst ?? false;
  const lines = active?.lines ?? [];

  const patchActive = (part: Partial<InvoiceDraft>) =>
    setDrafts((prev) => prev.map((d, i) => (i === activeIdx ? { ...d, ...part } : d)));

  const [creatingItemKey, setCreatingItemKey] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState("");
  const [newItemUnit, setNewItemUnit] = useState("strip");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [newItemHsn, setNewItemHsn] = useState("");

  const [extraItems, setExtraItems] = useState<Item[]>([]);
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);
  const { busy, error, save } = useSave();

  const ref = useLoad(async () => {
    const [items, suppliers, aliases] = await Promise.all([
      must(db.from("items").select("*").eq("kind", "medicine").order("name")) as Promise<Item[]>,
      must(db.from("suppliers").select("*").eq("active", true).order("name")) as Promise<Supplier[]>,
      must(db.from("supplier_item_aliases").select("*")) as Promise<SupplierItemAlias[]>,
    ]);
    return { items, suppliers, aliases };
  });

  const allItems = useMemo(() => {
    const map = new Map<string, Item>();
    for (const i of ref.data?.items ?? []) map.set(i.id, i);
    for (const i of extraItems) map.set(i.id, i);
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ref.data?.items, extraItems]);

  const allSuppliers = useMemo(() => {
    const map = new Map<string, Supplier>();
    for (const s of ref.data?.suppliers ?? []) map.set(s.id, s);
    for (const s of extraSuppliers) map.set(s.id, s);
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ref.data?.suppliers, extraSuppliers]);

  // Duplicate invoice check
  useEffect(() => {
    const inv = invoiceNo.trim();
    if (!inv || !scanned) {
      setDuplicateId(null);
      return;
    }
    let alive = true;
    const q = db.from("purchases").select("id").ilike("invoice_no", inv).is("void_reason", null).limit(1);
    const filtered = supplierId ? q.eq("supplier_id", supplierId) : q.ilike("supplier", supplierName.trim() || inv);
    filtered.then(({ data }) => {
      if (alive) setDuplicateId(data?.[0]?.id ?? null);
    });
    return () => { alive = false; };
  }, [supplierId, supplierName, invoiceNo, scanned]);

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!files.length) return;
    setScanError("");
    const room = Math.max(0, 10 - pages.length);
    const picked = files.slice(0, room);
    try {
      const processed = await Promise.all(
        picked.map(async (file) => {
          const c = await compressImage(file);
          return { key: uuid(), name: file.name, ...c };
        }),
      );
      setPages((prev) => [...prev, ...processed]);
      setUploadedPaths(null);
      setUploadWarning("");
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Could not load selected file.");
    }
  };

  const toDraft = (bill: ScannedBill, items: Item[], suppliers: Supplier[], aliases: SupplierItemAlias[]): InvoiceDraft => {
    const matchedSup = matchSupplier(bill.supplier, suppliers);
    const sid = matchedSup?.id ?? "";
    return {
      key: uuid(),
      requestId: uuid(),
      scanned: bill,
      supplierId: sid,
      supplierName: matchedSup ? matchedSup.name : bill.supplier.name || "",
      invoiceNo: bill.invoice_no || "",
      purchaseDate: /^\d{4}-\d{2}-\d{2}$/.test(bill.invoice_date) && bill.invoice_date <= today() ? bill.invoice_date : today(),
      paid: false,
      mode: "bank",
      addGst: false,
      savedPurchaseId: null,
      lines: (bill.lines ?? []).map((l) => {
        const m = matchItem(l.raw_name, items, aliases, sid);
        return {
          key: uuid(),
          sl_no: l.sl_no ?? null,
          include: true,
          raw_name: l.raw_name,
          hsn: l.hsn || "",
          item_id: m.item?.id ?? "",
          match_source: m.source,
          qty: String(l.qty ?? 0),
          free_qty: String(l.free_qty ?? 0),
          batch_no: l.batch_no || "",
          expiry: /^\d{4}-(0[1-9]|1[0-2])$/.test(l.expiry || "") ? l.expiry : "",
          unit_price: l.unit_price != null ? String(l.unit_price) : "",
          gross_value: l.gross_value != null ? String(l.gross_value) : "",
          discount_amt: l.discount_amt != null ? String(l.discount_amt) : "",
          net_value: String(l.net_value ?? l.gross_value ?? 0),
          gst_pct: l.gst_pct != null ? String(l.gst_pct) : "",
          gst_amt: l.gst_amt != null ? String(l.gst_amt) : "",
          mrp: l.mrp != null ? String(l.mrp) : "",
          old_mrp: l.old_mrp != null ? String(l.old_mrp) : "",
          update_mrp: false,
          confidence: l.confidence || "medium",
        };
      }),
    };
  };

  const runScan = async () => {
    if (!pages.length || !ref.data) return;
    setScanning(true);
    setScanError("");
    try {
      const { data, error: fnErr } = await db.functions.invoke<ScannedBillResponse>("scan-bill", {
        body: { images: pages.map((p) => ({ mimeType: p.mimeType, data: p.data })) },
      });
      if (fnErr) {
        let serverMsg = "";
        const ctx = (fnErr as { context?: Response }).context;
        if (ctx && typeof ctx.json === "function") {
          try {
            const payload = (await ctx.clone().json()) as { error?: string; message?: string };
            serverMsg = payload.error || payload.message || "";
          } catch {
            try {
              serverMsg = await ctx.clone().text();
            } catch {
              serverMsg = "";
            }
          }
        }
        throw new Error(serverMsg || fnErr.message || "Could not reach the bill scanner service.");
      }
      if (!data || data.error) throw new Error(data?.error || "Could not extract data from this bill.");
      const bills = normalizeScannedResponse(data);
      if (!bills.length) throw new Error("No invoices were detected in these file(s).");
      setDrafts(bills.map((b) => toDraft(b, allItems, allSuppliers, ref.data!.aliases)));
      setActiveIdx(0);
      setScanBatchId(uuid());
      setUploadedPaths(null);
      setUploadWarning("");
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : "Bill scanner is unavailable. Check your connection or enter the purchase manually.",
      );
    } finally {
      setScanning(false);
    }
  };

  const updateLine = (key: string, part: Partial<ReviewLine>) =>
    setDrafts((prev) =>
      prev.map((d, i) =>
        i === activeIdx ? { ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...part } : l)) } : d,
      ),
    );

  const createSupplier = () => {
    if (!scanned?.supplier.name.trim()) return;
    void save(async () => {
      const created = (await must(
        db
          .from("suppliers")
          .insert({
            name: scanned.supplier.name.trim(),
            gst_no: (scanned.supplier.gst_no || "").trim(),
            phone: (scanned.supplier.phone || "").trim(),
            address: (scanned.supplier.address || "").trim(),
            upi_id: (scanned.supplier.upi_id || "").trim(),
            bank_name: (scanned.supplier.bank_name || "").trim(),
            bank_account_no: (scanned.supplier.bank_account_no || "").trim(),
            bank_ifsc: (scanned.supplier.bank_ifsc || "").trim(),
            bank_branch: (scanned.supplier.bank_branch || "").trim(),
          })
          .select("*")
          .single(),
      )) as Supplier;
      setExtraSuppliers((prev) => [...prev, created]);
      patchActive({ supplierId: created.id, supplierName: created.name });
    });
  };

  const openCreateMedicine = (l: ReviewLine) => {
    setCreatingItemKey(l.key);
    setNewItemName(l.raw_name);
    setNewItemUnit("strip");
    setNewItemPrice(l.mrp || "");
    setNewItemHsn(l.hsn || "");
  };

  const saveNewMedicine = (e: FormEvent) => {
    e.preventDefault();
    if (!creatingItemKey || !newItemName.trim()) return;
    void save(async () => {
      const created = (await must(
        db
          .from("items")
          .insert({
            kind: "medicine",
            name: newItemName.trim(),
            unit: newItemUnit.trim(),
            price: newItemPrice ? Number(newItemPrice) : null,
            hsn_code: newItemHsn.trim(),
          })
          .select("*")
          .single(),
      )) as Item;
      setExtraItems((prev) => [...prev, created]);
      updateLine(creatingItemKey, { item_id: created.id, match_source: "exact", update_mrp: false });
      setCreatingItemKey(null);
    });
  };

  const included = lines.filter((l) => l.include);
  const sumLines = round2(included.reduce((n, l) => n + lineCost(l, addGst), 0));
  const unmatchedCount = included.filter((l) => !l.item_id).length;
  const mismatch = scanned ? totalMismatchWarning(sumLines, scanned.bill_amount) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!active || active.savedPurchaseId || !included.length || unmatchedCount > 0) return;

    const currentIdx = activeIdx;
    const currentDraft = active;

    void save(async () => {
      const payload = buildAddStockPayload({
        requestId: currentDraft.requestId,
        supplierId: currentDraft.supplierId,
        supplierName: currentDraft.supplierName,
        invoiceNo: currentDraft.invoiceNo,
        purchaseDate: currentDraft.purchaseDate,
        paid: currentDraft.paid,
        mode: currentDraft.mode,
        addGst: currentDraft.addGst,
        lines: currentDraft.lines,
        meta: currentDraft.scanned,
      });
      await must(db.rpc("add_stock", { p: payload }));

      // Fetch the created purchase ID for optional metadata & redirect
      const pur = await db.from("purchases").select("id").eq("request_id", currentDraft.requestId).maybeSingle();
      const purchaseId = pur.data?.id ?? null;

      // Save confirmed aliases for future scans (best-effort)
      if (currentDraft.supplierId) {
        const aliasRows = included
          .filter((l) => l.raw_name.trim() && l.item_id)
          .map((l) => ({
            supplier_id: currentDraft.supplierId,
            raw_name: normalizeName(l.raw_name),
            item_id: l.item_id,
          }))
          .filter((r) => r.raw_name.length > 0);
        if (aliasRows.length) {
          await db.from("supplier_item_aliases").upsert(aliasRows, { onConflict: "clinic_id,supplier_id,raw_name" });
        }
      }

      // Apply opt-in MRP updates & backfill blank HSN codes
      for (const l of included) {
        if (!l.item_id) continue;
        const patch: Record<string, unknown> = {};
        if (l.update_mrp && l.mrp && Number(l.mrp) > 0) patch.price = Number(l.mrp);
        const existing = allItems.find((i) => i.id === l.item_id);
        if (l.hsn.trim() && existing && !existing.hsn_code) patch.hsn_code = l.hsn.trim();
        if (Object.keys(patch).length) await db.from("items").update(patch).eq("id", l.item_id);
      }

      // Upload scanned PDF/images once per scan batch and attach the exact file path(s) to every invoice
      if (purchaseId && pages.length > 0) {
        let paths = uploadedPaths;
        if (!paths) {
          const nextPaths: string[] = [];
          const errs: string[] = [];
          for (let i = 0; i < pages.length; i += 1) {
            const p = pages[i];
            if (!p.data) continue;
            const ext = p.mimeType === "application/pdf" ? "pdf" : "jpg";
            const safeName = `${scanBatchId}/page-${i + 1}.${ext}`;
            const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
            const up = await db.storage.from("supplier-bills").upload(safeName, bytes, { contentType: p.mimeType, upsert: true });
            if (up.error) errs.push(up.error.message);
            else nextPaths.push(safeName);
          }
          if (errs.length) setUploadWarning(`Could not save uploaded file(s) to Storage: ${errs[0]}`);
          else setUploadWarning("");
          paths = nextPaths;
          if (nextPaths.length === pages.length) setUploadedPaths(nextPaths);
        }
        if (paths.length) {
          const linkErr = await db.from("purchases").update({ bill_images: paths }).eq("id", purchaseId);
          if (linkErr.error) setUploadWarning(`Invoice saved, but could not link the uploaded file: ${linkErr.error.message}`);
        }
      }

      if (drafts.length === 1) {
        router.push(purchaseId ? `/stock/purchase/?id=${purchaseId}` : currentDraft.paid ? "/stock/?tab=purchases" : "/stock/?tab=credit");
        return;
      }

      // Multi-invoice mode: mark this draft saved and jump to the next unsaved invoice
      const nextDrafts = drafts.map((d, i) => (i === currentIdx ? { ...d, savedPurchaseId: purchaseId ?? "saved" } : d));
      setDrafts(nextDrafts);
      const nextUnsaved = nextDrafts.findIndex((d, i) => i !== currentIdx && !d.savedPurchaseId);
      if (nextUnsaved !== -1) setActiveIdx(nextUnsaved);
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/stock/">Stock</Link> / <span>Scan supplier bill</span>
      </nav>
      <Head title="Scan supplier bill">
        <Link className="btn line" href="/stock/add/">Enter manually</Link>
      </Head>

      <Loaded from={ref}>
        {() => (
          <>
            {!scanned ? (
              <section className="card">
                <h2>1. Take photo or upload invoice pages</h2>
                <p className="soft">
                  Supports single or multi-page GST invoices and PDFs containing multiple invoices (up to 10 files). Review every extracted invoice before stock is added.
                </p>

                <div className="actions">
                  <label className="btn" style={{ cursor: "pointer" }}>
                    Take photo
                    <input type="file" accept="image/*" capture="environment" multiple onChange={onFiles} style={{ display: "none" }} />
                  </label>
                  <label className="btn line" style={{ cursor: "pointer" }}>
                    Upload image / PDF
                    <input type="file" accept="image/*,application/pdf" multiple onChange={onFiles} style={{ display: "none" }} />
                  </label>
                </div>

                {pages.length > 0 && (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12 }}>
                      {pages.map((p, idx) => (
                        <div key={p.key} className="panel" style={{ padding: 10, gap: 8 }}>
                          {p.dataUrl ? (
                            <img src={p.dataUrl} alt={`Bill page ${idx + 1}`} style={{ width: "100%", height: 150, objectFit: "cover", borderRadius: 8 }} />
                          ) : (
                            <div style={{ height: 150, display: "grid", placeItems: "center", background: "var(--cream)", borderRadius: 8 }}>
                              <small>{p.name}</small>
                            </div>
                          )}
                          <div className="head">
                            <small>Page {idx + 1}</small>
                            <button type="button" className="quiet red" onClick={() => setPages((prev) => prev.filter((x) => x.key !== p.key))}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="actions">
                      <button type="button" className="btn" disabled={scanning} onClick={runScan}>
                        {scanning ? "Reading bill…" : `Read ${pages.length} page${pages.length > 1 ? "s" : ""}`}
                      </button>
                      <button type="button" className="btn line" disabled={scanning} onClick={() => setPages([])}>
                        Clear pages
                      </button>
                    </div>
                  </>
                )}

                <Problem>{scanError}</Problem>
              </section>
            ) : (
              <form onSubmit={submit} style={{ gap: 20 }}>
                {drafts.length > 1 && (
                  <section className="card">
                    <div className="head">
                      <h2>Found {drafts.length} invoices ({drafts.filter((d) => d.savedPurchaseId).length} saved)</h2>
                      <button type="button" className="btn line small" onClick={() => setDrafts([])}>
                        Rescan
                      </button>
                    </div>
                    <div className="actions" style={{ flexWrap: "wrap", gap: 8 }}>
                      {drafts.map((d, idx) => {
                        const dTotal = round2(d.lines.filter((l) => l.include).reduce((n, l) => n + lineCost(l, d.addGst), 0));
                        const dUnmatched = d.lines.filter((l) => l.include && !l.item_id).length;
                        return (
                          <button
                            key={d.key}
                            type="button"
                            className={`btn small ${idx === activeIdx ? "" : "line"}`}
                            onClick={() => setActiveIdx(idx)}
                          >
                            {d.invoiceNo || `Invoice ${idx + 1}`} · {money(dTotal)}
                            {d.savedPurchaseId ? " ✓" : dUnmatched > 0 ? ` (${dUnmatched}?)` : ""}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {active?.savedPurchaseId && (
                  <div className="card" style={{ borderLeft: "4px solid var(--green)", background: "var(--green-soft)" }}>
                    <div className="head">
                      <b>Invoice {invoiceNo || activeIdx + 1} saved</b>
                      {active.savedPurchaseId !== "saved" && (
                        <Link className="btn line small" href={`/stock/purchase/?id=${active.savedPurchaseId}`}>
                          View saved purchase
                        </Link>
                      )}
                    </div>
                  </div>
                )}
                {duplicateId && (
                  <div className="problem" role="alert">
                    Invoice <b>{invoiceNo}</b> already exists for this supplier.{" "}
                    <Link href={`/stock/purchase/?id=${duplicateId}`}>View existing purchase</Link> before saving again.
                  </div>
                )}

                {mismatch && (
                  <div className="card" style={{ borderLeft: "4px solid var(--gold)", background: "var(--gold-soft)" }}>
                    <b>Check bill total</b>
                    <p>{mismatch}</p>
                  </div>
                )}

                {scanned.warnings.length > 0 && (
                  <div className="card" style={{ borderLeft: "4px solid var(--gold)" }}>
                    <b>Scanner notes</b>
                    <ul style={{ display: "grid", gap: 4 }}>
                      {scanned.warnings.map((w, i) => <li key={i}><small>{w}</small></li>)}
                    </ul>
                  </div>
                )}

                {pages.some((p) => p.dataUrl) && (
                  <section className="card">
                    <div className="head">
                      <h2>Scanned bill</h2>
                      <div className="actions">
                        {pages.map((p, idx) => (
                          <button
                            key={p.key}
                            type="button"
                            className={`btn small ${idx === activePage ? "" : "line"}`}
                            onClick={() => setActivePage(idx)}
                          >
                            Page {idx + 1}
                          </button>
                        ))}
                        <button type="button" className="btn line small" onClick={() => setDrafts([])}>
                          Rescan
                        </button>
                      </div>
                    </div>
                    {pages[activePage]?.dataUrl && (
                      <div style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--rule)", borderRadius: 10 }}>
                        <img
                          src={pages[activePage].dataUrl}
                          alt={`Bill page ${activePage + 1}`}
                          style={{ width: "100%", display: "block" }}
                        />
                      </div>
                    )}
                  </section>
                )}

                <section className="card">
                  <div className="head">
                    <h2>Supplier &amp; invoice</h2>
                    {!supplierId && scanned.supplier.name && (
                      <button type="button" className="btn line small" disabled={busy} onClick={createSupplier}>
                        + Add &ldquo;{scanned.supplier.name}&rdquo; to suppliers
                      </button>
                    )}
                  </div>
                  <div className="quad">
                    <Field label="Matched supplier">
                      <select
                        value={supplierId}
                        onChange={(e) => {
                          const sid = e.target.value;
                          const s = allSuppliers.find((x) => x.id === sid);
                          patchActive({ supplierId: sid, ...(s ? { supplierName: s.name } : {}) });
                        }}
                      >
                        <option value="">— Not in directory —</option>
                        {allSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Supplier name">
                      <input required={!supplierId} value={supplierName} onChange={(e) => patchActive({ supplierName: e.target.value })} />
                    </Field>
                    <Field label="Invoice no">
                      <input value={invoiceNo} onChange={(e) => patchActive({ invoiceNo: e.target.value })} />
                    </Field>
                    <Field label="Invoice date">
                      <input type="date" required max={today()} value={purchaseDate} onChange={(e) => patchActive({ purchaseDate: e.target.value })} />
                    </Field>
                  </div>
                  <div className="actions" style={{ gap: 18 }}>
                    <label className="check">
                      <input type="checkbox" checked={paid} onChange={(e) => patchActive({ paid: e.target.checked })} />
                      Already paid
                    </label>
                    {!paid && <span className="badge gold">Will be tracked under Supplier credit</span>}
                  </div>
                  {(scanned.invoice_type || scanned.supplier.gst_no || scanned.supplier.upi_id || scanned.supplier.bank_account_no || scanned.old_balance != null || scanned.received_cash != null || scanned.total_balance != null || scanned.taxable_value != null) && (
                    <dl className="note-grid" style={{ marginTop: 8 }}>
                      {scanned.invoice_type && <div><dt>Type</dt><dd>{scanned.invoice_type}</dd></div>}
                      {scanned.supplier.gst_no && <div><dt>Supplier GSTIN</dt><dd>{scanned.supplier.gst_no}</dd></div>}
                      {scanned.supplier.upi_id && <div><dt>Supplier UPI</dt><dd>{scanned.supplier.upi_id}</dd></div>}
                      {scanned.supplier.bank_account_no && (
                        <div>
                          <dt>Bank details</dt>
                          <dd>{[scanned.supplier.bank_name, scanned.supplier.bank_account_no, scanned.supplier.bank_ifsc, scanned.supplier.bank_branch].filter(Boolean).join(" · ")}</dd>
                        </div>
                      )}
                      {scanned.taxable_value != null && <div><dt>Taxable value</dt><dd>{money(scanned.taxable_value)}</dd></div>}
                      {(scanned.cgst != null || scanned.sgst != null) && (
                        <div><dt>CGST / SGST</dt><dd>{money(scanned.cgst ?? 0)} / {money(scanned.sgst ?? 0)}</dd></div>
                      )}
                      {scanned.old_balance != null && <div><dt>Old balance (printed)</dt><dd>{money(scanned.old_balance)}</dd></div>}
                      {scanned.received_cash != null && <div><dt>Received cash (printed)</dt><dd>{money(scanned.received_cash)}</dd></div>}
                      {scanned.total_balance != null && <div><dt>Total balance (printed)</dt><dd>{money(scanned.total_balance)}</dd></div>}
                    </dl>
                  )}
                  {paid && (
                    <div style={{ maxWidth: 280 }}>
                      <Field label="Paid by"><Mode bank value={mode} onChange={(v) => patchActive({ mode: v })} /></Field>
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="head">
                    <h2>Review extracted medicines ({included.length})</h2>
                    <label className="check" style={{ minHeight: 34, fontSize: 13.5 }}>
                      <input type="checkbox" checked={addGst} onChange={(e) => patchActive({ addGst: e.target.checked })} />
                      Add GST % on top of line net value
                    </label>
                  </div>

                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Add</th>
                          <th>Medicine (Bill text &amp; Match)</th>
                          <th>Qty</th>
                          <th>Free</th>
                          <th>Batch</th>
                          <th>Expiry</th>
                          <th className="num">Buy / unit</th>
                          <th className="num">MRP (Sell)</th>
                          <th className="num">Line cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l) => {
                          const matchedItem = allItems.find((i) => i.id === l.item_id);
                          const mrpDiff = matchedItem && l.mrp && matchedItem.price !== Number(l.mrp);
                          return (
                            <tr key={l.key} className={!l.include ? "off" : undefined}>
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={`Include ${l.raw_name}`}
                                  checked={l.include}
                                  onChange={(e) => updateLine(l.key, { include: e.target.checked })}
                                />
                              </td>
                              <td style={{ minWidth: 230 }}>
                                <div style={{ display: "grid", gap: 6 }}>
                                  <div className="actions" style={{ gap: 6 }}>
                                    <small>{l.raw_name}</small>
                                    {l.match_source === "alias" && <span className="badge green">Alias</span>}
                                    {l.match_source === "exact" && <span className="badge green">Exact</span>}
                                    {l.match_source === "fuzzy" && <span className="badge gold">Fuzzy</span>}
                                    {l.match_source === "none" && <span className="badge red">Unmatched</span>}
                                  </div>
                                  <div className="actions" style={{ gap: 6 }}>
                                    <select
                                      aria-label={`Match medicine for ${l.raw_name}`}
                                      value={l.item_id}
                                      style={{ flex: 1, minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 8px" }}
                                      onChange={(e) => updateLine(l.key, { item_id: e.target.value, match_source: e.target.value ? "exact" : "none" })}
                                    >
                                      <option value="">— Select medicine —</option>
                                      {allItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                                    </select>
                                    {can("fees") && !l.item_id && (
                                      <button type="button" className="btn line small" onClick={() => openCreateMedicine(l)}>
                                        + New
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td style={{ width: 78 }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  value={l.qty}
                                  onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                                  style={{ width: 68, minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 6px" }}
                                />
                              </td>
                              <td style={{ width: 72 }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  value={l.free_qty}
                                  onChange={(e) => updateLine(l.key, { free_qty: e.target.value })}
                                  style={{ width: 62, minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 6px" }}
                                />
                              </td>
                              <td style={{ width: 110 }}>
                                <input
                                  placeholder="Optional"
                                  value={l.batch_no}
                                  onChange={(e) => updateLine(l.key, { batch_no: e.target.value })}
                                  style={{ width: 98, minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 6px" }}
                                />
                              </td>
                              <td style={{ width: 130 }}>
                                <input
                                  type="month"
                                  value={l.expiry}
                                  onChange={(e) => updateLine(l.key, { expiry: e.target.value })}
                                  style={{ width: 122, minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 6px" }}
                                />
                              </td>
                              <td className="num" style={{ minWidth: 96 }}>
                                {(() => {
                                  const totalQty = (Number(l.qty) || 0) + (Number(l.free_qty) || 0);
                                  const effUnit = totalQty > 0 ? lineCost(l, addGst) / totalQty : 0;
                                  return (
                                    <>
                                      <div>{effUnit > 0 ? money(effUnit) : l.unit_price ? money(Number(l.unit_price)) : "—"}</div>
                                      {l.discount_amt && Number(l.discount_amt) > 0 && (
                                        <small style={{ display: "block" }}>Disc {money(Number(l.discount_amt))}</small>
                                      )}
                                    </>
                                  );
                                })()}
                              </td>
                              <td className="num" style={{ minWidth: 116 }}>
                                {(() => {
                                  const mrpNum = Number(l.mrp) || 0;
                                  const totalQty = (Number(l.qty) || 0) + (Number(l.free_qty) || 0);
                                  const effUnit = totalQty > 0 ? lineCost(l, addGst) / totalQty : 0;
                                  const margin = mrpNum > 0 && effUnit > 0 ? ((mrpNum - effUnit) / mrpNum) * 100 : null;
                                  return (
                                    <>
                                      <div>{l.mrp ? money(mrpNum) : "—"}</div>
                                      {l.old_mrp && Number(l.old_mrp) > 0 && Number(l.old_mrp) !== mrpNum && (
                                        <small style={{ display: "block" }}>Old {money(Number(l.old_mrp))}</small>
                                      )}
                                      {margin != null && (
                                        <small style={{ display: "block", color: margin >= 0 ? "var(--green)" : "var(--red)" }}>
                                          {margin.toFixed(1)}% margin
                                        </small>
                                      )}
                                      {mrpDiff && (
                                        <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, color: "var(--soft)" }}>
                                          <input
                                            type="checkbox"
                                            checked={l.update_mrp}
                                            onChange={(e) => updateLine(l.key, { update_mrp: e.target.checked })}
                                          />
                                          Update ({matchedItem.price != null ? money(matchedItem.price) : "unset"})
                                        </label>
                                      )}
                                    </>
                                  );
                                })()}
                              </td>
                              <td className="num" style={{ width: 115 }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  value={l.net_value}
                                  onChange={(e) => updateLine(l.key, { net_value: e.target.value })}
                                  style={{ width: 88, textAlign: "right", minHeight: 36, borderRadius: 8, border: "1px solid #bfb8aa", padding: "4px 6px" }}
                                />
                                {addGst && l.gst_pct && <small style={{ display: "block" }}>+{l.gst_pct}% → {money(lineCost(l, true))}</small>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="sums">
                    <div><span>Selected lines total</span><span>{money(sumLines)}</span></div>
                    {scanned.bill_amount != null && <div><span>Printed bill total</span><span>{money(scanned.bill_amount)}</span></div>}
                    <div className="strong"><span>Purchase total to save</span><span>{money(sumLines)}</span></div>
                  </div>
                </section>

                {unmatchedCount > 0 && (
                  <div className="problem">
                    {unmatchedCount} selected line{unmatchedCount > 1 ? "s are" : " is"} not matched to a medicine yet. Select a medicine, create a new one, or uncheck the row.
                  </div>
                )}

                {uploadWarning && (
                  <div className="problem" role="alert">{uploadWarning}</div>
                )}

                <Problem>{error}</Problem>

                <div className="form-actions">
                  <Link className="btn line" href="/stock/">Cancel</Link>
                  <button className="btn" disabled={busy || Boolean(active?.savedPurchaseId) || !included.length || unmatchedCount > 0}>
                    {active?.savedPurchaseId
                      ? "Already saved"
                      : busy
                        ? "Saving…"
                        : paid
                          ? "Confirm & add stock"
                          : "Confirm & save on credit"}
                  </button>
                </div>
              </form>
            )}

            {creatingItemKey && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Create new medicine"
                style={{
                  position: "fixed",
                  inset: 0,
                  background: "rgba(20, 35, 28, 0.45)",
                  display: "grid",
                  placeItems: "center",
                  padding: 16,
                  zIndex: 50,
                }}
              >
                <form className="card" style={{ width: "100%", maxWidth: 440 }} onSubmit={saveNewMedicine}>
                  <h2>New medicine</h2>
                  <Field label="Medicine name">
                    <input required value={newItemName} onChange={(e) => setNewItemName(e.target.value)} />
                  </Field>
                  <div className="pair">
                    <Field label="Unit">
                      <input value={newItemUnit} onChange={(e) => setNewItemUnit(e.target.value)} placeholder="strip / bottle" />
                    </Field>
                    <Field label="Selling price / MRP (₹)">
                      <input type="number" step="0.01" min={0} value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} />
                    </Field>
                  </div>
                  <Field label="HSN code (optional)">
                    <input value={newItemHsn} onChange={(e) => setNewItemHsn(e.target.value)} />
                  </Field>
                  <div className="actions" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn line" onClick={() => setCreatingItemKey(null)}>Cancel</button>
                    <button className="btn" disabled={busy}>Create &amp; match</button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

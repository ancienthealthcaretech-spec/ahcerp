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
  type ReviewLine,
  round2,
  type ScannedBill,
  totalMismatchWarning,
} from "@/lib/billScan";
import { db, type Item, must, type Supplier, type SupplierItemAlias } from "@/lib/db";
import { money, today, uuid } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

type PageImage = { key: string; name: string; mimeType: string; data: string; dataUrl: string };

export default function ScanBillPage() {
  const router = useRouter();
  const { can } = useMe();
  const [pages, setPages] = useState<PageImage[]>([]);
  const [activePage, setActivePage] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanned, setScanned] = useState<ScannedBill | null>(null);
  const [request] = useState(uuid);

  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [paid, setPaid] = useState(false);
  const [mode, setMode] = useState("bank");
  const [addGst, setAddGst] = useState(false);
  const [lines, setLines] = useState<ReviewLine[]>([]);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);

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
    const room = Math.max(0, 5 - pages.length);
    const picked = files.slice(0, room);
    try {
      const processed = await Promise.all(
        picked.map(async (file) => {
          const c = await compressImage(file);
          return { key: uuid(), name: file.name, ...c };
        }),
      );
      setPages((prev) => [...prev, ...processed]);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Could not load selected image.");
    }
  };

  const applyScanned = (bill: ScannedBill, items: Item[], suppliers: Supplier[], aliases: SupplierItemAlias[]) => {
    const matchedSup = matchSupplier(bill.supplier, suppliers);
    const sid = matchedSup?.id ?? "";
    setSupplierId(sid);
    setSupplierName(matchedSup ? matchedSup.name : bill.supplier.name || "");
    setInvoiceNo(bill.invoice_no || "");
    setPurchaseDate(/^\d{4}-\d{2}-\d{2}$/.test(bill.invoice_date) && bill.invoice_date <= today() ? bill.invoice_date : today());
    setScanned(bill);
    setLines(
      (bill.lines ?? []).map((l) => {
        const m = matchItem(l.raw_name, items, aliases, sid);
        return {
          key: uuid(),
          include: true,
          raw_name: l.raw_name,
          hsn: l.hsn || "",
          item_id: m.item?.id ?? "",
          match_source: m.source,
          qty: String(l.qty ?? 0),
          free_qty: String(l.free_qty ?? 0),
          batch_no: l.batch_no || "",
          expiry: /^\d{4}-(0[1-9]|1[0-2])$/.test(l.expiry || "") ? l.expiry : "",
          net_value: String(l.net_value ?? l.gross_value ?? 0),
          gst_pct: l.gst_pct != null ? String(l.gst_pct) : "",
          mrp: l.mrp != null ? String(l.mrp) : "",
          old_mrp: l.old_mrp != null ? String(l.old_mrp) : "",
          update_mrp: false,
          confidence: l.confidence || "medium",
        };
      }),
    );
  };

  const runScan = async () => {
    if (!pages.length || !ref.data) return;
    setScanning(true);
    setScanError("");
    try {
      const { data, error: fnErr } = await db.functions.invoke<ScannedBill & { error?: string }>("scan-bill", {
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
      applyScanned(data, allItems, allSuppliers, ref.data.aliases);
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
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...part } : l)));

  const createSupplier = () => {
    if (!scanned?.supplier.name.trim()) return;
    void save(async () => {
      const created = (await must(
        db
          .from("suppliers")
          .insert({
            name: scanned.supplier.name.trim(),
            gst_no: scanned.supplier.gst_no.trim(),
            phone: scanned.supplier.phone.trim(),
            address: scanned.supplier.address.trim(),
          })
          .select("*")
          .single(),
      )) as Supplier;
      setExtraSuppliers((prev) => [...prev, created]);
      setSupplierId(created.id);
      setSupplierName(created.name);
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
    if (!included.length) return;
    if (unmatchedCount > 0) return;

    void save(async () => {
      const payload = buildAddStockPayload({
        requestId: request,
        supplierId,
        supplierName,
        invoiceNo,
        purchaseDate,
        paid,
        mode,
        addGst,
        lines,
      });
      await must(db.rpc("add_stock", { p: payload }));

      // Fetch the created purchase ID for optional metadata & redirect
      const pur = await db.from("purchases").select("id").eq("request_id", request).maybeSingle();
      const purchaseId = pur.data?.id;

      // Save confirmed aliases for future scans (best-effort)
      if (supplierId) {
        const aliasRows = included
          .filter((l) => l.raw_name.trim() && l.item_id)
          .map((l) => ({
            supplier_id: supplierId,
            raw_name: normalizeName(l.raw_name),
            item_id: l.item_id,
          }))
          .filter((r) => r.raw_name.length > 0);
        if (aliasRows.length) {
          await db.from("supplier_item_aliases").upsert(aliasRows, { onConflict: "clinic_id,supplier_id,raw_name" });
        }
      }

      // Apply opt-in MRP updates
      for (const l of included) {
        if (l.update_mrp && l.mrp && Number(l.mrp) > 0 && l.item_id) {
          await db.from("items").update({ price: Number(l.mrp) }).eq("id", l.item_id);
        }
      }

      // Best-effort tax metadata & Storage archive of scanned photos
      if (purchaseId) {
        const uploadedPaths: string[] = [];
        for (let i = 0; i < pages.length; i += 1) {
          const p = pages[i];
          if (!p.data) continue;
          const path = `${purchaseId}/page-${i + 1}.jpg`;
          const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
          const up = await db.storage.from("supplier-bills").upload(path, bytes, { contentType: p.mimeType, upsert: true });
          if (!up.error) uploadedPaths.push(path);
        }
        const gstTotal = (scanned?.cgst ?? 0) + (scanned?.sgst ?? 0);
        const meta: Record<string, unknown> = {};
        if (scanned?.taxable_value != null) meta.taxable_value = scanned.taxable_value;
        if (gstTotal > 0) meta.gst_amount = round2(gstTotal);
        if (uploadedPaths.length) meta.bill_images = uploadedPaths;
        if (Object.keys(meta).length) await db.from("purchases").update(meta).eq("id", purchaseId);
        router.push(`/stock/purchase/?id=${purchaseId}`);
        return;
      }

      router.push(paid ? "/stock/?tab=purchases" : "/stock/?tab=credit");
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
                  Supports single or multi-page GST supplier invoices (up to 5 pages). Review every extracted item before stock is added.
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
                        <button type="button" className="btn line small" onClick={() => setScanned(null)}>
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
                          setSupplierId(sid);
                          if (s) setSupplierName(s.name);
                        }}
                      >
                        <option value="">— Not in directory —</option>
                        {allSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Supplier name">
                      <input required={!supplierId} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
                    </Field>
                    <Field label="Invoice no">
                      <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
                    </Field>
                    <Field label="Invoice date">
                      <input type="date" required max={today()} value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
                    </Field>
                  </div>
                  <div className="actions" style={{ gap: 18 }}>
                    <label className="check">
                      <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
                      Already paid
                    </label>
                    {!paid && <span className="badge gold">Will be tracked under Supplier credit</span>}
                    {scanned.old_balance != null && scanned.old_balance > 0 && (
                      <small>Printed old balance (ignored): {money(scanned.old_balance)}</small>
                    )}
                  </div>
                  {paid && (
                    <div style={{ maxWidth: 280 }}>
                      <Field label="Paid by"><Mode bank value={mode} onChange={setMode} /></Field>
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="head">
                    <h2>Review extracted medicines ({included.length})</h2>
                    <label className="check" style={{ minHeight: 34, fontSize: 13.5 }}>
                      <input type="checkbox" checked={addGst} onChange={(e) => setAddGst(e.target.checked)} />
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
                          <th className="num">MRP</th>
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
                              <td className="num" style={{ minWidth: 110 }}>
                                <div>{l.mrp ? money(Number(l.mrp)) : "—"}</div>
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

                <Problem>{error}</Problem>

                <div className="form-actions">
                  <Link className="btn line" href="/stock/">Cancel</Link>
                  <button className="btn" disabled={busy || !included.length || unmatchedCount > 0}>
                    {busy ? "Saving…" : paid ? "Confirm & add stock" : "Confirm & save on credit"}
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

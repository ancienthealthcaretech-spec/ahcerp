"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import { type Batch, db, must, type Purchase, type SupplierPayment } from "@/lib/db";
import { date, modeName, money, uuid } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function PurchaseViewPage() {
  const router = useRouter();
  const { can } = useMe();
  const id = useSearchParams().get("id") ?? "";
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState("bank");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [reqId, setReqId] = useState(uuid);
  const { busy, error, save } = useSave();

  const data = useLoad(async () => {
    const [purchase, payments, batches] = await Promise.all([
      must(db.from("purchases").select("*").eq("id", id).single()) as Promise<Purchase>,
      must(db.from("supplier_payments").select("*").eq("purchase_id", id).order("paid_on", { ascending: true })) as Promise<SupplierPayment[]>,
      must(
        db
          .from("batches")
          .select("*, items(id, name, unit, price)")
          .eq("purchase_id", id)
          .order("sl_no", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true }),
      ) as Promise<Batch[]>,
    ]);
    return { purchase, payments, batches };
  }, id);

  const pay = (e: FormEvent, p: Purchase, balance: number) => {
    e.preventDefault();
    const val = Number(amount || balance);
    void save(() =>
      must(
        db.rpc("record_supplier_payment", {
          p_purchase: p.id,
          p_amount: val,
          p_mode: mode,
          p_note: note.trim(),
          p_request: reqId,
        }),
      ),
    ).then((ok) => {
      if (ok) {
        setAmount("");
        setNote("");
        setReqId(uuid());
        void data.reload();
      }
    });
  };

  const remove = (e: FormEvent, p: Purchase) => {
    e.preventDefault();
    void save(() => must(db.rpc("void_purchase", { p_purchase: p.id, p_reason: reason }))).then((ok) => ok && router.replace("/stock/?tab=purchases"));
  };

  return (
    <Loaded from={data}>
      {({ purchase: p, payments, batches }) => {
        const paidTotal = Number(p.paid_amount ?? 0);
        const balance = Math.max(0, Math.round((Number(p.total) - paidTotal) * 100) / 100);
        const settled = balance === 0 || Boolean(p.paid_on);

        return (
          <>
            <nav className="crumb" aria-label="Breadcrumb">
              <Link href="/stock/?tab=credit">Stock &amp; credit</Link> / <span>{p.supplier}</span>
            </nav>
            <Head title={p.supplier}>
              {p.supplier_id && (
                <Link className="btn line" href={`/suppliers/view/?id=${p.supplier_id}`}>Supplier ledger</Link>
              )}
            </Head>

            <dl className="figures">
              <div><dt>Invoice total</dt><dd>{money(p.total)}</dd></div>
              <div><dt>Paid so far</dt><dd>{money(paidTotal)}</dd></div>
              <div className={balance > 0 && !p.void_reason ? "red-top" : undefined}>
                <dt>Balance owed</dt>
                <dd className={balance > 0 && !p.void_reason ? "red" : undefined}>{money(p.void_reason ? 0 : balance)}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd style={{ fontSize: 18 }}>
                  {p.void_reason ? "Removed" : settled ? "Settled" : paidTotal > 0 ? "Partially paid" : "Unpaid credit"}
                </dd>
              </div>
            </dl>

            <section className="card">
              <dl className="note-grid">
                <div><dt>Purchase date</dt><dd>{date(p.purchase_date)}</dd></div>
                <div><dt>Invoice no</dt><dd>{p.invoice_no || "—"}</dd></div>
                <div><dt>Settled on</dt><dd>{p.paid_on ? date(p.paid_on) : "Not fully settled"}</dd></div>
                {p.invoice_type && <div><dt>Invoice type</dt><dd>{p.invoice_type}</dd></div>}
                {p.bill_form && <div><dt>Form</dt><dd>{p.bill_form}</dd></div>}
                {p.state_code && <div><dt>State code</dt><dd>{p.state_code}</dd></div>}
                {p.taxable_value != null && <div><dt>Taxable value</dt><dd>{money(p.taxable_value)}</dd></div>}
                {p.cgst_amount != null && <div><dt>CGST</dt><dd>{money(p.cgst_amount)}</dd></div>}
                {p.sgst_amount != null && <div><dt>SGST</dt><dd>{money(p.sgst_amount)}</dd></div>}
                {p.gst_amount != null && <div><dt>Total GST</dt><dd>{money(p.gst_amount)}</dd></div>}
                {p.discount_amount != null && <div><dt>Discount</dt><dd>{money(p.discount_amount)}</dd></div>}
                {p.additional_discount != null && <div><dt>Add. discount</dt><dd>{money(p.additional_discount)}</dd></div>}
                {p.printed_bill_amount != null && <div><dt>Printed bill amt</dt><dd>{money(p.printed_bill_amount)}</dd></div>}
                {p.grand_total != null && <div><dt>Printed grand total</dt><dd>{money(p.grand_total)}</dd></div>}
                {p.old_balance != null && <div><dt>Old balance (printed)</dt><dd>{money(p.old_balance)}</dd></div>}
                {p.received_cash != null && <div><dt>Received cash (printed)</dt><dd>{money(p.received_cash)}</dd></div>}
                {p.total_balance != null && <div><dt>Total balance (printed)</dt><dd>{money(p.total_balance)}</dd></div>}
                {p.amount_in_words && <div style={{ gridColumn: "1 / -1" }}><dt>Amount in words</dt><dd>{p.amount_in_words}</dd></div>}
                {p.terms && <div style={{ gridColumn: "1 / -1" }}><dt>Terms &amp; conditions</dt><dd>{p.terms}</dd></div>}
                {p.void_reason && <div><dt>Void reason</dt><dd className="red">{p.void_reason}</dd></div>}
              </dl>
              {p.gst_summary && p.gst_summary.length > 0 && (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>GST Slab</th>
                        <th className="num">CGST</th>
                        <th className="num">SGST</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.gst_summary.map((slab, i) => (
                        <tr key={i}>
                          <td>{slab.rate === 0 ? "Nil (0%)" : `${slab.rate}%`}</td>
                          <td className="num">{slab.cgst != null ? money(slab.cgst) : "—"}</td>
                          <td className="num">{slab.sgst != null ? money(slab.sgst) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <UploadedBillFiles files={p.bill_images ?? []} />

            {batches.length > 0 && (
              <section className="card">
                <h2>Invoice line items ({batches.length})</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Medicine</th>
                        <th>HSN</th>
                        <th className="num">Qty</th>
                        <th className="num">Free</th>
                        <th className="num">Unit rate</th>
                        <th className="num">Gross</th>
                        <th className="num">Disc</th>
                        <th className="num">GST %</th>
                        <th className="num">Net</th>
                        <th className="num">Buy / unit</th>
                        <th className="num">MRP (Sell)</th>
                        <th className="num">Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.map((b, i) => {
                        const received = Number(b.received ?? b.qty) || 0;
                        const effCost = b.unit_cost != null ? Number(b.unit_cost) : received > 0 ? Number(b.cost ?? 0) / received : 0;
                        const sell = b.mrp != null ? Number(b.mrp) : b.items?.price != null ? Number(b.items.price) : null;
                        const margin = sell != null && sell > 0 && effCost > 0 ? ((sell - effCost) / sell) * 100 : null;
                        return (
                          <tr key={b.id}>
                            <td>{b.sl_no ?? i + 1}</td>
                            <td>
                              {b.item_id ? (
                                <Link className="row-link" href={`/stock/view/?id=${b.item_id}`}>{b.items?.name || b.raw_name || "Medicine"}</Link>
                              ) : (
                                <b>{b.items?.name || b.raw_name || "Medicine"}</b>
                              )}
                              {b.raw_name && b.items?.name && b.raw_name.toLowerCase() !== b.items.name.toLowerCase() && (
                                <small style={{ display: "block" }}>{b.raw_name}</small>
                              )}
                              {(b.batch_no || b.expiry) && (
                                <small style={{ display: "block" }}>
                                  {[b.batch_no && `Batch ${b.batch_no}`, b.expiry && `Exp ${date(b.expiry)}`].filter(Boolean).join(" · ")}
                                </small>
                              )}
                            </td>
                            <td><small>{b.hsn_code || "—"}</small></td>
                            <td className="num">{b.paid_qty ?? b.received ?? b.qty}</td>
                            <td className="num">{b.free_qty ?? 0}</td>
                            <td className="num">{b.unit_price != null ? money(Number(b.unit_price)) : "—"}</td>
                            <td className="num">{b.gross_value != null ? money(Number(b.gross_value)) : "—"}</td>
                            <td className="num">{b.discount_amt != null ? money(Number(b.discount_amt)) : "—"}</td>
                            <td className="num">{b.gst_pct != null ? `${b.gst_pct}%` : "—"}</td>
                            <td className="num">{b.net_value != null ? money(Number(b.net_value)) : money(Number(b.cost ?? 0))}</td>
                            <td className="num">{effCost > 0 ? money(effCost) : "—"}</td>
                            <td className="num">
                              {b.mrp != null ? money(Number(b.mrp)) : b.items?.price != null ? money(Number(b.items.price)) : "—"}
                              {b.old_mrp != null && b.old_mrp > 0 && b.old_mrp !== b.mrp && (
                                <small style={{ display: "block" }}>Old {money(Number(b.old_mrp))}</small>
                              )}
                            </td>
                            <td className="num">
                              {margin != null ? (
                                <span style={{ color: margin >= 0 ? "var(--green)" : "var(--red)", fontWeight: 600 }}>
                                  {margin.toFixed(1)}%
                                </span>
                              ) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <Problem>{error}</Problem>

            <div className="two">
              {!settled && !p.void_reason && (
                <section className="card">
                  <h2>Record partial or full payment</h2>
                  <form onSubmit={(e) => pay(e, p, balance)}>
                    <div className="pair">
                      <Field label="Amount (₹)" hint={`Up to ${money(balance)}`}>
                        <input
                          type="number"
                          inputMode="decimal"
                          required
                          min={0.01}
                          max={balance}
                          step="0.01"
                          placeholder={String(balance)}
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                        />
                      </Field>
                      <Field label="Paid by"><Mode bank value={mode} onChange={setMode} /></Field>
                    </div>
                    <Field label="Note / UTR / Reference (optional)">
                      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. NEFT ref, cheque no, partial installment" />
                    </Field>
                    <div className="actions">
                      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Record payment"}</button>
                      <button type="button" className="btn line" onClick={() => setAmount(String(balance))}>Fill full balance</button>
                    </div>
                  </form>
                </section>
              )}

              <section className="card">
                <h2>Payment history</h2>
                {payments.length ? (
                  <ul className="rows">
                    {payments.map((sp) => (
                      <li key={sp.id}>
                        <span>
                          <b>{money(sp.amount)}</b>
                          <small>{[date(sp.paid_on), modeName(sp.mode), sp.note].filter(Boolean).join(" · ")}</small>
                        </span>
                        <span className="badge green">Paid</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty">No payments recorded against this invoice yet.</p>
                )}
              </section>
            </div>

            {can("cancel") && !p.void_reason && (
              <section className="card">
                <h2>Remove purchase (entered by mistake)</h2>
                <form onSubmit={(e) => remove(e, p)}>
                  <Field label="Reason" hint="Only possible if none of its medicines have been sold or used.">
                    <input required value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                  <button className="btn danger" disabled={busy}>Remove purchase</button>
                </form>
              </section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

function UploadedBillFiles({ files }: { files: string[] }) {
  const [links, setLinks] = useState<{ path: string; url: string; isPdf: boolean }[]>([]);
  const [fileError, setFileError] = useState("");

  useEffect(() => {
    if (!files.length) {
      setLinks([]);
      setFileError("");
      return;
    }
    let alive = true;
    setFileError("");
    Promise.all(
      files.map(async (path) => {
        const isPdf = /\.pdf(\?|$)/i.test(path);
        if (/^https?:\/\//i.test(path)) return { path, url: path, isPdf };
        const signed = await db.storage.from("supplier-bills").createSignedUrl(path, 3600);
        if (signed.error || !signed.data?.signedUrl) {
          throw new Error(signed.error?.message || "Could not load uploaded file link.");
        }
        return { path, url: signed.data.signedUrl, isPdf };
      }),
    )
      .then((res) => {
        if (alive) setLinks(res);
      })
      .catch((err: unknown) => {
        if (alive) setFileError(err instanceof Error ? err.message : "Could not load uploaded bill file.");
      });
    return () => { alive = false; };
  }, [files.join("|")]);

  if (!files.length) return null;

  return (
    <section className="card">
      <h2>Uploaded bill file{files.length > 1 ? "s" : ""}</h2>
      {fileError && <Problem>{fileError}</Problem>}
      {links.length > 0 && (
        <div style={{ display: "grid", gap: 12 }}>
          <div className="actions" style={{ flexWrap: "wrap", gap: 8 }}>
            {links.map((f, i) => (
              <a
                key={f.path}
                className="btn line small"
                href={f.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {f.isPdf ? `Open PDF ${links.length > 1 ? i + 1 : ""}`.trim() : `View image ${i + 1}`}
              </a>
            ))}
          </div>
          {links.filter((f) => !f.isPdf).map((f, i) => (
            <div key={f.path} style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--rule)", borderRadius: 10 }}>
              <img src={f.url} alt={`Uploaded invoice page ${i + 1}`} style={{ width: "100%", display: "block" }} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

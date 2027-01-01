"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { type Batch, db, must, type StockLevel } from "@/lib/db";
import { date, money } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function StockItemViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const data = useLoad(async () => {
    const [level, batches] = await Promise.all([
      must(db.from("stock_levels").select("*").eq("id", id).single()) as Promise<StockLevel>,
      must(
        db
          .from("batches")
          .select("id, purchase_id, batch_no, expiry, qty, received, cost, unit_cost, paid_qty, free_qty, mrp, old_mrp, unit_price, discount_amt, gst_pct, hsn_code")
          .eq("item_id", id)
          .gt("qty", 0)
          .order("expiry"),
      ) as Promise<Batch[]>,
    ]);
    return { level, batches };
  }, id);

  const [used, setUsed] = useState("");
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<Batch | null>(null);
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("");
  const { busy, error, save } = useSave();

  const submitUse = (e: FormEvent, level: StockLevel) => {
    e.preventDefault();
    void save(() => must(db.rpc("use_stock", { p_item: level.id, p_qty: Number(used), p_note: note }))).then((ok) => {
      if (ok) {
        setUsed("");
        setNote("");
        void data.reload();
      }
    });
  };

  const submitCount = (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    void save(() => must(db.rpc("count_stock", { p_batch: selected.id, p_qty: Number(count), p_note: reason }))).then((ok) => {
      if (ok) {
        setSelected(null);
        setCount("");
        setReason("");
        void data.reload();
      }
    });
  };

  return (
    <Loaded from={data}>
      {({ level, batches }) => (
        <>
          <nav className="crumb" aria-label="Breadcrumb">
            <Link href="/stock/">Stock</Link> / <span>{level.name}</span>
          </nav>
          <Head title={level.name}>
            <Link className="btn line" href={`/fees/edit/?id=${level.id}`}>Edit item details</Link>
          </Head>
          <p className="soft">
            {level.qty} {level.unit} ready to sell or use
            {level.expired > 0 && <span className="red"> · {level.expired} expired</span>}
          </p>
          <Problem>{error}</Problem>

          <div className="two">
            <section className="card">
              <h2>Used in treatment</h2>
              <form onSubmit={(e) => submitUse(e, level)}>
                <Field label={`Quantity${level.unit ? ` (${level.unit})` : ""}`}>
                  <input type="number" inputMode="decimal" required min={0.01} max={level.qty} step="0.01" value={used} onChange={(e) => setUsed(e.target.value)} />
                </Field>
                <Field label="For (therapy / patient note)">
                  <input placeholder="e.g. Abhyanga, Elakizhi" value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <button className="btn" disabled={busy}>Take from stock</button>
              </form>
            </section>

            <section className="card">
              <h2>Active batches</h2>
              {batches.length ? (
                <ul className="rows">
                  {batches.map((b) => {
                    const received = Number(b.received ?? b.qty) || 0;
                    const effCost = b.unit_cost != null ? Number(b.unit_cost) : received > 0 ? Number(b.cost ?? 0) / received : 0;
                    const sell = b.mrp != null ? Number(b.mrp) : level.price != null ? Number(level.price) : null;
                    const margin = sell != null && sell > 0 && effCost > 0 ? ((sell - effCost) / sell) * 100 : null;
                    return (
                      <li key={b.id}>
                        <span>
                          <b>{b.qty} {level.unit}</b>
                          <small>
                            {[
                              b.batch_no && `Batch ${b.batch_no}`,
                              b.expiry && `Expires ${date(b.expiry)}`,
                              b.free_qty ? `${b.paid_qty ?? received - b.free_qty} paid + ${b.free_qty} free` : "",
                              b.hsn_code && `HSN ${b.hsn_code}`,
                            ].filter(Boolean).join(" · ") || "No batch details"}
                          </small>
                          {(effCost > 0 || sell != null) && (
                            <small style={{ display: "block" }}>
                              {[
                                effCost > 0 && `Buy ${money(effCost)}/unit`,
                                sell != null && `MRP ${money(sell)}`,
                                margin != null && `${margin.toFixed(1)}% margin`,
                                b.gst_pct != null && `GST ${b.gst_pct}%`,
                                b.discount_amt ? `Disc ${money(Number(b.discount_amt))}` : "",
                              ].filter(Boolean).join(" · ")}
                            </small>
                          )}
                        </span>
                        <div className="actions">
                          {b.purchase_id && (
                            <Link className="quiet" href={`/stock/purchase/?id=${b.purchase_id}`}>Invoice</Link>
                          )}
                          <button type="button" className="btn line small" onClick={() => { setSelected(b); setCount(String(b.qty)); }}>
                            Correct count
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="empty">Nothing currently on the shelf.</p>}
            </section>
          </div>

          {selected && (
            <section className="card">
              <h2>Correct {selected.batch_no ? `batch ${selected.batch_no}` : "selected batch"}</h2>
              <form onSubmit={submitCount}>
                <div className="pair">
                  <Field label="Actual quantity on shelf">
                    <input type="number" inputMode="decimal" required min={0} step="0.01" value={count} onChange={(e) => setCount(e.target.value)} />
                  </Field>
                  <Field label="Reason">
                    <input required placeholder="Broken, expired, miscounted" value={reason} onChange={(e) => setReason(e.target.value)} />
                  </Field>
                </div>
                <div className="actions">
                  <button className="btn" disabled={busy}>Save count</button>
                  <button type="button" className="btn line" onClick={() => setSelected(null)}>Cancel</button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </Loaded>
  );
}

"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ItemPicker } from "@/components/ItemPicker";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import { db, type Item, must, type Supplier } from "@/lib/db";
import { money, monthEnd, today, uuid } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

type Line = { key: string; item: Item; batch_no: string; expiry: string; qty: string; cost: string };

export default function AddStock() {
  const router = useRouter();
  const { can } = useMe();
  const params = useSearchParams();
  const opening = params.get("opening") === "1";
  const initialSupplierId = params.get("supplier") ?? "";
  const items = useLoad<Item[]>(() => must(db.from("items").select("*").eq("kind", "medicine").eq("active", true).order("name")));
  const suppliers = useLoad<{ id: string; name: string }[]>(() => (opening ? Promise.resolve([]) : must(db.from("suppliers").select("id, name").eq("active", true).order("name"))), String(opening));
  const [request] = useState(uuid);
  const [lines, setLines] = useState<Line[]>([]);
  const [f, setF] = useState({ supplier_id: initialSupplierId, supplier: "", invoice_no: "", purchase_date: today(), mode: "bank", paid: true });
  const { busy, error, save } = useSave();

  const add = (item: Item) => setLines((all) => [...all, { key: uuid(), item, batch_no: "", expiry: "", qty: "", cost: "" }]);
  const change = (key: string, part: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const total = lines.reduce((n, l) => n + Number(l.cost), 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => {
      await must(
        db.rpc("add_stock", {
          p: {
            ...f,
            opening,
            request_id: request,
            lines: lines.map((l) => ({
              item_id: l.item.id,
              batch_no: l.batch_no.trim(),
              expiry: l.expiry ? monthEnd(l.expiry) : null,
              qty: Number(l.qty),
              cost: Number(l.cost),
            })),
          },
        }),
      );
      router.push(opening ? "/stock/" : f.paid ? "/stock/?tab=purchases" : "/stock/?tab=credit");
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/stock/">Stock</Link> / <span>{opening ? "Opening stock" : "Add purchase"}</span>
      </nav>
      <Head title={opening ? "Opening stock" : "Add medicine purchase"}>
        {!opening && <Link className="btn line" href="/stock/scan/">Scan bill</Link>}
      </Head>
      {opening && <p className="soft">Enter what is already on the shelf. This does not count as money spent or supplier credit.</p>}

      <Loaded from={items}>
        {(list) => (
          <form onSubmit={submit} style={{ gap: 20 }}>
            {!opening && (
              <section className="card">
                <h2>Supplier &amp; payment</h2>
                <div className="quad">
                  <Field label="Supplier directory (optional)">
                    <select
                      value={f.supplier_id}
                      onChange={(e) => {
                        const sid = e.target.value;
                        const s = suppliers.data?.find((x) => x.id === sid);
                        setF({ ...f, supplier_id: sid, supplier: s ? s.name : f.supplier });
                      }}
                    >
                      <option value="">— Type manually —</option>
                      {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Supplier name"><input required={!f.supplier_id} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} placeholder="e.g. Arya Vaidya Sala" /></Field>
                  <Field label="Supplier invoice no"><input value={f.invoice_no} onChange={(e) => setF({ ...f, invoice_no: e.target.value })} /></Field>
                  <Field label="Purchase date"><input type="date" required max={today()} value={f.purchase_date} onChange={(e) => setF({ ...f, purchase_date: e.target.value })} /></Field>
                </div>
                <div className="actions" style={{ gap: 18 }}>
                  <label className="check">
                    <input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />
                    Already paid
                  </label>
                  {!f.paid && <span className="badge gold">Will be tracked under Supplier credit</span>}
                </div>
                {f.paid && (
                  <div style={{ maxWidth: 280 }}>
                    <Field label="Paid by"><Mode bank value={f.mode} onChange={(mode) => setF({ ...f, mode })} /></Field>
                  </div>
                )}
              </section>
            )}

            <section className="card">
              <div className="head">
                <h2>Medicines</h2>
                {can("fees") && <Link className="btn line small" href="/fees/new/?kind=medicine">New medicine</Link>}
              </div>
              <ItemPicker items={list} label="Search a medicine to add" onPick={add} />
              {lines.length > 0 && (
                <ul className="lines buy">
                  {lines.map((l) => (
                    <li key={l.key}>
                      <span className="head">
                        <b>{l.item.name}</b>
                        <button type="button" className="quiet red" aria-label={`Remove ${l.item.name}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                          Remove
                        </button>
                      </span>
                      <Field label={`Quantity${l.item.unit ? ` (${l.item.unit})` : ""}`}>
                        <input type="number" inputMode="decimal" required min={0.01} step="0.01" value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} />
                      </Field>
                      <Field label="Expiry month">
                        <input type="month" placeholder="2027-03" pattern="\d{4}-(0[1-9]|1[0-2])" value={l.expiry} onChange={(e) => change(l.key, { expiry: e.target.value })} />
                      </Field>
                      <Field label="Batch number">
                        <input value={l.batch_no} onChange={(e) => change(l.key, { batch_no: e.target.value })} />
                      </Field>
                      {!opening && (
                        <Field label="Line cost (₹)">
                          <input type="number" inputMode="decimal" required min={0} step="0.01" value={l.cost} onChange={(e) => change(l.key, { cost: e.target.value })} />
                        </Field>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {!opening && lines.length > 0 && (
                <div className="sums">
                  <div className="strong"><span>Total purchase cost</span><span>{money(total)}</span></div>
                </div>
              )}
            </section>

            <Problem>{error}</Problem>
            <div className="form-actions">
              <Link className="btn line" href="/stock/">Cancel</Link>
              <button className="btn" disabled={busy || !lines.length}>
                {busy ? "Saving…" : opening ? "Save opening stock" : f.paid ? "Save purchase" : "Save on credit"}
              </button>
            </div>
          </form>
        )}
      </Loaded>
    </>
  );
}

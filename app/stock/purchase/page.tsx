"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import { db, must, type Purchase, type SupplierPayment } from "@/lib/db";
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
    const [purchase, payments] = await Promise.all([
      must(db.from("purchases").select("*").eq("id", id).single()) as Promise<Purchase>,
      must(db.from("supplier_payments").select("*").eq("purchase_id", id).order("paid_on", { ascending: true })) as Promise<SupplierPayment[]>,
    ]);
    return { purchase, payments };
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
      {({ purchase: p, payments }) => {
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
                {p.void_reason && <div><dt>Void reason</dt><dd className="red">{p.void_reason}</dd></div>}
              </dl>
            </section>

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

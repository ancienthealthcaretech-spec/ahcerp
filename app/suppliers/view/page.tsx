"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PrintToolbar } from "@/components/PrintToolbar";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Purchase, type Supplier, type SupplierPayment } from "@/lib/db";
import { date, downloadCsv, modeName, money } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

type LedgerRow = { date: string; kind: "invoice" | "payment"; ref: string; note: string; debit: number; credit: number; purchaseId?: string };

export default function SupplierViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const data = useLoad(async () => {
    const supplier = (await must(db.from("suppliers").select("*").eq("id", id).single())) as Supplier;
    const purchases = (await must(
      db
        .from("purchases")
        .select("*")
        .or(`supplier_id.eq.${id},supplier.ilike.${supplier.name}`)
        .is("void_reason", null)
        .order("purchase_date", { ascending: true }),
    )) as Purchase[];
    const purchaseIds = purchases.map((p) => p.id);
    const payments = purchaseIds.length
      ? ((await must(db.from("supplier_payments").select("*").in("purchase_id", purchaseIds).order("paid_on", { ascending: true }))) as SupplierPayment[])
      : [];
    return { supplier, purchases, payments };
  }, id);

  return (
    <Loaded from={data}>
      {({ supplier: s, purchases, payments }) => {
        const billed = purchases.reduce((n, p) => n + Number(p.total), 0);
        const paid = payments.reduce((n, p) => n + Number(p.amount), 0);
        const owed = Math.max(0, billed - paid);

        const ledger: LedgerRow[] = [
          ...purchases.map((p) => ({
            date: p.purchase_date,
            kind: "invoice" as const,
            ref: p.invoice_no ? `Inv ${p.invoice_no}` : "Purchase invoice",
            note: "",
            debit: Number(p.total),
            credit: 0,
            purchaseId: p.id,
          })),
          ...payments.map((sp) => ({
            date: sp.paid_on,
            kind: "payment" as const,
            ref: `Payment (${modeName(sp.mode)})`,
            note: sp.note,
            debit: 0,
            credit: Number(sp.amount),
            purchaseId: sp.purchase_id,
          })),
        ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "invoice" ? -1 : 1));

        let running = 0;
        const withBalance = ledger.map((r) => {
          running = Math.round((running + r.debit - r.credit) * 100) / 100;
          return { ...r, balance: running };
        });

        const exportCsv = () => {
          downloadCsv(`ledger-${s.name.toLowerCase().replaceAll(/\s+/g, "-")}.csv`, [
            ["Date", "Entry", "Note", "Debit (Billed)", "Credit (Paid)", "Running Balance"],
            ...withBalance.map((r) => [r.date, r.ref, r.note, r.debit, r.credit, r.balance]),
          ]);
        };

        return (
          <>
            <nav className="crumb" aria-label="Breadcrumb">
              <Link href="/suppliers/">Suppliers</Link> / <span>{s.name}</span>
            </nav>
            <Head title={s.name}>
              <button type="button" className="btn line no-print" onClick={exportCsv}>Export CSV</button>
              <Link className="btn no-print" href={`/stock/add/?supplier=${s.id}`}>Add purchase</Link>
              <Link className="btn line no-print" href={`/suppliers/edit/?id=${s.id}`}>Edit</Link>
            </Head>
            <PrintToolbar title={`Supplier Ledger ${s.name}`} allowLetterhead={false} defaultSize="a4" />

            <section className="card">
              <dl className="note-grid">
                <div><dt>Phone</dt><dd>{s.phone || "—"}</dd></div>
                <div><dt>Email</dt><dd>{s.email || "—"}</dd></div>
                <div><dt>GST No</dt><dd>{s.gst_no || "—"}</dd></div>
                <div><dt>DL No</dt><dd>{s.dl_no || "—"}</dd></div>
                <div><dt>Address</dt><dd>{s.address || "—"}</dd></div>
                {s.upi_id && <div><dt>UPI ID</dt><dd>{s.upi_id}</dd></div>}
                {s.bank_name && <div><dt>Bank</dt><dd>{s.bank_name}</dd></div>}
                {s.bank_account_no && <div><dt>Account no</dt><dd>{s.bank_account_no}</dd></div>}
                {s.bank_ifsc && <div><dt>IFSC</dt><dd>{s.bank_ifsc}</dd></div>}
                {s.bank_branch && <div><dt>Branch</dt><dd>{s.bank_branch}</dd></div>}
                <div><dt>Notes</dt><dd>{s.notes || "—"}</dd></div>
              </dl>
            </section>

            <dl className="figures">
              <div><dt>Total purchased</dt><dd>{money(billed)}</dd></div>
              <div><dt>Total paid</dt><dd>{money(paid)}</dd></div>
              <div className={owed > 0 ? "red-top" : undefined}><dt>Balance owed</dt><dd className={owed > 0 ? "red" : undefined}>{money(owed)}</dd></div>
              <div><dt>Invoices</dt><dd>{purchases.length}</dd></div>
            </dl>

            <section>
              <h2>Ledger statement</h2>
              {withBalance.length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Entry</th>
                        <th>Note</th>
                        <th className="num">Billed (Dr)</th>
                        <th className="num">Paid (Cr)</th>
                        <th className="num">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {withBalance.map((r, i) => (
                        <tr key={`${r.date}-${i}`}>
                          <td>{date(r.date)}</td>
                          <td>
                            {r.purchaseId ? (
                              <Link className="row-link" href={`/stock/purchase/?id=${r.purchaseId}`}>{r.ref}</Link>
                            ) : (
                              r.ref
                            )}
                          </td>
                          <td><small>{r.note || "—"}</small></td>
                          <td className="num">{r.debit > 0 ? money(r.debit) : "—"}</td>
                          <td className="num">{r.credit > 0 ? <span style={{ color: "var(--green)", fontWeight: 600 }}>{money(r.credit)}</span> : "—"}</td>
                          <td className="num"><b>{money(r.balance)}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No purchases or payments recorded for this supplier yet.</p>
              )}
            </section>
          </>
        );
      }}
    </Loaded>
  );
}

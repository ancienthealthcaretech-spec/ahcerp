"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Purchase, type Supplier } from "@/lib/db";
import { money } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function SuppliersPage() {
  const [text, setText] = useState("");
  const data = useLoad(async () => {
    const [suppliers, purchases] = await Promise.all([
      must(db.from("suppliers").select("*").order("name")) as Promise<Supplier[]>,
      must(db.from("purchases").select("id, supplier, supplier_id, total, paid_amount, void_reason").is("void_reason", null)) as Promise<Purchase[]>,
    ]);
    return { suppliers, purchases };
  });

  return (
    <>
      <Head title="Suppliers">
        <Link className="btn" href="/suppliers/new/">Add supplier</Link>
        <Link className="btn line" href="/stock/?tab=credit">Supplier credit</Link>
      </Head>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Search supplier name, phone, GST or DL no" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <Loaded from={data}>
        {({ suppliers, purchases }) => {
          const stats = new Map<string, { billed: number; paid: number }>();
          for (const p of purchases) {
            const key = p.supplier_id || p.supplier.trim().toLowerCase();
            const cur = stats.get(key) ?? { billed: 0, paid: 0 };
            cur.billed += Number(p.total);
            cur.paid += Number(p.paid_amount ?? 0);
            stats.set(key, cur);
          }
          const totalBilled = purchases.reduce((n, p) => n + Number(p.total), 0);
          const totalPaid = purchases.reduce((n, p) => n + Number(p.paid_amount ?? 0), 0);
          const totalOwed = Math.max(0, totalBilled - totalPaid);

          const q = text.trim().toLowerCase();
          const shown = suppliers.filter((s) =>
            !q || `${s.name} ${s.phone} ${s.gst_no} ${s.dl_no}`.toLowerCase().includes(q),
          );

          return (
            <>
              <dl className="figures">
                <div><dt>Active suppliers</dt><dd>{suppliers.filter((s) => s.active).length}</dd></div>
                <div><dt>Total purchased</dt><dd>{money(totalBilled)}</dd></div>
                <div><dt>Total paid</dt><dd>{money(totalPaid)}</dd></div>
                <div className={totalOwed > 0 ? "red-top" : undefined}><dt>Total credit owed</dt><dd className={totalOwed > 0 ? "red" : undefined}>{money(totalOwed)}</dd></div>
              </dl>

              {shown.length ? (
                <div className="table-wrap" role="region" aria-label="Suppliers list" tabIndex={0}>
                  <table className="data-table stack">
                    <thead>
                      <tr>
                        <th>Supplier</th>
                        <th>Phone</th>
                        <th>GST / DL No</th>
                        <th className="num">Purchased</th>
                        <th className="num">Paid</th>
                        <th className="num">Balance owed</th>
                        <th className="num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((s) => {
                        const stById = stats.get(s.id);
                        const stByName = stats.get(s.name.trim().toLowerCase());
                        const billed = (stById?.billed ?? 0) + (stByName?.billed ?? 0);
                        const paid = (stById?.paid ?? 0) + (stByName?.paid ?? 0);
                        const owed = Math.max(0, billed - paid);
                        return (
                          <tr key={s.id} className={s.active ? undefined : "off"}>
                            <td className="cell-main">
                              <Link className="row-link" href={`/suppliers/view/?id=${s.id}`}>{s.name}</Link>
                              {!s.active && <small style={{ display: "block" }}>Inactive</small>}
                            </td>
                            <td data-label="Phone">{s.phone ? <a href={`tel:${s.phone}`}>{s.phone}</a> : "—"}</td>
                            <td data-label="GST / DL"><small>{[s.gst_no && `GST: ${s.gst_no}`, s.dl_no && `DL: ${s.dl_no}`].filter(Boolean).join(" · ") || "—"}</small></td>
                            <td data-label="Purchased" className="num">{money(billed)}</td>
                            <td data-label="Paid" className="num">{money(paid)}</td>
                            <td data-label="Balance owed" className="num">{owed > 0 ? <b className="red">{money(owed)}</b> : <span className="badge green">Settled</span>}</td>
                            <td className="num cell-actions">
                              <div className="actions" style={{ justifyContent: "flex-end" }}>
                                <Link className="quiet" href={`/suppliers/edit/?id=${s.id}`}>Edit</Link>
                                <Link className="btn line small" href={`/suppliers/view/?id=${s.id}`}>Ledger</Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">{text ? "No suppliers match." : "No suppliers added yet. Add your medicine distributors to track GST/DL numbers, partial credit payments, and reorder lists."}</p>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

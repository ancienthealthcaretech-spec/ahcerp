"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Purchase, type StockLevel } from "@/lib/db";
import { date, money, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { warning } from "@/lib/stock";

function daysSince(iso: string) {
  const ms = new Date(`${today()}T00:00:00Z`).getTime() - new Date(`${iso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export default function Stock() {
  const params = useSearchParams();
  const initial = params.get("tab") === "purchases" ? "purchases" : params.get("tab") === "credit" ? "credit" : "shelf";
  const [tab, setTab] = useState<"shelf" | "credit" | "purchases">(initial);

  const summary = useLoad(async () => {
    const [levels, unpaid] = await Promise.all([
      must(db.from("stock_levels").select("id, active, qty, expired, low_stock, next_expiry")) as Promise<StockLevel[]>,
      must(db.from("purchases").select("id, total, paid_amount").is("paid_on", null).is("void_reason", null)) as Promise<{ id: string; total: number; paid_amount: number }[]>,
    ]);
    const activeCount = levels.filter((s) => s.active).length;
    const alertCount = levels.filter((s) => Boolean(warning(s))).length;
    const creditTotal = unpaid.reduce((n, p) => n + Math.max(0, Number(p.total) - Number(p.paid_amount ?? 0)), 0);
    return { activeCount, alertCount, creditTotal, unpaidCount: unpaid.length };
  });

  return (
    <>
      <Head title="Stock &amp; supplier credit">
        <Link className="btn" href="/stock/scan/">Scan bill</Link>
        <Link className="btn line" href="/stock/add/">Add purchase</Link>
        <Link className="btn line" href="/stock/add/?opening=1">Opening stock</Link>
      </Head>

      <Loaded from={summary}>
        {(k) => (
          <dl className="figures">
            <div className={k.creditTotal > 0 ? "red-top" : undefined}>
              <dt>Supplier credit owed</dt>
              <dd className={k.creditTotal > 0 ? "red" : undefined}>{money(k.creditTotal)}</dd>
            </div>
            <div className={k.unpaidCount > 0 ? "gold-top" : undefined}>
              <dt>Unpaid credit invoices</dt>
              <dd>{k.unpaidCount}</dd>
            </div>
            <div className={k.alertCount > 0 ? "red-top" : undefined}>
              <dt>Low stock / expiring</dt>
              <dd className={k.alertCount > 0 ? "red" : undefined}>{k.alertCount}</dd>
            </div>
            <div>
              <dt>Active medicines</dt>
              <dd>{k.activeCount}</dd>
            </div>
          </dl>
        )}
      </Loaded>

      <div className="tabs">
        <button type="button" aria-pressed={tab === "shelf"} onClick={() => setTab("shelf")}>On the shelf</button>
        <button type="button" aria-pressed={tab === "credit"} onClick={() => setTab("credit")}>Supplier credit</button>
        <button type="button" aria-pressed={tab === "purchases"} onClick={() => setTab("purchases")}>All purchases</button>
      </div>

      {tab === "shelf" && <Shelf />}
      {tab === "credit" && <SupplierCredit />}
      {tab === "purchases" && <Purchases />}
    </>
  );
}

function Shelf() {
  const [text, setText] = useState("");
  const levels = useLoad<StockLevel[]>(() => must(db.from("stock_levels").select("*").order("name")));
  const { can } = useMe();
  return (
    <section>
      <div className="toolbar">
        <input className="search" type="search" aria-label="Search medicines" placeholder="Search medicines" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <Loaded from={levels}>
        {(all) => {
          const list = all.filter((s) => (s.active || s.qty + s.expired > 0) && s.name.toLowerCase().includes(text.trim().toLowerCase()));
          if (!list.length) {
            return (
              <p className="empty">
                {text ? "Nothing matches." : <>No medicines yet. {can("fees") ? <Link href="/fees/?kind=medicine">Add them in Fees</Link> : "Ask the doctor to add them in Fees"}, then enter the opening stock.</>}
              </p>
            );
          }
          return (
            <div className="table-wrap" role="region" aria-label="Medicines on shelf" tabIndex={0}>
              <table className="data-table stack">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Status / Alert</th>
                    <th className="num">On shelf</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => {
                    const warn = warning(s);
                    return (
                      <tr key={s.id}>
                        <td className="cell-main"><Link className="row-link" href={`/stock/view/?id=${s.id}`}>{s.name}</Link></td>
                        <td data-label="Status">{warn ? <span className="badge red">{warn}</span> : <span className="badge green">OK</span>}</td>
                        <td data-label="On shelf" className="num"><span><b>{s.qty}</b> <small>{s.unit}</small></span></td>
                        <td className="num cell-actions"><Link className="btn line small" href={`/stock/view/?id=${s.id}`}>Manage</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loaded>
    </section>
  );
}

function SupplierCredit() {
  const unpaid = useLoad<Purchase[]>(() =>
    must(
      db
        .from("purchases")
        .select("*")
        .is("paid_on", null)
        .is("void_reason", null)
        .order("purchase_date", { ascending: true }),
    ),
  );

  return (
    <Loaded from={unpaid}>
      {(list) => {
        if (!list.length) {
          return (
            <section className="card">
              <h2>No pending supplier credit</h2>
              <p className="soft">All medicine purchase invoices are settled. When adding a purchase, untick &ldquo;Already paid&rdquo; to track supplier credit here.</p>
            </section>
          );
        }

        const bySupplier = new Map<string, { supplier: string; count: number; total: number; oldest: string }>();
        for (const p of list) {
          const balance = Math.max(0, Number(p.total) - Number(p.paid_amount ?? 0));
          const key = p.supplier.trim().toLowerCase();
          const cur = bySupplier.get(key);
          if (cur) {
            cur.count += 1;
            cur.total += balance;
            if (p.purchase_date < cur.oldest) cur.oldest = p.purchase_date;
          } else {
            bySupplier.set(key, { supplier: p.supplier.trim(), count: 1, total: balance, oldest: p.purchase_date });
          }
        }
        const suppliers = [...bySupplier.values()].sort((a, b) => b.total - a.total);

        return (
          <div style={{ display: "grid", gap: 20 }}>
            <section>
              <h2>Owed by supplier</h2>
              <div className="table-wrap" role="region" aria-label="Owed by supplier" tabIndex={0}>
                <table className="data-table stack">
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Unpaid invoices</th>
                      <th>Oldest invoice</th>
                      <th>Days pending</th>
                      <th className="num">Balance owed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suppliers.map((s) => {
                      const days = daysSince(s.oldest);
                      return (
                        <tr key={s.supplier}>
                          <td className="cell-main"><b>{s.supplier}</b></td>
                          <td data-label="Unpaid invoices">{s.count}</td>
                          <td data-label="Oldest invoice">{date(s.oldest)}</td>
                          <td data-label="Days pending">
                            <span className={days > 30 ? "badge red" : days > 14 ? "badge gold" : "badge muted"}>
                              {days === 0 ? "Today" : `${days}d`}
                            </span>
                          </td>
                          <td data-label="Balance owed" className="num"><b className="red">{money(s.total)}</b></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h2>Unpaid invoices</h2>
              <div className="table-wrap" role="region" aria-label="Unpaid invoices" tabIndex={0}>
                <table className="data-table stack">
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Invoice no</th>
                      <th>Purchase date</th>
                      <th>Age</th>
                      <th className="num">Amount</th>
                      <th className="num">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => {
                      const days = daysSince(p.purchase_date);
                      const balance = Math.max(0, Number(p.total) - Number(p.paid_amount ?? 0));
                      return (
                        <tr key={p.id}>
                          <td className="cell-main"><Link className="row-link" href={`/stock/purchase/?id=${p.id}`}>{p.supplier}</Link></td>
                          <td data-label="Invoice no">{p.invoice_no || "—"}</td>
                          <td data-label="Date">{date(p.purchase_date)}</td>
                          <td data-label="Age">{days === 0 ? "Today" : `${days} days`}</td>
                          <td data-label="Amount" className="num"><span><b>{money(balance)}</b>{(p.paid_amount ?? 0) > 0 && <small style={{ display: "block" }}>of {money(p.total)}</small>}</span></td>
                          <td className="num cell-actions"><Link className="btn small" href={`/stock/purchase/?id=${p.id}`}>Settle / Pay</Link></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );
      }}
    </Loaded>
  );
}

function Purchases() {
  const [limit, setLimit] = useState(50);
  const purchases = useLoad<Purchase[]>(
    () => must(db.from("purchases").select("*").order("purchase_date", { ascending: false }).order("created_at", { ascending: false }).limit(limit)),
    String(limit),
  );
  return (
    <Loaded from={purchases}>
      {(list) =>
        list.length ? (
          <>
            <div className="table-wrap" role="region" aria-label="All purchases" tabIndex={0}>
              <table className="data-table stack">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Date</th>
                    <th>Invoice</th>
                    <th>Status</th>
                    <th className="num">Total</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id} className={p.void_reason ? "off" : undefined}>
                      <td className="cell-main"><Link className="row-link" href={`/stock/purchase/?id=${p.id}`}>{p.supplier}</Link></td>
                      <td data-label="Date">{date(p.purchase_date)}</td>
                      <td data-label="Invoice">{p.invoice_no || "—"}</td>
                      <td data-label="Status">
                        {p.void_reason ? (
                          <span className="badge muted">Removed</span>
                        ) : p.paid_on ? (
                          <span className="badge green">Paid {date(p.paid_on)}</span>
                        ) : (
                          <span className="badge red">Credit owed</span>
                        )}
                      </td>
                      <td data-label="Total" className="num"><b>{money(p.total)}</b></td>
                      <td className="num cell-actions"><Link className="btn line small" href={`/stock/purchase/?id=${p.id}`}>{p.paid_on || p.void_reason ? "Open" : "Pay"}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.length === limit && <button className="btn line" onClick={() => setLimit(limit + 50)}>Show older purchases</button>}
          </>
        ) : <p className="empty">No purchases yet.</p>
      }
    </Loaded>
  );
}

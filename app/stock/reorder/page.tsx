"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, type Item, must, type StockLevel, type Supplier } from "@/lib/db";
import { downloadCsv } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

type ReorderItem = { item: Item; stock: StockLevel; orderQty: number };

function whatsappUrl(phone: string, text: string) {
  const digits = phone.replace(/[^\d]/g, "");
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export default function ReorderListPage() {
  const [copied, setCopied] = useState("");
  const data = useLoad(async () => {
    const [items, levels, suppliers] = await Promise.all([
      must(db.from("items").select("*").eq("kind", "medicine").eq("active", true).order("name")) as Promise<Item[]>,
      must(db.from("stock_levels").select("*")) as Promise<StockLevel[]>,
      must(db.from("suppliers").select("*").order("name")) as Promise<Supplier[]>,
    ]);
    return { items, levels, suppliers };
  });

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/stock/">Stock</Link> / <span>Reorder list</span>
      </nav>
      <Head title="Medicine reorder list">
        <Link className="btn line" href="/suppliers/">Suppliers</Link>
        <Link className="btn line" href="/stock/add/">Add purchase</Link>
      </Head>

      <Loaded from={data}>
        {({ items, levels, suppliers }) => {
          const levelMap = new Map(levels.map((l) => [l.id, l]));
          const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

          const needed: ReorderItem[] = [];
          for (const item of items) {
            const stock = levelMap.get(item.id);
            if (!stock) continue;
            if (stock.qty <= stock.low_stock) {
              const suggested = item.reorder_qty && item.reorder_qty > 0
                ? item.reorder_qty
                : Math.max(1, Math.ceil(stock.low_stock * 2 - stock.qty));
              needed.push({ item, stock, orderQty: suggested });
            }
          }

          if (!needed.length) {
            return (
              <section className="card">
                <h2>All medicines are well stocked</h2>
                <p className="soft">No active medicine is at or below its low-stock alert threshold.</p>
              </section>
            );
          }

          const groups = new Map<string, { supplier?: Supplier; label: string; rows: ReorderItem[] }>();
          for (const entry of needed) {
            const sid = entry.item.preferred_supplier_id ?? "unassigned";
            const sup = sid !== "unassigned" ? supplierMap.get(sid) : undefined;
            const label = sup ? sup.name : "Unassigned supplier";
            const cur = groups.get(sid) ?? { supplier: sup, label, rows: [] };
            cur.rows.push(entry);
            groups.set(sid, cur);
          }

          const exportAll = () => {
            downloadCsv("medicine-reorder-list.csv", [
              ["Supplier", "Medicine", "Current Stock", "Low Alert", "Order Qty", "Unit"],
              ...[...groups.values()].flatMap((g) =>
                g.rows.map((r) => [g.label, r.item.name, r.stock.qty, r.stock.low_stock, r.orderQty, r.item.unit]),
              ),
            ]);
          };

          const buildText = (label: string, rows: ReorderItem[]) => {
            const lines = rows.map((r) => `• ${r.item.name} — ${r.orderQty} ${r.item.unit || "units"} (left: ${r.stock.qty})`);
            return `Namaste ${label},\n\nMedicine order request from Ancient Health Care:\n${lines.join("\n")}\n\nPlease confirm availability and pricing.`;
          };

          return (
            <>
              <div className="head">
                <p className="soft">{needed.length} medicine{needed.length === 1 ? "" : "s"} need reordering across {groups.size} supplier group{groups.size === 1 ? "" : "s"}.</p>
                <button type="button" className="btn line" onClick={exportAll}>Export all (CSV)</button>
              </div>

              {[...groups.values()].map((g) => {
                const msg = buildText(g.label, g.rows);
                return (
                  <section key={g.label} className="card">
                    <div className="head">
                      <div>
                        <h2>{g.label}</h2>
                        {g.supplier?.phone && <small className="soft">{g.supplier.phone}</small>}
                      </div>
                      <div className="actions">
                        <button
                          type="button"
                          className="btn line small"
                          onClick={() => {
                            void navigator.clipboard.writeText(msg);
                            setCopied(g.label);
                            setTimeout(() => setCopied(""), 2000);
                          }}
                        >
                          {copied === g.label ? "Copied!" : "Copy list"}
                        </button>
                        <button
                          type="button"
                          className="btn line small"
                          onClick={() =>
                            downloadCsv(`order-${g.label.toLowerCase().replaceAll(/\s+/g, "-")}.csv`, [
                              ["Medicine", "Current Stock", "Order Qty", "Unit"],
                              ...g.rows.map((r) => [r.item.name, r.stock.qty, r.orderQty, r.item.unit]),
                            ])
                          }
                        >
                          CSV
                        </button>
                        <a
                          className="btn small"
                          href={whatsappUrl(g.supplier?.phone ?? "", msg)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          WhatsApp order
                        </a>
                      </div>
                    </div>

                    <div className="table-wrap" style={{ boxShadow: "none" }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Medicine</th>
                            <th className="num">On shelf</th>
                            <th className="num">Alert at</th>
                            <th className="num">Order qty</th>
                            <th className="num">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.rows.map((r) => (
                            <tr key={r.item.id}>
                              <td><Link className="row-link" href={`/stock/view/?id=${r.item.id}`}>{r.item.name}</Link></td>
                              <td className="num"><b className="red">{r.stock.qty}</b> <small>{r.item.unit}</small></td>
                              <td className="num">{r.stock.low_stock}</td>
                              <td className="num"><b>{r.orderQty}</b> <small>{r.item.unit}</small></td>
                              <td className="num"><Link className="quiet" href={`/fees/edit/?id=${r.item.id}`}>Supplier / qty</Link></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                );
              })}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

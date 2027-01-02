"use client";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { db, type Item, must, type Supplier } from "@/lib/db";
import { useLoad, useSave } from "@/lib/hooks";
import { Field, Problem } from "./ui";

export function ItemEditor({
  item,
  kind,
  categories,
  cancelHref,
  onSaved,
}: {
  item?: Item;
  kind: Item["kind"];
  categories: string[];
  cancelHref: string;
  onSaved: () => void;
}) {
  const suppliers = useLoad<{ id: string; name: string }[]>(
    () => (kind === "medicine" ? must(db.from("suppliers").select("id, name").eq("active", true).order("name")) : Promise.resolve([])),
    kind,
  );
  const [f, setF] = useState({
    category: item?.category ?? "",
    name: item?.name ?? "",
    unit: item?.unit ?? "",
    minutes: item?.minutes ? String(item.minutes) : "",
    price: item?.price === null || item?.price === undefined ? "" : String(item.price),
    low_stock: item ? String(item.low_stock) : "0",
    reorder_qty: item?.reorder_qty ? String(item.reorder_qty) : "0",
    preferred_supplier_id: item?.preferred_supplier_id ?? "",
    active: item?.active ?? true,
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const common = {
      category: f.category.trim(),
      name: f.name.trim(),
      unit: f.unit.trim(),
      minutes: f.minutes ? Number(f.minutes) : null,
      price: f.price === "" ? null : Number(f.price),
      low_stock: Number(f.low_stock || 0),
      reorder_qty: Number(f.reorder_qty || 0),
      preferred_supplier_id: kind === "medicine" ? f.preferred_supplier_id || null : null,
    };
    const table = db.from("items");
    const ok = await save(() =>
      must(item ? table.update({ ...common, active: f.active }).eq("id", item.id) : table.insert({ ...common, kind })),
    );
    if (ok) onSaved();
  };

  return (
    <form onSubmit={submit} style={{ gap: 20 }}>
      <section className="card">
        <div className="pair">
          <Field label="Name">
            <input required autoFocus={!item} value={f.name} onChange={set("name")} />
          </Field>
          <Field label="Category / Group">
            <input list="item-cats" value={f.category} onChange={set("category")} placeholder={kind === "service" ? "e.g. Kizhi therapies" : "e.g. Thailam, Kashayam"} />
            <datalist id="item-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label={kind === "service" ? "Fee (₹)" : "Selling price (₹)"}>
            <input type="number" inputMode="decimal" min={0} step="0.01" value={f.price} onChange={set("price")} />
          </Field>
          {kind === "service" ? (
            <Field label="Duration (minutes)">
              <input type="number" inputMode="numeric" min={1} value={f.minutes} onChange={set("minutes")} />
            </Field>
          ) : (
            <Field label="Unit">
              <input value={f.unit} onChange={set("unit")} placeholder="bottle, strip, pack" />
            </Field>
          )}
          {kind === "medicine" && (
            <>
              <Field label="Low stock alert at">
                <input type="number" inputMode="decimal" min={0} step="0.01" value={f.low_stock} onChange={set("low_stock")} />
              </Field>
              <Field label="Default reorder qty">
                <input type="number" inputMode="decimal" min={0} step="0.01" value={f.reorder_qty} onChange={set("reorder_qty")} />
              </Field>
              <Field label="Preferred supplier">
                <select value={f.preferred_supplier_id} onChange={set("preferred_supplier_id")}>
                  <option value="">— Unassigned —</option>
                  {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
            </>
          )}
        </div>
        {item && (
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            Currently active in clinic
          </label>
        )}
      </section>
      <Problem>{error}</Problem>
      <div className="form-actions">
        <Link className="btn line" href={cancelHref}>Cancel</Link>
        <button className="btn" disabled={busy}>{busy ? "Saving…" : item ? "Save changes" : `Add ${kind}`}</button>
      </div>
    </form>
  );
}

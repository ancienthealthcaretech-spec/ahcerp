"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Field, Head, Problem } from "@/components/ui";
import { db, must, type Recurring } from "@/lib/db";
import { useSave } from "@/lib/hooks";

const groups = ["Rent", "Salary", "Electricity", "Water", "Internet and phone", "Cleaning", "Repairs", "Marketing", "Travel", "Other"];

export default function RecurringExpensePage() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [item, setItem] = useState<Recurring | null>(null);
  const [f, setF] = useState({ category: "", note: "", amount: "" });
  const { busy, error, save } = useSave();

  useEffect(() => {
    if (!id) return;
    void db.from("recurring_expenses").select("*").eq("id", id).single().then(({ data }) => {
      if (data) {
        const r = data as Recurring;
        setItem(r);
        setF({ category: r.category, note: r.note, amount: String(r.amount) });
      }
    });
  }, [id]);

  const store = async (active: boolean) => {
    const row = { ...f, amount: Number(f.amount) };
    const table = db.from("recurring_expenses");
    const ok = await save(() => must(item ? table.update({ ...row, active }).eq("id", item.id) : table.insert(row)));
    if (ok) router.replace("/expenses/");
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/expenses/">Expenses</Link> / <span>{item ? item.category : "New monthly expense"}</span>
      </nav>
      <Head title={item ? `Edit ${item.category}` : "New monthly expense"} />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void store(true); }} style={{ gap: 20 }}>
        <section className="card">
          <Field label="What for">
            <input required list="expense-groups" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
            <datalist id="expense-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
          </Field>
          <div className="pair">
            <Field label="Usual amount (₹)">
              <input type="number" inputMode="decimal" required min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            </Field>
            <Field label="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          </div>
        </section>
        <Problem>{error}</Problem>
        <div className="form-actions">
          <div className="actions">
            <Link className="btn line" href="/expenses/">Cancel</Link>
            {item && <button type="button" className="btn danger" disabled={busy} onClick={() => void store(false)}>Stop repeating</button>}
          </div>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </>
  );
}

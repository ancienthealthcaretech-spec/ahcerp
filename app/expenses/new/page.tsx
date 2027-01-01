"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Field, Head, Mode, Problem } from "@/components/ui";
import { db, must, type Recurring } from "@/lib/db";
import { month, monthStart, today, uuid } from "@/lib/format";
import { useSave } from "@/lib/hooks";
import { enqueueOffline, isNetworkError } from "@/lib/offline";

const groups = ["Rent", "Salary", "Electricity", "Water", "Internet and phone", "Cleaning", "Repairs", "Marketing", "Travel", "Other"];

export default function NewExpensePage() {
  const router = useRouter();
  const params = useSearchParams();
  const at = params.get("month") || monthStart(today());
  const recurringId = params.get("recurring");

  const [recurring, setRecurring] = useState<Recurring | null>(null);
  const [f, setF] = useState({
    category: "",
    note: "",
    amount: "",
    mode: "cash",
    spent_on: monthStart(today()) === at ? today() : at,
  });
  const { busy, error, save } = useSave();

  useEffect(() => {
    if (!recurringId) return;
    void db.from("recurring_expenses").select("*").eq("id", recurringId).single().then(({ data }) => {
      if (data) {
        const r = data as Recurring;
        setRecurring(r);
        setF((prev) => ({ ...prev, category: r.category, note: r.note, amount: String(r.amount) }));
      }
    });
  }, [recurringId]);

  const [queuedMsg, setQueuedMsg] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setQueuedMsg("");
    const row = {
      ...f,
      amount: Number(f.amount),
      ...(recurring ? { recurring_id: recurring.id, recurring_month: at } : {}),
    };
    const queueIt = async () => {
      await enqueueOffline({
        id: uuid(),
        kind: "insert",
        table: "expenses",
        values: row,
        label: `Expense: ${row.category || "Expense"} (₹${row.amount})`,
      });
      setQueuedMsg(`Saved offline: ${row.category} (₹${row.amount}). It will sync automatically once online.`);
    };
    if (!navigator.onLine) {
      await queueIt();
      return;
    }
    const ok = await save(async () => {
      try {
        await must(db.from("expenses").insert(row));
      } catch (err) {
        if (isNetworkError(err)) {
          await queueIt();
          return;
        }
        throw err;
      }
    });
    if (ok && navigator.onLine) router.replace(`/expenses/?month=${at}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href={`/expenses/?month=${at}`}>Expenses</Link> / <span>{recurring ? `Confirm ${recurring.category}` : "Add expense"}</span>
      </nav>
      <Head title={recurring ? `${recurring.category} for ${month(at)}` : "Add expense"} />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          {!recurring && (
            <Field label="What for">
              <input required autoFocus list="expense-groups" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
              <datalist id="expense-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
            </Field>
          )}
          <div className="pair">
            <Field label="Amount (₹)">
              <input type="number" inputMode="decimal" required min={0.01} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            </Field>
            <Field label="Paid by"><Mode bank value={f.mode} onChange={(mode) => setF({ ...f, mode })} /></Field>
            <Field label="Date paid">
              <input type="date" required max={today()} value={f.spent_on} onChange={(e) => setF({ ...f, spent_on: e.target.value })} />
            </Field>
            <Field label="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          </div>
        </section>
        <Problem>{error}</Problem>
        {queuedMsg && <p className="card" role="status">{queuedMsg}</p>}
        <div className="form-actions">
          <Link className="btn line" href={`/expenses/?month=${at}`}>Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save expense"}</button>
        </div>
      </form>
    </>
  );
}

"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { MonthPicker } from "@/components/MonthPicker";
import { Head, Loaded, Problem } from "@/components/ui";
import { db, type Expense, must, type Recurring } from "@/lib/db";
import { date, modeName, money, month, monthStart, today } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function Expenses() {
  const params = useSearchParams();
  const [at, setAt] = useState(() => params.get("month") || monthStart(today()));
  const { busy, error, save } = useSave();

  const page = useLoad(async () => {
    const [expenses, recurring, confirmed] = await Promise.all([
      must(db.from("expenses").select("*").eq("removed", false).gte("spent_on", at).lt("spent_on", monthStart(at, 1)).order("spent_on", { ascending: false })) as Promise<Expense[]>,
      must(db.from("recurring_expenses").select("*").eq("active", true).order("category")) as Promise<Recurring[]>,
      must(db.from("expenses").select("recurring_id").eq("removed", false).eq("recurring_month", at)),
    ]);
    const done = new Set(confirmed.map((c) => c.recurring_id));
    return { expenses, recurring, waiting: recurring.filter((r) => !done.has(r.id)) };
  }, at);

  const remove = (x: Expense) => {
    if (confirm(`Remove ${x.category}, ${money(x.amount)}?`)) {
      void save(() => must(db.from("expenses").update({ removed: true }).eq("id", x.id))).then(() => void page.reload());
    }
  };

  return (
    <>
      <Head title="Expenses">
        <Link className="btn" href={`/expenses/new/?month=${at}`}>Add expense</Link>
      </Head>
      <MonthPicker value={at} onChange={setAt} />
      <Problem>{error}</Problem>
      <Loaded from={page}>
        {({ expenses, recurring, waiting }) => (
          <div className="two">
            <section className="card">
              <div className="head">
                <h2>Spent in {month(at)}</h2>
                <b>{money(expenses.reduce((n, x) => n + x.amount, 0))}</b>
              </div>
              {expenses.length ? (
                <ul className="rows">
                  {expenses.map((x) => (
                    <li key={x.id}>
                      <span>
                        <b>{x.category}</b>
                        <small>{[date(x.spent_on), x.note, modeName(x.mode)].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className="sum"><b>{money(x.amount)}</b></span>
                      <button type="button" className="quiet red" disabled={busy} aria-label={`Remove ${x.category}`} onClick={() => remove(x)}>Remove</button>
                    </li>
                  ))}
                </ul>
              ) : <p className="empty">Nothing recorded for this month.</p>}
              <p className="soft">Medicine purchases are entered in Stock and added in the month report.</p>
            </section>

            <section className="card">
              <div className="head">
                <h2>Every month</h2>
                <Link className="quiet" href="/expenses/recurring/">Add recurring</Link>
              </div>
              {recurring.length ? (
                <ul className="rows">
                  {recurring.map((r) => (
                    <li key={r.id}>
                      <Link className="fill" href={`/expenses/recurring/?id=${r.id}`}>
                        <span><b>{r.category}</b><small>{[r.note, money(r.amount)].filter(Boolean).join(" · ")}</small></span>
                      </Link>
                      {waiting.includes(r) ? (
                        <Link className="btn line small" href={`/expenses/new/?month=${at}&recurring=${r.id}`}>Confirm</Link>
                      ) : (
                        <span className="badge green">Recorded</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="empty">Add rent, salaries and other costs that repeat. Each month you only confirm them.</p>}
            </section>
          </div>
        )}
      </Loaded>
    </>
  );
}

"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Programme } from "@/lib/db";
import { date, money, planStatusName } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function ProgrammesPage() {
  const [tab, setTab] = useState<"active" | "all">("active");
  const list = useLoad<Programme[]>(() =>
    must(
      db
        .from("programmes")
        .select("*, patients(id, name, phone, op_number), programme_milestones(id, done), programme_payments(id, amount, status)")
        .order("start_date", { ascending: false }),
    ),
  );

  return (
    <>
      <Head title="Programmes &amp; packages">
        <Link className="btn" href="/programmes/new/">Enroll patient</Link>
      </Head>
      <div className="tabs">
        <button type="button" aria-pressed={tab === "active"} onClick={() => setTab("active")}>Active</button>
        <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>All programmes</button>
      </div>
      <Loaded from={list}>
        {(rows) => {
          const active = rows.filter((r) => r.status === "active");
          const totalDue = rows
            .filter((r) => r.status !== "cancelled")
            .reduce((n, r) => {
              const paid = (r.programme_payments ?? []).filter((p) => p.status === "paid").reduce((a, b) => a + Number(b.amount), 0);
              return n + Math.max(0, Number(r.total_fee) - paid);
            }, 0);
          const shown = tab === "active" ? active : rows;

          return (
            <>
              <dl className="figures">
                <div><dt>Active programmes</dt><dd>{active.length}</dd></div>
                <div><dt>Total enrolled</dt><dd>{rows.length}</dd></div>
                <div className={totalDue > 0 ? "gold-top" : undefined}><dt>Installments pending</dt><dd>{money(totalDue)}</dd></div>
                <div><dt>Completed</dt><dd>{rows.filter((r) => r.status === "completed").length}</dd></div>
              </dl>
              {shown.length ? (
                <div style={{ display: "grid", gap: 14 }}>
                  {shown.map((p) => {
                    const paid = (p.programme_payments ?? []).filter((x) => x.status === "paid").reduce((a, b) => a + Number(b.amount), 0);
                    const bal = Math.max(0, Number(p.total_fee) - paid);
                    const ms = p.programme_milestones ?? [];
                    const msDone = ms.filter((m) => m.done).length;
                    const pct = p.total_sessions ? Math.min(100, Math.round((p.sessions_used / p.total_sessions) * 100)) : 0;
                    return (
                      <article key={p.id} className="card">
                        <div className="head">
                          <div>
                            <Link href={`/programmes/view/?id=${p.id}`} style={{ textDecoration: "none" }}>
                              <h3>{p.name} · {p.patients?.name}</h3>
                            </Link>
                            <small className="soft">
                              {[
                                p.patients?.op_number,
                                `Started ${date(p.start_date)}`,
                                p.end_date && `Ends ${date(p.end_date)}`,
                                ms.length > 0 && `Milestones ${msDone}/${ms.length}`,
                                p.total_sessions > 0 && `Sessions ${p.sessions_used}/${p.total_sessions}`,
                              ].filter(Boolean).join(" · ")}
                            </small>
                          </div>
                          <div className="actions">
                            {bal > 0 && <span className="badge red">Due {money(bal)}</span>}
                            <span className={p.status === "active" ? "badge gold" : p.status === "completed" ? "badge green" : "badge muted"}>
                              {planStatusName(p.status)}
                            </span>
                            <Link className="btn line small" href={`/programmes/view/?id=${p.id}`}>Open</Link>
                          </div>
                        </div>
                        {p.total_sessions > 0 && <div className="progress"><span style={{ width: `${pct}%` }} /></div>}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="empty">No programmes yet. Enroll patients into AHC Roopantara, Sutika Care, or custom packages.</p>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

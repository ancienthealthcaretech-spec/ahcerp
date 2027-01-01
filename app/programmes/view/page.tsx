"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import { db, must, type PlanStatus, type Programme, type ProgrammeMilestone, type ProgrammePayment } from "@/lib/db";
import { date, modeName, money, planStatuses, planStatusName, today } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function ProgrammeViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const [msTitle, setMsTitle] = useState("");
  const [msDue, setMsDue] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState("upi");
  const [payDue, setPayDue] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payStatus, setPayStatus] = useState<"paid" | "due">("paid");
  const { busy, error, save } = useSave();

  const data = useLoad<Programme>(
    () =>
      must(
        db
          .from("programmes")
          .select("*, patients(id, name, phone, op_number), programme_milestones(*), programme_payments(*)")
          .eq("id", id)
          .single(),
      ),
    id,
  );

  const adjustSessions = (p: Programme, delta: number) => {
    const next = Math.max(0, p.sessions_used + delta);
    void save(() => must(db.from("programmes").update({ sessions_used: next }).eq("id", p.id))).then(() => void data.reload());
  };

  const setStatus = (p: Programme, status: PlanStatus) => {
    void save(() => must(db.from("programmes").update({ status }).eq("id", p.id))).then(() => void data.reload());
  };

  const addMilestone = (e: FormEvent, p: Programme) => {
    e.preventDefault();
    if (!msTitle.trim()) return;
    void save(() => must(db.from("programme_milestones").insert({ programme_id: p.id, title: msTitle.trim(), due_date: msDue || null }))).then((ok) => {
      if (ok) { setMsTitle(""); setMsDue(""); void data.reload(); }
    });
  };

  const toggleMilestone = (m: ProgrammeMilestone) => {
    void save(() => must(db.from("programme_milestones").update({ done: !m.done, done_on: !m.done ? today() : null }).eq("id", m.id))).then(() => void data.reload());
  };

  const addPayment = (e: FormEvent, p: Programme) => {
    e.preventDefault();
    if (!payAmount) return;
    void save(() =>
      must(
        db.from("programme_payments").insert({
          programme_id: p.id,
          amount: Number(payAmount),
          mode: payMode,
          status: payStatus,
          paid_on: payStatus === "paid" ? today() : null,
          due_date: payDue || null,
          note: payNote.trim(),
        }),
      ),
    ).then((ok) => {
      if (ok) { setPayAmount(""); setPayDue(""); setPayNote(""); void data.reload(); }
    });
  };

  const markPaid = (pp: ProgrammePayment) => {
    void save(() => must(db.from("programme_payments").update({ status: "paid", paid_on: today() }).eq("id", pp.id))).then(() => void data.reload());
  };

  return (
    <Loaded from={data}>
      {(p) => {
        const milestones = [...(p.programme_milestones ?? [])].sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
        const payments = [...(p.programme_payments ?? [])].sort((a, b) => (a.due_date ?? a.paid_on ?? "9999").localeCompare(b.due_date ?? b.paid_on ?? "9999"));
        const paid = payments.filter((x) => x.status === "paid").reduce((n, x) => n + Number(x.amount), 0);
        const bal = Math.max(0, Number(p.total_fee) - paid);
        const pct = p.total_sessions ? Math.min(100, Math.round((p.sessions_used / p.total_sessions) * 100)) : 0;

        return (
          <>
            <nav className="crumb" aria-label="Breadcrumb">
              <Link href="/programmes/">Programmes</Link> / <span>{p.name}</span>
            </nav>
            <Head title={`${p.name} · ${p.patients?.name ?? "Patient"}`}>
              <select
                aria-label="Programme status"
                value={p.status}
                onChange={(e) => setStatus(p, e.target.value as PlanStatus)}
                style={{ minHeight: 40, padding: "4px 12px", borderRadius: 99, border: "1.5px solid var(--green)", background: "#fff", font: "inherit", fontWeight: 600 }}
              >
                {Object.entries(planStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Link className="btn line" href={`/patients/view/?id=${p.patient_id}`}>Case sheet</Link>
            </Head>

            <dl className="figures">
              <div><dt>Package fee</dt><dd>{money(p.total_fee)}</dd></div>
              <div><dt>Paid</dt><dd>{money(paid)}</dd></div>
              <div className={bal > 0 ? "red-top" : undefined}><dt>Balance due</dt><dd className={bal > 0 ? "red" : undefined}>{money(bal)}</dd></div>
              <div className="gold-top"><dt>Sessions used</dt><dd>{p.sessions_used}{p.total_sessions > 0 ? ` / ${p.total_sessions}` : ""}</dd></div>
            </dl>

            <section className="card">
              <div className="head">
                <div>
                  <span className={p.status === "active" ? "badge gold" : p.status === "completed" ? "badge green" : "badge muted"}>{planStatusName(p.status)}</span>{" "}
                  <small className="soft">
                    Started {date(p.start_date)}{p.end_date ? ` · Ends ${date(p.end_date)}` : ""}
                  </small>
                </div>
                <div className="actions">
                  <button type="button" className="btn line small" disabled={busy || p.sessions_used === 0} onClick={() => adjustSessions(p, -1)}>−1 session</button>
                  <button type="button" className="btn small" disabled={busy} onClick={() => adjustSessions(p, 1)}>+1 session used</button>
                </div>
              </div>
              {p.total_sessions > 0 && <div className="progress"><span style={{ width: `${pct}%` }} /></div>}
              {p.notes && <p className="soft">{p.notes}</p>}
            </section>

            <Problem>{error}</Problem>

            <div className="two">
              <section className="card">
                <h2>Milestone checklist</h2>
                {milestones.length ? (
                  <ul className="rows">
                    {milestones.map((m) => (
                      <li key={m.id}>
                        <label className="check" style={{ flex: 1, fontWeight: 500, textDecoration: m.done ? "line-through" : undefined, opacity: m.done ? 0.65 : 1 }}>
                          <input type="checkbox" checked={m.done} onChange={() => toggleMilestone(m)} />
                          <span>
                            {m.title}
                            {(m.due_date || m.done_on) && (
                              <small style={{ display: "block" }}>
                                {m.done && m.done_on ? `Completed ${date(m.done_on)}` : m.due_date ? `Target ${date(m.due_date)}` : ""}
                              </small>
                            )}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : <p className="empty">No milestones added yet.</p>}
                <form onSubmit={(e) => addMilestone(e, p)} style={{ marginTop: 8 }}>
                  <div className="pair">
                    <Field label="New milestone"><input value={msTitle} onChange={(e) => setMsTitle(e.target.value)} placeholder="e.g. Day 30 review" /></Field>
                    <Field label="Target date (optional)"><input type="date" value={msDue} onChange={(e) => setMsDue(e.target.value)} /></Field>
                  </div>
                  <button className="btn line small" disabled={busy || !msTitle.trim()}>Add milestone</button>
                </form>
              </section>

              <section className="card">
                <h2>Installment schedule &amp; payments</h2>
                {payments.length ? (
                  <ul className="rows">
                    {payments.map((pp) => (
                      <li key={pp.id}>
                        <span>
                          <b>{money(pp.amount)}</b>
                          <small>
                            {[
                              pp.status === "paid" && pp.paid_on ? `Paid ${date(pp.paid_on)}` : pp.due_date ? `Due ${date(pp.due_date)}` : "Scheduled",
                              modeName(pp.mode),
                              pp.note,
                            ].filter(Boolean).join(" · ")}
                          </small>
                        </span>
                        {pp.status === "paid" ? (
                          <span className="badge green">Paid</span>
                        ) : (
                          <button type="button" className="btn small" disabled={busy} onClick={() => markPaid(pp)}>Mark paid</button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : <p className="empty">No installments recorded yet.</p>}
                <form onSubmit={(e) => addPayment(e, p)} style={{ marginTop: 8 }}>
                  <div className="quad">
                    <Field label="Amount (₹)"><input type="number" min={0.01} step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></Field>
                    <Field label="Status">
                      <select value={payStatus} onChange={(e) => setPayStatus(e.target.value as "paid" | "due")}>
                        <option value="paid">Paid now</option>
                        <option value="due">Scheduled installment</option>
                      </select>
                    </Field>
                    <Field label="Mode"><Mode bank value={payMode} onChange={setPayMode} /></Field>
                    <Field label="Due date (optional)"><input type="date" value={payDue} onChange={(e) => setPayDue(e.target.value)} /></Field>
                  </div>
                  <Field label="Note"><input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. Booking advance, Installment 2" /></Field>
                  <button className="btn line small" disabled={busy || !payAmount}>Add payment / installment</button>
                </form>
              </section>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}

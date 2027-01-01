"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { db, must, type PlanStatus, type SessionStatus, type TreatmentPlan } from "@/lib/db";
import { date, planStatuses, planStatusName, sessionStatusName } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function TherapyPlanViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const { can } = useMe();
  const plan = useLoad<TreatmentPlan>(
    () =>
      must(
        db
          .from("treatment_plans")
          .select("*, patients(id, name, phone, op_number), therapy_sessions(*)")
          .eq("id", id)
          .single(),
      ),
    id,
  );

  const quickMark = async (sessionId: string, status: SessionStatus) => {
    await must(db.rpc("update_session_status", { p_session: sessionId, p_status: status, p_observation: null, p_oils: null }));
    void plan.reload();
  };

  return (
    <Loaded from={plan}>
      {(pl) => {
        const sessions = [...(pl.therapy_sessions ?? [])].sort((a, b) => a.session_no - b.session_no);
        const done = sessions.filter((s) => s.status === "done").length;
        const pct = pl.total_sessions ? Math.round((done / pl.total_sessions) * 100) : 0;

        return (
          <>
            <nav className="crumb" aria-label="Breadcrumb">
              <Link href="/therapies/">Therapies</Link> / <span>{pl.therapy_name}</span>
            </nav>
            <Head title={`${pl.therapy_name} · ${pl.patients?.name ?? "Patient"}`}>
              {pl.service_id && (
                <Link className="btn line" href={`/bills/new/?patient=${pl.patient_id}&plan=${pl.id}`}>Bill course</Link>
              )}
              <Link className="btn line" href={`/patients/view/?id=${pl.patient_id}&tab=therapies`}>Patient case sheet</Link>
            </Head>

            <section className="card">
              <div className="head">
                <div>
                  <span className={pl.status === "active" ? "badge gold" : pl.status === "completed" ? "badge green" : "badge muted"}>
                    {planStatusName(pl.status)}
                  </span>{" "}
                  <small className="soft">
                    {done} of {pl.total_sessions} sessions completed ({pct}%) · Started {date(pl.start_date)}
                  </small>
                </div>
              </div>
              <div className="progress"><span style={{ width: `${pct}%` }} /></div>
              <dl className="note-grid">
                <div><dt>Therapist</dt><dd>{pl.therapist || "—"}</dd></div>
                <div><dt>Room</dt><dd>{pl.room || "—"}</dd></div>
                <div><dt>Oils / medicines</dt><dd>{pl.oils_used || "—"}</dd></div>
                <div><dt>Instructions</dt><dd>{pl.instructions || "—"}</dd></div>
              </dl>
            </section>

            {can("clinical") && <EditPlanSection plan={pl} onSaved={() => void plan.reload()} />}

            <section>
              <h2>Sessions schedule</h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Date</th>
                      <th>Therapist</th>
                      <th>Oils / Observation</th>
                      <th>Status</th>
                      <th className="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td><b>Day {s.session_no}</b></td>
                        <td>{date(s.session_date)}</td>
                        <td>{s.therapist || "—"}</td>
                        <td>
                          {s.oils_used || "—"}
                          {s.observation && <small style={{ display: "block" }}>{s.observation}</small>}
                        </td>
                        <td>
                          <span className={s.status === "done" ? "badge green" : s.status === "missed" ? "badge red" : "badge gold"}>
                            {sessionStatusName(s.status)}
                          </span>
                        </td>
                        <td className="num">
                          <div className="actions" style={{ justifyContent: "flex-end" }}>
                            {s.status !== "done" && (
                              <button type="button" className="btn small" onClick={() => void quickMark(s.id, "done")}>Done</button>
                            )}
                            <Link className="quiet" href={`/therapies/session/?id=${s.id}`}>Log / Edit</Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        );
      }}
    </Loaded>
  );
}

function EditPlanSection({ plan, onSaved }: { plan: TreatmentPlan; onSaved: () => void }) {
  const [f, setF] = useState({
    status: plan.status as PlanStatus,
    therapist: plan.therapist,
    room: plan.room,
    oils_used: plan.oils_used,
    instructions: plan.instructions,
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF({ ...f, [k]: e.target.value });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save(() =>
      must(
        db
          .from("treatment_plans")
          .update({
            status: f.status,
            therapist: f.therapist.trim(),
            room: f.room.trim(),
            oils_used: f.oils_used.trim(),
            instructions: f.instructions.trim(),
          })
          .eq("id", plan.id),
      ),
    );
    if (ok) {
      setSaved(true);
      onSaved();
    }
  };

  return (
    <section className="card">
      <h2>Update plan details</h2>
      <form onSubmit={submit}>
        <div className="quad">
          <Field label="Status">
            <select value={f.status} onChange={set("status")}>
              {Object.entries(planStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Therapist"><input value={f.therapist} onChange={set("therapist")} /></Field>
          <Field label="Room"><input value={f.room} onChange={set("room")} /></Field>
          <Field label="Oils / medicines"><input value={f.oils_used} onChange={set("oils_used")} /></Field>
        </div>
        <Field label="Instructions"><textarea value={f.instructions} onChange={set("instructions")} /></Field>
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="btn line" disabled={busy}>Save plan</button>
          {saved && <small className="soft">Saved.</small>}
        </div>
      </form>
    </section>
  );
}

"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { db, must, type SessionStatus, type TherapySession } from "@/lib/db";
import { date } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function TherapySessionPage() {
  const id = useSearchParams().get("id") ?? "";
  const session = useLoad<TherapySession>(
    () =>
      must(
        db
          .from("therapy_sessions")
          .select("*, treatment_plans(id, therapy_name, total_sessions, room, patient_id, status, patients(id, name, op_number))")
          .eq("id", id)
          .single(),
      ),
    id,
  );

  return <Loaded from={session}>{(s) => <SessionForm s={s} />}</Loaded>;
}

function SessionForm({ s }: { s: TherapySession }) {
  const router = useRouter();
  const [f, setF] = useState({
    session_date: s.session_date,
    status: s.status as SessionStatus,
    therapist: s.therapist,
    oils_used: s.oils_used,
    observation: s.observation,
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save(async () => {
      await must(
        db
          .from("therapy_sessions")
          .update({ session_date: f.session_date, therapist: f.therapist.trim() })
          .eq("id", s.id),
      );
      await must(
        db.rpc("update_session_status", {
          p_session: s.id,
          p_status: f.status,
          p_observation: f.observation.trim(),
          p_oils: f.oils_used.trim(),
        }),
      );
    });
    if (ok) router.replace(`/therapies/view/?id=${s.plan_id}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/therapies/">Therapies</Link> /{" "}
        <Link href={`/therapies/view/?id=${s.plan_id}`}>{s.treatment_plans?.therapy_name ?? "Plan"}</Link> /{" "}
        <span>Day {s.session_no}</span>
      </nav>
      <Head title={`Day ${s.session_no} · ${s.treatment_plans?.patients?.name ?? "Patient"}`} />
      <p className="soft">
        {s.treatment_plans?.therapy_name} · Originally scheduled {date(s.session_date)}
      </p>

      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <div className="triple">
            <Field label="Session date"><input type="date" required value={f.session_date} onChange={set("session_date")} /></Field>
            <Field label="Status">
              <select value={f.status} onChange={set("status")}>
                <option value="scheduled">Scheduled</option>
                <option value="done">Done</option>
                <option value="missed">Missed</option>
              </select>
            </Field>
            <Field label="Therapist"><input value={f.therapist} onChange={set("therapist")} /></Field>
          </div>
          <Field label="Oils / medicines used"><input value={f.oils_used} onChange={set("oils_used")} /></Field>
          <Field label="Observation / patient response">
            <textarea value={f.observation} onChange={set("observation")} placeholder="Pain relief, comfort, sweating, stiffness changes…" />
          </Field>
        </section>

        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={`/therapies/view/?id=${s.plan_id}`}>Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save session"}</button>
        </div>
      </form>
    </>
  );
}

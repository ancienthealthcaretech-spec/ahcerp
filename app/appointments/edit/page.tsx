"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { type Appointment, type AppointmentKind, type AppointmentStatus, db, type Item, must } from "@/lib/db";
import { apptKinds, apptStatuses } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function EditAppointmentPage() {
  const id = useSearchParams().get("id") ?? "";
  const data = useLoad(async () => {
    const [appt, services] = await Promise.all([
      must(
        db
          .from("appointments")
          .select("*, patients(id, name, phone, op_number, prakruthi), items(id, name, minutes)")
          .eq("id", id)
          .single(),
      ) as Promise<Appointment>,
      must(db.from("items").select("*").eq("kind", "service").eq("active", true).order("name")) as Promise<Item[]>,
    ]);
    return { appt, services };
  }, id);

  return (
    <Loaded from={data}>
      {({ appt, services }) => <EditForm appt={appt} services={services} />}
    </Loaded>
  );
}

function EditForm({ appt, services }: { appt: Appointment; services: Item[] }) {
  const router = useRouter();
  const [f, setF] = useState({
    kind: appt.kind as AppointmentKind,
    status: appt.status as AppointmentStatus,
    appt_date: appt.appt_date,
    appt_time: appt.appt_time,
    service_id: appt.service_id ?? "",
    therapist: appt.therapist,
    room: appt.room,
    notes: appt.notes,
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save(() =>
      must(
        db
          .from("appointments")
          .update({
            kind: f.kind,
            status: f.status,
            appt_date: f.appt_date,
            appt_time: f.appt_time.trim(),
            service_id: f.service_id || null,
            therapist: f.therapist.trim(),
            room: f.room.trim(),
            notes: f.notes.trim(),
          })
          .eq("id", appt.id),
      ),
    );
    if (ok) router.replace(`/appointments/?date=${f.appt_date}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href={`/appointments/?date=${appt.appt_date}`}>Queue &amp; appointments</Link> / <span>Token {appt.token_no}</span>
      </nav>
      <Head title={`Edit appointment · ${appt.patients?.name ?? "Patient"}`} />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <p className="soft">
            Token #{appt.token_no} · {appt.patients?.name}
            {appt.patients?.op_number && ` (${appt.patients.op_number})`}
          </p>
          <div className="quad">
            <Field label="Status">
              <select value={f.status} onChange={set("status")}>
                {Object.entries(apptStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Visit type">
              <select value={f.kind} onChange={set("kind")}>
                {Object.entries(apptKinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Date">
              <input type="date" required value={f.appt_date} onChange={set("appt_date")} />
            </Field>
            <Field label="Time">
              <input type="time" value={f.appt_time} onChange={set("appt_time")} />
            </Field>
          </div>
          <div className="triple">
            <Field label="Service / therapy">
              <select value={f.service_id} onChange={set("service_id")}>
                <option value="">— Select —</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Therapist"><input value={f.therapist} onChange={set("therapist")} /></Field>
            <Field label="Room"><input value={f.room} onChange={set("room")} /></Field>
          </div>
          <Field label="Notes"><textarea value={f.notes} onChange={set("notes")} /></Field>
        </section>

        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={`/appointments/?date=${appt.appt_date}`}>Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save appointment"}</button>
        </div>
      </form>
    </>
  );
}

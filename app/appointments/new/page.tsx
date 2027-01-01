"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { PatientPicker } from "@/components/PatientPicker";
import { Field, Head, Problem } from "@/components/ui";
import { type AppointmentKind, db, type Item, must, type Patient } from "@/lib/db";
import { apptKinds, today } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function NewAppointmentPage() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");
  const defaultDate = params.get("date") || today();

  const services = useLoad<Item[]>(() => must(db.from("items").select("*").eq("kind", "service").eq("active", true).order("name")));
  const [patient, setPatient] = useState<Patient | null>(null);
  const [f, setF] = useState({
    kind: "consultation" as AppointmentKind,
    appt_date: defaultDate,
    appt_time: "",
    service_id: "",
    therapist: "",
    room: "",
    notes: "",
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    if (patientId) {
      void db.from("patients").select("*").eq("id", patientId).single().then(({ data }) => data && setPatient(data as Patient));
    }
  }, [patientId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    const ok = await save(() =>
      must(
        db.rpc("create_appointment", {
          p: {
            patient_id: patient.id,
            kind: f.kind,
            appt_date: f.appt_date,
            appt_time: f.appt_time.trim(),
            service_id: f.service_id || null,
            therapist: f.therapist.trim(),
            room: f.room.trim(),
            notes: f.notes.trim(),
          },
        }),
      ),
    );
    if (ok) router.replace(`/appointments/?date=${f.appt_date}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/appointments/">Queue &amp; appointments</Link> / <span>Book appointment</span>
      </nav>
      <Head title="Book appointment" />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Patient</h2>
          <PatientPicker patient={patient} onPick={setPatient} />
          {!patient && (
            <small>
              New patient? <Link href={`/patients/new/?next=${encodeURIComponent("/appointments/new/")}`}>Register patient first →</Link>
            </small>
          )}
        </section>

        <section className="card">
          <h2>Visit details</h2>
          <div className="quad">
            <Field label="Visit type">
              <select value={f.kind} onChange={set("kind")}>
                {Object.entries(apptKinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </Field>
            <Field label="Date">
              <input type="date" required value={f.appt_date} onChange={set("appt_date")} />
            </Field>
            <Field label="Time (optional)">
              <input type="time" value={f.appt_time} onChange={set("appt_time")} />
            </Field>
            <Field label="Room (optional)">
              <input placeholder="e.g. OPD 1, Therapy A" value={f.room} onChange={set("room")} />
            </Field>
          </div>
          <div className="pair">
            <Field label="Service / therapy (optional)">
              <select value={f.service_id} onChange={set("service_id")}>
                <option value="">— Select —</option>
                {services.data?.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.minutes ? ` (${s.minutes} min)` : ""}</option>
                ))}
              </select>
            </Field>
            <Field label="Therapist (optional)">
              <input placeholder="Assigned therapist name" value={f.therapist} onChange={set("therapist")} />
            </Field>
          </div>
          <Field label="Notes (optional)">
            <textarea value={f.notes} onChange={set("notes")} placeholder="Chief complaint, preferred slot, etc." />
          </Field>
        </section>

        <Problem>{error || (!patient ? "Select or register a patient to book." : "")}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={`/appointments/?date=${defaultDate}`}>Cancel</Link>
          <button className="btn" disabled={busy || !patient}>{busy ? "Booking…" : "Confirm booking"}</button>
        </div>
      </form>
    </>
  );
}

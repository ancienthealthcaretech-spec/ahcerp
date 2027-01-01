"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { PatientPicker } from "@/components/PatientPicker";
import { Field, Head, Problem } from "@/components/ui";
import { db, type Item, must, type Patient } from "@/lib/db";
import { today } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

export default function NewTherapyPlanPage() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");

  const services = useLoad<Item[]>(() => must(db.from("items").select("*").eq("kind", "service").eq("active", true).order("name")));
  const [patient, setPatient] = useState<Patient | null>(null);
  const [f, setF] = useState({
    service_id: "",
    therapy_name: "",
    total_sessions: "7",
    start_date: today(),
    therapist: "",
    room: "",
    oils_used: "",
    instructions: "",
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
    void save(async () => {
      const id = await must(
        db.rpc("create_treatment_plan", {
          p: {
            patient_id: patient.id,
            service_id: f.service_id || null,
            therapy_name: f.therapy_name.trim(),
            total_sessions: Number(f.total_sessions),
            start_date: f.start_date,
            therapist: f.therapist.trim(),
            room: f.room.trim(),
            oils_used: f.oils_used.trim(),
            instructions: f.instructions.trim(),
          },
        }),
      );
      router.replace(`/therapies/view/?id=${id}`);
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/therapies/">Therapies</Link> / <span>New therapy plan</span>
      </nav>
      <Head title="Create therapy plan" />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Patient</h2>
          <PatientPicker patient={patient} onPick={setPatient} />
        </section>

        <section className="card">
          <h2>Therapy course details</h2>
          <div className="pair">
            <Field label="Select from clinic catalogue (optional)">
              <select
                value={f.service_id}
                onChange={(e) => {
                  const sid = e.target.value;
                  const svc = services.data?.find((s) => s.id === sid);
                  setF({ ...f, service_id: sid, therapy_name: svc ? svc.name : f.therapy_name });
                }}
              >
                <option value="">— Custom therapy —</option>
                {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Therapy name">
              <input required value={f.therapy_name} onChange={set("therapy_name")} placeholder="e.g. Elakizhi, Pizhichil, Shirodhara" />
            </Field>
          </div>
          <div className="quad">
            <Field label="Total sessions">
              <input type="number" required min={1} max={180} value={f.total_sessions} onChange={set("total_sessions")} />
            </Field>
            <Field label="Start date">
              <input type="date" required value={f.start_date} onChange={set("start_date")} />
            </Field>
            <Field label="Therapist">
              <input value={f.therapist} onChange={set("therapist")} />
            </Field>
            <Field label="Room">
              <input value={f.room} onChange={set("room")} />
            </Field>
          </div>
          <Field label="Oils / medicines used">
            <input value={f.oils_used} onChange={set("oils_used")} placeholder="e.g. Dhanwantharam thailam, Kottamchukkadi" />
          </Field>
          <Field label="Instructions">
            <textarea value={f.instructions} onChange={set("instructions")} placeholder="Rest, warm water bath, diet notes…" />
          </Field>
        </section>

        <Problem>{error || (!patient ? "Select or register a patient first." : "")}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={patient ? `/patients/view/?id=${patient.id}&tab=therapies` : "/therapies/"}>Cancel</Link>
          <button className="btn" disabled={busy || !patient}>{busy ? "Creating…" : "Create plan & sessions"}</button>
        </div>
      </form>
    </>
  );
}

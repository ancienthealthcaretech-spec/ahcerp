"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { PatientPicker } from "@/components/PatientPicker";
import { useMe } from "@/components/Shell";
import { Field, Head, Problem } from "@/components/ui";
import { db, must, type Patient } from "@/lib/db";
import { addDays, today } from "@/lib/format";
import { useSave } from "@/lib/hooks";

const presets = [
  {
    label: "AHC Roopantara (150 days)",
    name: "AHC Roopantara, 150 days",
    days: 150,
    sessions: 12,
    milestones: ["Initial Prakruthi & baseline assessment", "Day 30 review & diet check", "Day 60 progress review", "Day 90 therapy adjustment", "Day 150 completion assessment"],
  },
  {
    label: "Sutika Care (Postnatal)",
    name: "Sutika Care, postnatal care",
    days: 42,
    sessions: 14,
    milestones: ["Initial postnatal assessment", "Abhyanga & herbal bath phase", "Belly binding & strengthening", "Week 6 recovery review"],
  },
];

export default function NewProgrammePage() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");
  const { staff } = useMe();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [f, setF] = useState({
    name: "",
    start_date: today(),
    end_date: "",
    total_fee: "",
    total_sessions: "0",
    notes: "",
  });
  const [seedMilestones, setSeedMilestones] = useState<string[]>([]);
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    if (patientId) void db.from("patients").select("*").eq("id", patientId).single().then(({ data }) => data && setPatient(data as Patient));
  }, [patientId]);

  const applyPreset = (p: (typeof presets)[number]) => {
    setF({
      ...f,
      name: p.name,
      end_date: addDays(f.start_date, p.days),
      total_sessions: String(p.sessions),
    });
    setSeedMilestones(p.milestones);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    void save(async () => {
      const prog = await must(
        db
          .from("programmes")
          .insert({
            patient_id: patient.id,
            name: f.name.trim(),
            start_date: f.start_date,
            end_date: f.end_date || null,
            total_fee: Number(f.total_fee || 0),
            total_sessions: Number(f.total_sessions || 0),
            notes: f.notes.trim(),
            created_by: staff.id,
          })
          .select("id")
          .single(),
      );
      if (seedMilestones.length > 0) {
        await must(
          db.from("programme_milestones").insert(
            seedMilestones.map((title) => ({ programme_id: prog.id, title })),
          ),
        );
      }
      router.replace(`/programmes/view/?id=${prog.id}`);
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/programmes/">Programmes</Link> / <span>Enroll patient</span>
      </nav>
      <Head title="Enroll in programme / package" />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Patient</h2>
          <PatientPicker patient={patient} onPick={setPatient} />
        </section>

        <section className="card">
          <div className="head">
            <h2>Programme details</h2>
            <div className="actions">
              {presets.map((p) => (
                <button key={p.label} type="button" className="btn line small" onClick={() => applyPreset(p)}>
                  Use {p.label}
                </button>
              ))}
            </div>
          </div>
          <Field label="Programme name"><input required value={f.name} onChange={set("name")} placeholder="e.g. AHC Roopantara, 150 days" /></Field>
          <div className="quad">
            <Field label="Start date"><input type="date" required value={f.start_date} onChange={set("start_date")} /></Field>
            <Field label="End date (optional)"><input type="date" value={f.end_date} onChange={set("end_date")} /></Field>
            <Field label="Total package fee (₹)"><input type="number" min={0} step="0.01" value={f.total_fee} onChange={set("total_fee")} /></Field>
            <Field label="Included sessions"><input type="number" min={0} value={f.total_sessions} onChange={set("total_sessions")} /></Field>
          </div>
          <Field label="Notes"><textarea value={f.notes} onChange={set("notes")} placeholder="Goals, included therapies, special instructions…" /></Field>
          {seedMilestones.length > 0 && (
            <p className="soft">Will automatically create {seedMilestones.length} milestone checklist items from preset.</p>
          )}
        </section>

        <Problem>{error || (!patient ? "Select or register a patient first." : "")}</Problem>
        <div className="form-actions">
          <Link className="btn line" href="/programmes/">Cancel</Link>
          <button className="btn" disabled={busy || !patient}>{busy ? "Enrolling…" : "Create programme"}</button>
        </div>
      </form>
    </>
  );
}

"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { type Consultation, db, must } from "@/lib/db";
import { useLoad, useSave } from "@/lib/hooks";

export default function EditConsultationPage() {
  const id = useSearchParams().get("id") ?? "";
  const consult = useLoad<Consultation>(
    () =>
      must(
        db
          .from("consultations")
          .select("*, patients(id, name, phone, op_number, birth_year, gender, prakruthi, allergies)")
          .eq("id", id)
          .single(),
      ),
    id,
  );

  return (
    <Loaded from={consult}>
      {(c) => <EditConsultationForm c={c} />}
    </Loaded>
  );
}

function EditConsultationForm({ c }: { c: Consultation }) {
  const router = useRouter();
  const [f, setF] = useState({
    chief_complaints: c.chief_complaints,
    history: c.history,
    bp: c.bp,
    pulse: c.pulse,
    temp: c.temp,
    weight_kg: c.weight_kg != null ? String(c.weight_kg) : "",
    height_cm: c.height_cm != null ? String(c.height_cm) : "",
    spo2: c.spo2,
    pain_score: c.pain_score != null ? String(c.pain_score) : "",
    nadi: c.nadi,
    mutra: c.mutra,
    mala: c.mala,
    jihwa: c.jihwa,
    shabda: c.shabda,
    sparsha: c.sparsha,
    drik: c.drik,
    akriti: c.akriti,
    dosha_state: c.dosha_state,
    diagnosis: c.diagnosis,
    clinical_notes: c.clinical_notes,
    pathya: c.pathya,
    apathya: c.apathya,
    follow_up_date: c.follow_up_date ?? "",
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save(() =>
      must(
        db
          .from("consultations")
          .update({
            chief_complaints: f.chief_complaints.trim(),
            history: f.history.trim(),
            bp: f.bp.trim(),
            pulse: f.pulse.trim(),
            temp: f.temp.trim(),
            weight_kg: f.weight_kg ? Number(f.weight_kg) : null,
            height_cm: f.height_cm ? Number(f.height_cm) : null,
            spo2: f.spo2.trim(),
            pain_score: f.pain_score !== "" ? Number(f.pain_score) : null,
            nadi: f.nadi.trim(),
            mutra: f.mutra.trim(),
            mala: f.mala.trim(),
            jihwa: f.jihwa.trim(),
            shabda: f.shabda.trim(),
            sparsha: f.sparsha.trim(),
            drik: f.drik.trim(),
            akriti: f.akriti.trim(),
            dosha_state: f.dosha_state.trim(),
            diagnosis: f.diagnosis.trim(),
            clinical_notes: f.clinical_notes.trim(),
            pathya: f.pathya.trim(),
            apathya: f.apathya.trim(),
            follow_up_date: f.follow_up_date || null,
          })
          .eq("id", c.id),
      ),
    );
    if (ok) router.replace(`/consultations/view/?id=${c.id}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/consultations/">Consultations</Link> / <Link href={`/consultations/view/?id=${c.id}`}>{c.patients?.name ?? "Case"}</Link> / <span>Edit</span>
      </nav>
      <Head title={`Edit consultation · ${c.patients?.name ?? "Patient"}`} />
      {c.patients?.allergies && <p className="allergy">Allergies: {c.patients.allergies}</p>}

      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Complaints &amp; history</h2>
          <Field label="Chief complaints"><textarea value={f.chief_complaints} onChange={set("chief_complaints")} /></Field>
          <Field label="History of present illness"><textarea value={f.history} onChange={set("history")} /></Field>
          <Field label="Follow-up date"><input type="date" value={f.follow_up_date} onChange={set("follow_up_date")} /></Field>
        </section>

        <section className="card">
          <h2>Vitals &amp; pain score</h2>
          <div className="triple">
            <Field label="BP (mmHg)"><input value={f.bp} onChange={set("bp")} /></Field>
            <Field label="Pulse (/min)"><input value={f.pulse} onChange={set("pulse")} /></Field>
            <Field label="Temp (°F)"><input value={f.temp} onChange={set("temp")} /></Field>
            <Field label="Weight (kg)"><input type="number" step="0.1" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
            <Field label="Height (cm)"><input type="number" step="0.1" value={f.height_cm} onChange={set("height_cm")} /></Field>
            <Field label="SpO2 (%)"><input value={f.spo2} onChange={set("spo2")} /></Field>
            <Field label="Pain score (0–10)"><input type="number" min={0} max={10} value={f.pain_score} onChange={set("pain_score")} /></Field>
          </div>
        </section>

        <section className="card">
          <h2>Ashtavidha Pariksha</h2>
          <div className="quad">
            <Field label="Nadi (Pulse)"><input value={f.nadi} onChange={set("nadi")} /></Field>
            <Field label="Mutra (Urine)"><input value={f.mutra} onChange={set("mutra")} /></Field>
            <Field label="Mala (Bowel)"><input value={f.mala} onChange={set("mala")} /></Field>
            <Field label="Jihwa (Tongue)"><input value={f.jihwa} onChange={set("jihwa")} /></Field>
            <Field label="Shabda (Voice)"><input value={f.shabda} onChange={set("shabda")} /></Field>
            <Field label="Sparsha (Skin)"><input value={f.sparsha} onChange={set("sparsha")} /></Field>
            <Field label="Drik (Eyes)"><input value={f.drik} onChange={set("drik")} /></Field>
            <Field label="Akriti (Build)"><input value={f.akriti} onChange={set("akriti")} /></Field>
          </div>
        </section>

        <section className="card">
          <h2>Diagnosis &amp; Pathya / Apathya</h2>
          <div className="pair">
            <Field label="Dosha / Vikruthi state"><input value={f.dosha_state} onChange={set("dosha_state")} /></Field>
            <Field label="Nidana / Diagnosis"><input value={f.diagnosis} onChange={set("diagnosis")} /></Field>
          </div>
          <Field label="Clinical notes"><textarea value={f.clinical_notes} onChange={set("clinical_notes")} /></Field>
          <div className="pair">
            <Field label="Pathya (follow)"><textarea value={f.pathya} onChange={set("pathya")} /></Field>
            <Field label="Apathya (avoid)"><textarea value={f.apathya} onChange={set("apathya")} /></Field>
          </div>
        </section>

        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={`/consultations/view/?id=${c.id}`}>Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </>
  );
}

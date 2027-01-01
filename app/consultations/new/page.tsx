"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ItemPicker } from "@/components/ItemPicker";
import { PatientPicker } from "@/components/PatientPicker";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { db, type Item, must, type Patient } from "@/lib/db";
import { commonAnupanas, rxTimings, today } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";

type RxDraft = {
  item_id: string | null;
  medicine_name: string;
  dosage: string;
  timing: string;
  anupana: string;
  duration_days: string;
  qty: string;
  unit: string;
  instructions: string;
};

export default function NewConsultationPage() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");
  const apptId = params.get("appt");
  const { staff } = useMe();

  const medicines = useLoad<Item[]>(() =>
    must(db.from("items").select("*").eq("kind", "medicine").eq("active", true).order("name")),
  );

  const [patient, setPatient] = useState<Patient | null>(null);
  const [f, setF] = useState({
    consult_date: today(),
    chief_complaints: "",
    history: "",
    bp: "",
    pulse: "",
    temp: "",
    weight_kg: "",
    height_cm: "",
    spo2: "",
    pain_score: "",
    nadi: "",
    mutra: "",
    mala: "",
    jihwa: "",
    shabda: "",
    sparsha: "",
    drik: "",
    akriti: "",
    dosha_state: "",
    diagnosis: "",
    clinical_notes: "",
    pathya: "",
    apathya: "",
    follow_up_date: "",
    rx_notes: "",
  });
  const [rxLines, setRxLines] = useState<RxDraft[]>([]);
  const [customMed, setCustomMed] = useState("");
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    if (patientId) {
      void db.from("patients").select("*").eq("id", patientId).single().then(({ data }) => data && setPatient(data as Patient));
    }
  }, [patientId]);

  const addCatalogMed = (item: Item) => {
    setRxLines((all) => [
      ...all,
      {
        item_id: item.id,
        medicine_name: item.name,
        dosage: "",
        timing: "after_food",
        anupana: "Warm water",
        duration_days: "14",
        qty: "1",
        unit: item.unit,
        instructions: "",
      },
    ]);
  };

  const addCustomMed = () => {
    const name = customMed.trim();
    if (!name) return;
    setRxLines((all) => [
      ...all,
      {
        item_id: null,
        medicine_name: name,
        dosage: "",
        timing: "after_food",
        anupana: "Warm water",
        duration_days: "14",
        qty: "1",
        unit: "",
        instructions: "",
      },
    ]);
    setCustomMed("");
  };

  const updateRx = (index: number, patch: Partial<RxDraft>) => {
    setRxLines((all) => all.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    void save(async () => {
      const consult = await must(
        db
          .from("consultations")
          .insert({
            patient_id: patient.id,
            appointment_id: apptId || null,
            doctor_id: staff.id,
            consult_date: f.consult_date,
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
          .select("id")
          .single(),
      );

      if (rxLines.length > 0) {
        await must(
          db.rpc("create_prescription", {
            p: {
              patient_id: patient.id,
              consultation_id: consult.id,
              rx_date: f.consult_date,
              notes: f.rx_notes.trim(),
              lines: rxLines.map((l) => ({
                item_id: l.item_id,
                medicine_name: l.medicine_name.trim(),
                dosage: l.dosage.trim(),
                timing: l.timing,
                anupana: l.anupana.trim(),
                duration_days: l.duration_days ? Number(l.duration_days) : null,
                qty: l.qty ? Number(l.qty) : 1,
                unit: l.unit.trim(),
                instructions: l.instructions.trim(),
              })),
            },
          }),
        );
      }

      if (apptId) {
        await must(db.from("appointments").update({ status: "completed" }).eq("id", apptId));
      }

      router.replace(`/consultations/view/?id=${consult.id}`);
    });
  };

  return (
    <>
      <Head title="New consultation" />
      <form onSubmit={submit} style={{ gap: 24 }}>
        <section className="card">
          <h2>Patient</h2>
          <PatientPicker patient={patient} onPick={setPatient} />
          {patient?.allergies && <p className="allergy">Allergies: {patient.allergies}</p>}
          <div className="pair">
            <Field label="Consultation date">
              <input type="date" required value={f.consult_date} onChange={set("consult_date")} />
            </Field>
            <Field label="Follow-up date (optional)">
              <input type="date" value={f.follow_up_date} onChange={set("follow_up_date")} />
            </Field>
          </div>
        </section>

        <section className="card">
          <h2>Complaints &amp; history</h2>
          <Field label="Chief complaints (Roga / Vedana)">
            <textarea value={f.chief_complaints} onChange={set("chief_complaints")} placeholder="Main complaints, duration, severity…" />
          </Field>
          <Field label="History of present illness">
            <textarea value={f.history} onChange={set("history")} placeholder="Onset, aggravating/relieving factors, prior treatments…" />
          </Field>
        </section>

        <section className="card">
          <h2>Vitals &amp; pain score</h2>
          <div className="triple">
            <Field label="BP (mmHg)"><input placeholder="120/80" value={f.bp} onChange={set("bp")} /></Field>
            <Field label="Pulse (/min)"><input placeholder="72" value={f.pulse} onChange={set("pulse")} /></Field>
            <Field label="Temp (°F)"><input placeholder="98.6" value={f.temp} onChange={set("temp")} /></Field>
            <Field label="Weight (kg)"><input type="number" step="0.1" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
            <Field label="Height (cm)"><input type="number" step="0.1" value={f.height_cm} onChange={set("height_cm")} /></Field>
            <Field label="SpO2 (%)"><input placeholder="98" value={f.spo2} onChange={set("spo2")} /></Field>
            <Field label="Pain score (0–10)" hint="0 = none, 10 = severe"><input type="number" min={0} max={10} value={f.pain_score} onChange={set("pain_score")} /></Field>
          </div>
        </section>

        <section className="card">
          <h2>Ashtavidha Pariksha (8-fold examination)</h2>
          <div className="quad">
            <Field label="Nadi (Pulse)"><input placeholder="e.g. Vata-Pitta, Manduka" value={f.nadi} onChange={set("nadi")} /></Field>
            <Field label="Mutra (Urine)"><input placeholder="e.g. Normal, pale yellow" value={f.mutra} onChange={set("mutra")} /></Field>
            <Field label="Mala (Bowel)"><input placeholder="e.g. Regular, constipated" value={f.mala} onChange={set("mala")} /></Field>
            <Field label="Jihwa (Tongue)"><input placeholder="e.g. Sama / coated, clean" value={f.jihwa} onChange={set("jihwa")} /></Field>
            <Field label="Shabda (Voice)"><input placeholder="e.g. Clear, hoarse" value={f.shabda} onChange={set("shabda")} /></Field>
            <Field label="Sparsha (Skin / touch)"><input placeholder="e.g. Warm, dry, oily" value={f.sparsha} onChange={set("sparsha")} /></Field>
            <Field label="Drik (Eyes)"><input placeholder="e.g. Clear, reddish, pale" value={f.drik} onChange={set("drik")} /></Field>
            <Field label="Akriti (Build)"><input placeholder="e.g. Lean, medium, stout" value={f.akriti} onChange={set("akriti")} /></Field>
          </div>
        </section>

        <section className="card">
          <h2>Diagnosis &amp; Pathya / Apathya</h2>
          <div className="pair">
            <Field label="Dosha / Vikruthi state">
              <input value={f.dosha_state} onChange={set("dosha_state")} placeholder="e.g. Vata-Kapha vitiation, Ama present" />
            </Field>
            <Field label="Nidana / Diagnosis">
              <input value={f.diagnosis} onChange={set("diagnosis")} placeholder="e.g. Gridhrasi (Sciatica), Amavata" />
            </Field>
          </div>
          <Field label="Clinical notes">
            <textarea value={f.clinical_notes} onChange={set("clinical_notes")} />
          </Field>
          <div className="pair">
            <Field label="Pathya (follow)">
              <textarea value={f.pathya} onChange={set("pathya")} placeholder="Warm cooked food, early dinner, light exercise…" />
            </Field>
            <Field label="Apathya (avoid)">
              <textarea value={f.apathya} onChange={set("apathya")} placeholder="Cold drinks, curd at night, daytime sleep…" />
            </Field>
          </div>
        </section>

        <section className="card">
          <h2><span className="rx-symbol">℞</span> Ayurvedic prescription (optional)</h2>
          <Loaded from={medicines}>
            {(items) => (
              <div style={{ display: "grid", gap: 10 }}>
                <ItemPicker items={items} label="Search clinic medicine catalogue to add" onPick={addCatalogMed} />
                <div className="actions">
                  <input
                    className="search"
                    style={{ flex: 1 }}
                    placeholder="Or type classical formulation / custom medicine"
                    value={customMed}
                    onChange={(e) => setCustomMed(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomMed();
                      }
                    }}
                  />
                  <button type="button" className="btn line" onClick={addCustomMed}>Add</button>
                </div>
              </div>
            )}
          </Loaded>

          {rxLines.length > 0 && (
            <div style={{ display: "grid", gap: 12 }}>
              {rxLines.map((l, i) => (
                <div key={`${l.medicine_name}-${i}`} className="card" style={{ background: "var(--paper)" }}>
                  <div className="head">
                    <b>{i + 1}. {l.medicine_name}</b>
                    <button type="button" className="quiet red" onClick={() => setRxLines(rxLines.filter((_, idx) => idx !== i))}>Remove</button>
                  </div>
                  <div className="triple">
                    <Field label="Dosage"><input placeholder="e.g. 15 ml BD" value={l.dosage} onChange={(e) => updateRx(i, { dosage: e.target.value })} /></Field>
                    <Field label="Timing">
                      <select value={l.timing} onChange={(e) => updateRx(i, { timing: e.target.value })}>
                        <option value="">—</option>
                        {Object.entries(rxTimings).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </Field>
                    <Field label="Anupana">
                      <input list="anupanas" placeholder="Warm water" value={l.anupana} onChange={(e) => updateRx(i, { anupana: e.target.value })} />
                    </Field>
                    <Field label="Days"><input type="number" min={1} value={l.duration_days} onChange={(e) => updateRx(i, { duration_days: e.target.value })} /></Field>
                    <Field label="Qty"><input type="number" min={0.01} step="0.01" value={l.qty} onChange={(e) => updateRx(i, { qty: e.target.value })} /></Field>
                    <Field label="Unit"><input placeholder="bottle, strip" value={l.unit} onChange={(e) => updateRx(i, { unit: e.target.value })} /></Field>
                  </div>
                  <Field label="Special instructions">
                    <input placeholder="e.g. Mix with 45 ml lukewarm water" value={l.instructions} onChange={(e) => updateRx(i, { instructions: e.target.value })} />
                  </Field>
                </div>
              ))}
              <datalist id="anupanas">{commonAnupanas.map((a) => <option key={a} value={a} />)}</datalist>
              <Field label="General prescription advice">
                <textarea value={f.rx_notes} onChange={set("rx_notes")} placeholder="Review after 14 days, continue external oil application…" />
              </Field>
            </div>
          )}
        </section>

        <Problem>{error || (!patient ? "Select or add a patient first." : "")}</Problem>
        <button className="btn" disabled={busy || !patient}>{busy ? "Saving…" : rxLines.length ? "Save consultation & prescription" : "Save consultation"}</button>
      </form>
    </>
  );
}

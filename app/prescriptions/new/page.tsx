"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ItemPicker } from "@/components/ItemPicker";
import { PatientPicker } from "@/components/PatientPicker";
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

export default function NewPrescriptionPage() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");
  const consultationId = params.get("consultation");

  const medicines = useLoad<Item[]>(() =>
    must(db.from("items").select("*").eq("kind", "medicine").eq("active", true).order("name")),
  );
  const [patient, setPatient] = useState<Patient | null>(null);
  const [rxDate, setRxDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [customMed, setCustomMed] = useState("");
  const [lines, setLines] = useState<RxDraft[]>([]);
  const { busy, error, save } = useSave();

  useEffect(() => {
    if (patientId) {
      void db.from("patients").select("*").eq("id", patientId).single().then(({ data }) => data && setPatient(data as Patient));
    }
  }, [patientId]);

  const addCatalog = (item: Item) => {
    setLines((all) => [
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

  const addCustom = () => {
    const name = customMed.trim();
    if (!name) return;
    setLines((all) => [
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

  const update = (index: number, patch: Partial<RxDraft>) => {
    setLines((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!patient || !lines.length) return;
    void save(async () => {
      const id = await must(
        db.rpc("create_prescription", {
          p: {
            patient_id: patient.id,
            consultation_id: consultationId || null,
            rx_date: rxDate,
            notes: notes.trim(),
            lines: lines.map((l) => ({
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
      router.replace(`/prescriptions/view/?id=${id}`);
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/prescriptions/">Prescriptions</Link> / <span>New prescription</span>
      </nav>
      <Head title="Write prescription (Rx)" />

      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Patient</h2>
          <PatientPicker patient={patient} onPick={setPatient} />
          {patient?.allergies && <p className="allergy">Allergies: {patient.allergies}</p>}
          <Field label="Prescription date">
            <input type="date" required value={rxDate} onChange={(e) => setRxDate(e.target.value)} />
          </Field>
        </section>

        <section className="card">
          <h2><span className="rx-symbol">℞</span> Medicines</h2>
          <Loaded from={medicines}>
            {(items) => (
              <div style={{ display: "grid", gap: 10 }}>
                <ItemPicker items={items} label="Search clinic medicine catalogue" onPick={addCatalog} />
                <div className="actions">
                  <input
                    className="search"
                    style={{ flex: 1 }}
                    placeholder="Or type classical formulation / custom medicine"
                    value={customMed}
                    onChange={(e) => setCustomMed(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }}
                  />
                  <button type="button" className="btn line" onClick={addCustom}>Add</button>
                </div>
              </div>
            )}
          </Loaded>

          {lines.map((l, i) => (
            <div key={`${l.medicine_name}-${i}`} className="panel" style={{ background: "var(--paper)" }}>
              <div className="head">
                <b>{i + 1}. {l.medicine_name}</b>
                <button type="button" className="quiet red" onClick={() => setLines(lines.filter((_, idx) => idx !== i))}>Remove</button>
              </div>
              <div className="triple">
                <Field label="Dosage"><input placeholder="e.g. 15 ml BD" value={l.dosage} onChange={(e) => update(i, { dosage: e.target.value })} /></Field>
                <Field label="Timing">
                  <select value={l.timing} onChange={(e) => update(i, { timing: e.target.value })}>
                    <option value="">—</option>
                    {Object.entries(rxTimings).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Anupana">
                  <input list="anupanas" placeholder="Warm water" value={l.anupana} onChange={(e) => update(i, { anupana: e.target.value })} />
                </Field>
                <Field label="Days"><input type="number" min={1} value={l.duration_days} onChange={(e) => update(i, { duration_days: e.target.value })} /></Field>
                <Field label="Qty"><input type="number" min={0.01} step="0.01" value={l.qty} onChange={(e) => update(i, { qty: e.target.value })} /></Field>
                <Field label="Unit"><input placeholder="bottle, strip" value={l.unit} onChange={(e) => update(i, { unit: e.target.value })} /></Field>
              </div>
              <Field label="Special instructions">
                <input value={l.instructions} onChange={(e) => update(i, { instructions: e.target.value })} />
              </Field>
            </div>
          ))}
          <datalist id="anupanas">{commonAnupanas.map((a) => <option key={a} value={a} />)}</datalist>

          <Field label="Advice / general notes">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Diet advice, review date, external application notes…" />
          </Field>
        </section>

        <Problem>{error || (!patient ? "Select a patient." : !lines.length ? "Add at least one medicine." : "")}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={patient ? `/patients/view/?id=${patient.id}&tab=prescriptions` : "/prescriptions/"}>Cancel</Link>
          <button className="btn" disabled={busy || !patient || !lines.length}>{busy ? "Saving…" : "Save prescription"}</button>
        </div>
      </form>
    </>
  );
}

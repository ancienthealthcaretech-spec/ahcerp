"use client";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { db, must, type Patient } from "@/lib/db";
import { prakruthiTypes, today } from "@/lib/format";
import { useSave } from "@/lib/hooks";
import { Field, Problem } from "./ui";

const thisYear = () => Number(today().slice(0, 4));

export function PatientEditor({
  patient,
  initialName = "",
  cancelHref,
  onSaved,
}: {
  patient?: Patient;
  initialName?: string;
  cancelHref: string;
  onSaved: (p: Patient) => void;
}) {
  const digits = /^[\d+ ]+$/.test(initialName);
  const [f, setF] = useState({
    name: patient?.name ?? (digits ? "" : initialName),
    phone: patient?.phone ?? (digits ? initialName : ""),
    age: patient?.birth_year ? String(thisYear() - patient.birth_year) : "",
    gender: patient?.gender ?? "",
    blood_group: patient?.blood_group ?? "",
    place: patient?.place ?? "",
    address: patient?.address ?? "",
    emergency_contact: patient?.emergency_contact ?? "",
    occupation: patient?.occupation ?? "",
    referred_by: patient?.referred_by ?? "",
    prakruthi: patient?.prakruthi ?? "",
    vata_pct: patient?.vata_pct != null ? String(patient.vata_pct) : "",
    pitta_pct: patient?.pitta_pct != null ? String(patient.pitta_pct) : "",
    kapha_pct: patient?.kapha_pct != null ? String(patient.kapha_pct) : "",
    allergies: patient?.allergies ?? "",
    chronic_conditions: patient?.chronic_conditions ?? "",
    past_history: patient?.past_history ?? "",
    current_meds: patient?.current_meds ?? "",
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const vata = Number(f.vata_pct) || 0;
  const pitta = Number(f.pitta_pct) || 0;
  const kapha = Number(f.kapha_pct) || 0;
  const doshaSum = vata + pitta + kapha;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => {
      const row = {
        name: f.name.trim(),
        phone: f.phone.trim(),
        birth_year: f.age ? thisYear() - Number(f.age) : null,
        gender: f.gender,
        blood_group: f.blood_group.trim(),
        place: f.place.trim(),
        address: f.address.trim(),
        emergency_contact: f.emergency_contact.trim(),
        occupation: f.occupation.trim(),
        referred_by: f.referred_by.trim(),
        prakruthi: f.prakruthi,
        vata_pct: f.vata_pct !== "" ? Number(f.vata_pct) : null,
        pitta_pct: f.pitta_pct !== "" ? Number(f.pitta_pct) : null,
        kapha_pct: f.kapha_pct !== "" ? Number(f.kapha_pct) : null,
        allergies: f.allergies.trim(),
        chronic_conditions: f.chronic_conditions.trim(),
        past_history: f.past_history.trim(),
        current_meds: f.current_meds.trim(),
      };
      const table = db.from("patients");
      onSaved(await must((patient ? table.update(row).eq("id", patient.id) : table.insert(row)).select().single()));
    });
  };

  return (
    <form onSubmit={submit} style={{ gap: 20 }}>
      <section className="card">
        <h2>Basic details &amp; contact</h2>
        <div className="pair">
          <Field label="Full name"><input required autoFocus={!patient} value={f.name} onChange={set("name")} /></Field>
          <Field label="Phone number"><input type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
        </div>
        <div className="quad">
          <Field label="Age"><input type="number" inputMode="numeric" min={0} max={120} value={f.age} onChange={set("age")} /></Field>
          <Field label="Gender">
            <select value={f.gender} onChange={set("gender")}>
              <option value="">—</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Blood group"><input placeholder="e.g. O+" value={f.blood_group} onChange={set("blood_group")} /></Field>
          <Field label="Place / Town"><input value={f.place} onChange={set("place")} /></Field>
        </div>
        <Field label="Full address"><input value={f.address} onChange={set("address")} /></Field>
        <div className="triple">
          <Field label="Emergency contact"><input value={f.emergency_contact} onChange={set("emergency_contact")} /></Field>
          <Field label="Occupation"><input value={f.occupation} onChange={set("occupation")} /></Field>
          <Field label="Referred by"><input value={f.referred_by} onChange={set("referred_by")} /></Field>
        </div>
      </section>

      <section className="card">
        <h2>Prakruthi (body constitution)</h2>
        <div className="quad">
          <Field label="Dominant Prakruthi">
            <select value={f.prakruthi} onChange={set("prakruthi")}>
              <option value="">Not assessed yet</option>
              {prakruthiTypes.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Vata %"><input type="number" min={0} max={100} value={f.vata_pct} onChange={set("vata_pct")} /></Field>
          <Field label="Pitta %"><input type="number" min={0} max={100} value={f.pitta_pct} onChange={set("pitta_pct")} /></Field>
          <Field label="Kapha %"><input type="number" min={0} max={100} value={f.kapha_pct} onChange={set("kapha_pct")} /></Field>
        </div>
        {doshaSum > 0 && (
          <div className="dosha-bar" aria-label="Dosha constitution preview">
            <span className="dosha-v" style={{ width: `${(vata / doshaSum) * 100}%` }} />
            <span className="dosha-p" style={{ width: `${(pitta / doshaSum) * 100}%` }} />
            <span className="dosha-k" style={{ width: `${(kapha / doshaSum) * 100}%` }} />
          </div>
        )}
      </section>

      <section className="card">
        <h2>Medical background &amp; allergies</h2>
        <div className="pair">
          <Field label="Allergies" hint="Food, drug, oil or herbal allergies">
            <input value={f.allergies} onChange={set("allergies")} placeholder="e.g. Sesame oil, penicillin" />
          </Field>
          <Field label="Chronic conditions">
            <input value={f.chronic_conditions} onChange={set("chronic_conditions")} placeholder="e.g. Diabetes, Hypertension, Thyroid" />
          </Field>
        </div>
        <div className="pair">
          <Field label="Past medical / surgical history"><textarea value={f.past_history} onChange={set("past_history")} /></Field>
          <Field label="Current medications"><textarea value={f.current_meds} onChange={set("current_meds")} /></Field>
        </div>
      </section>

      <Problem>{error}</Problem>
      <div className="form-actions">
        <Link className="btn line" href={cancelHref}>Cancel</Link>
        <button className="btn" disabled={busy}>{busy ? "Saving…" : patient ? "Save changes" : "Register patient"}</button>
      </div>
    </form>
  );
}

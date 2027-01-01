import { type FormEvent, useState } from "react";
import { db, must, type Patient } from "@/lib/db";
import { prakruthiTypes, today, uuid } from "@/lib/format";
import { useSave } from "@/lib/hooks";
import { enqueueOffline, isNetworkError } from "@/lib/offline";
import { Dialog, Field, Problem } from "./ui";

const thisYear = () => Number(today().slice(0, 4));

export function PatientForm({
  patient,
  name = "",
  onClose,
  onSaved,
}: {
  patient?: Patient;
  name?: string;
  onClose: () => void;
  onSaved: (p: Patient) => void;
}) {
  const digits = /^[\d+ ]+$/.test(name);
  const [f, setF] = useState({
    name: patient?.name ?? (digits ? "" : name),
    phone: patient?.phone ?? (digits ? name : ""),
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
  const [showClinical, setShowClinical] = useState(Boolean(patient));
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the pop-up can sit inside the bill form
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
      const queueOfflineSave = async () => {
        const id = patient?.id ?? uuid();
        await enqueueOffline({
          id: uuid(),
          kind: patient ? "update" : "insert",
          table: "patients",
          ...(patient ? { match: { id }, values: row } : { values: { ...row, id } }),
          label: `${patient ? "Update" : "New"} patient: ${row.name}`,
        });
        onSaved({ ...row, id } as Patient);
      };
      if (!navigator.onLine) {
        await queueOfflineSave();
        return;
      }
      try {
        onSaved(await must((patient ? table.update(row).eq("id", patient.id) : table.insert(row)).select().single()));
      } catch (err) {
        if (isNetworkError(err)) await queueOfflineSave();
        else throw err;
      }
    });
  };

  return (
    <Dialog title={patient ? "Edit patient" : "New patient"} onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Name"><input required autoFocus value={f.name} onChange={set("name")} /></Field>
        <div className="pair">
          <Field label="Phone"><input type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Place"><input value={f.place} onChange={set("place")} /></Field>
        </div>
        <div className="triple">
          <Field label="Age"><input type="number" inputMode="numeric" min={0} max={120} value={f.age} onChange={set("age")} /></Field>
          <Field label="Gender">
            <select value={f.gender} onChange={set("gender")}>
              <option value="">—</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Blood group">
            <input placeholder="e.g. O+" value={f.blood_group} onChange={set("blood_group")} />
          </Field>
        </div>

        <button type="button" className="quiet" style={{ justifySelf: "start" }} onClick={() => setShowClinical(!showClinical)}>
          {showClinical ? "Hide Ayurvedic & medical profile" : "Add Ayurvedic & medical profile"}
        </button>

        {showClinical && (
          <>
            <Field label="Prakruthi (body constitution)">
              <select value={f.prakruthi} onChange={set("prakruthi")}>
                <option value="">Not assessed yet</option>
                {prakruthiTypes.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </Field>
            <div className="triple">
              <Field label="Vata %"><input type="number" min={0} max={100} value={f.vata_pct} onChange={set("vata_pct")} /></Field>
              <Field label="Pitta %"><input type="number" min={0} max={100} value={f.pitta_pct} onChange={set("pitta_pct")} /></Field>
              <Field label="Kapha %"><input type="number" min={0} max={100} value={f.kapha_pct} onChange={set("kapha_pct")} /></Field>
            </div>
            <Field label="Allergies" hint="Highlight food, drug or herbal allergies">
              <input value={f.allergies} onChange={set("allergies")} placeholder="e.g. Sesame oil, penicillin, none" />
            </Field>
            <Field label="Chronic conditions">
              <input value={f.chronic_conditions} onChange={set("chronic_conditions")} placeholder="e.g. Diabetes, Hypertension, Thyroid" />
            </Field>
            <Field label="Past medical / surgical history">
              <textarea value={f.past_history} onChange={set("past_history")} />
            </Field>
            <Field label="Current medications">
              <textarea value={f.current_meds} onChange={set("current_meds")} />
            </Field>
            <Field label="Address">
              <input value={f.address} onChange={set("address")} />
            </Field>
            <div className="pair">
              <Field label="Emergency contact"><input value={f.emergency_contact} onChange={set("emergency_contact")} /></Field>
              <Field label="Occupation"><input value={f.occupation} onChange={set("occupation")} /></Field>
            </div>
            <Field label="Referred by"><input value={f.referred_by} onChange={set("referred_by")} /></Field>
          </>
        )}

        <Problem>{error}</Problem>
        <button className="btn" disabled={busy}>Save patient</button>
      </form>
    </Dialog>
  );
}

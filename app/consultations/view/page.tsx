"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PrintToolbar } from "@/components/PrintToolbar";
import { useMe } from "@/components/Shell";
import { Loaded } from "@/components/ui";
import { type Consultation, db, must, type Prescription } from "@/lib/db";
import { date, genderName, rxTimingName, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function ConsultationViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const { clinic } = useMe();

  const data = useLoad(async () => {
    const [consult, rxList] = await Promise.all([
      must(
        db
          .from("consultations")
          .select("*, patients(id, name, phone, place, op_number, birth_year, gender, blood_group, prakruthi, vata_pct, pitta_pct, kapha_pct, allergies, chronic_conditions, past_history, current_meds), staff(name)")
          .eq("id", id)
          .single(),
      ) as Promise<Consultation>,
      must(
        db
          .from("prescriptions")
          .select("*, prescription_lines(*)")
          .eq("consultation_id", id)
          .order("position", { referencedTable: "prescription_lines" }),
      ) as Promise<Prescription[]>,
    ]);
    return { consult, rx: rxList[0] ?? null };
  }, id);

  return (
    <Loaded from={data}>
      {({ consult: c, rx }) => {
        const age = c.patients?.birth_year ? Number(today().slice(0, 4)) - c.patients.birth_year : null;
        const vitals = [
          c.bp && `BP ${c.bp}`,
          c.pulse && `Pulse ${c.pulse}/min`,
          c.temp && `Temp ${c.temp}°F`,
          c.weight_kg && `Wt ${c.weight_kg} kg`,
          c.height_cm && `Ht ${c.height_cm} cm`,
          c.spo2 && `SpO2 ${c.spo2}%`,
          c.pain_score != null && `Pain ${c.pain_score}/10`,
        ].filter(Boolean);
        const ashta = [
          ["Nadi", c.nadi],
          ["Mutra", c.mutra],
          ["Mala", c.mala],
          ["Jihwa", c.jihwa],
          ["Shabda", c.shabda],
          ["Sparsha", c.sparsha],
          ["Drik", c.drik],
          ["Akriti", c.akriti],
        ].filter(([, v]) => v);
        const doshaPct =
          (c.patients?.vata_pct ?? 0) + (c.patients?.pitta_pct ?? 0) + (c.patients?.kapha_pct ?? 0) > 0
            ? `V:${c.patients?.vata_pct ?? 0}% P:${c.patients?.pitta_pct ?? 0}% K:${c.patients?.kapha_pct ?? 0}%`
            : "";
        const background = [
          c.patients?.chronic_conditions && `Chronic: ${c.patients.chronic_conditions}`,
          c.patients?.current_meds && `Current meds: ${c.patients.current_meds}`,
          c.patients?.past_history && `Past history: ${c.patients.past_history}`,
        ].filter(Boolean);

        return (
          <>
            <PrintToolbar title={`Consultation ${c.patients?.name ?? ""} ${c.consult_date}`} defaultSize="a4" />
            <div className="actions no-print">
              <Link className="btn line" href={`/consultations/edit/?id=${c.id}`}>Edit consultation</Link>
              {rx ? (
                <Link className="btn line" href={`/prescriptions/view/?id=${rx.id}`}>Open Rx / Bill</Link>
              ) : (
                <Link className="btn line" href={`/prescriptions/new/?patient=${c.patient_id}&consultation=${c.id}`}>Write Rx</Link>
              )}
              <Link className="btn line" href={`/patients/compare/?id=${c.patient_id}`}>Compare progress</Link>
              <Link className="btn line" href={`/patients/view/?id=${c.patient_id}`}>Patient case sheet</Link>
              <Link className="btn line" href={`/bills/new/?patient=${c.patient_id}`}>New bill</Link>
            </div>

            <article className="sheet">
              <header>
                <img src="/logo-small.webp" alt="" width={62} height={84} />
                <div>
                  <h1>{clinic.name}</h1>
                  <p className="soft">{clinic.address}<br />{[clinic.phone, clinic.email].filter(Boolean).join(" · ")}</p>
                </div>
              </header>

              <div className="meta">
                <p>
                  <small>Patient</small><br />
                  <b>{c.patients?.name}</b>
                  {c.patients?.op_number && <> ({c.patients.op_number})</>}
                  <br />
                  {[
                    age !== null && `${age} yrs`,
                    genderName(c.patients?.gender),
                    c.patients?.blood_group && `Blood ${c.patients.blood_group}`,
                    c.patients?.phone,
                    c.patients?.place,
                    c.patients?.prakruthi && `Prakruthi: ${c.patients.prakruthi}`,
                    doshaPct,
                  ].filter(Boolean).join(" · ")}
                </p>
                <p style={{ textAlign: "right" }}>
                  <small>Consultation</small><br />
                  <b>{date(c.consult_date)}</b><br />
                  {c.staff?.name}
                  {c.follow_up_date && <><br />Follow-up: {date(c.follow_up_date)}</>}
                </p>
              </div>

              {c.patients?.allergies && <p className="allergy">Allergies: {c.patients.allergies}</p>}

              {background.length > 0 && (
                <section>
                  {c.patients?.chronic_conditions && <p><b>Chronic conditions:</b> {c.patients.chronic_conditions}</p>}
                  {c.patients?.current_meds && <p><b>Current medications:</b> {c.patients.current_meds}</p>}
                  {c.patients?.past_history && <p><b>Past history:</b> {c.patients.past_history}</p>}
                </section>
              )}

              {(c.chief_complaints || c.history) && (
                <section>
                  {c.chief_complaints && <p><b>Chief complaints:</b> {c.chief_complaints}</p>}
                  {c.history && <p><b>History:</b> {c.history}</p>}
                </section>
              )}

              {vitals.length > 0 && <p><b>Vitals:</b> {vitals.join(" · ")}</p>}

              {ashta.length > 0 && (
                <section>
                  <h3>Ashtavidha Pariksha</h3>
                  <dl className="note-grid">
                    {ashta.map(([label, val]) => (
                      <div key={label}><dt>{label}</dt><dd>{val}</dd></div>
                    ))}
                  </dl>
                </section>
              )}

              {(c.dosha_state || c.diagnosis || c.clinical_notes) && (
                <section>
                  {c.dosha_state && <p><b>Dosha / Vikruthi:</b> {c.dosha_state}</p>}
                  {c.diagnosis && <p><b>Nidana / Diagnosis:</b> {c.diagnosis}</p>}
                  {c.clinical_notes && <p><b>Notes:</b> {c.clinical_notes}</p>}
                </section>
              )}

              {(c.pathya || c.apathya) && (
                <section className="pair">
                  {c.pathya && <div><b>Pathya (follow)</b><p>{c.pathya}</p></div>}
                  {c.apathya && <div><b>Apathya (avoid)</b><p>{c.apathya}</p></div>}
                </section>
              )}

              {rx && (rx.prescription_lines?.length ?? 0) > 0 && (
                <section>
                  <h3 className="rx-symbol">℞</h3>
                  <table>
                    <thead><tr><th>Medicine</th><th>Dosage</th><th>Timing &amp; Anupana</th><th>Days</th></tr></thead>
                    <tbody>
                      {rx.prescription_lines?.map((l) => (
                        <tr key={l.id}>
                          <td><b>{l.medicine_name}</b>{l.instructions && <><br /><small className="soft">{l.instructions}</small></>}</td>
                          <td>{l.dosage || "—"}</td>
                          <td>{[rxTimingName(l.timing), l.anupana && `with ${l.anupana}`].filter(Boolean).join(" ") || "—"}</td>
                          <td>{l.duration_days ? `${l.duration_days} d` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rx.notes && <p className="soft">{rx.notes}</p>}
                </section>
              )}
            </article>
          </>
        );
      }}
    </Loaded>
  );
}

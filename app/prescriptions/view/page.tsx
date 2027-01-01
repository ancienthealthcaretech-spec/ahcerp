"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PrintToolbar } from "@/components/PrintToolbar";
import { useMe } from "@/components/Shell";
import { Loaded } from "@/components/ui";
import { db, must, type Prescription } from "@/lib/db";
import { date, genderName, rxTimingName, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function PrescriptionViewPage() {
  const id = useSearchParams().get("id") ?? "";
  const { clinic } = useMe();

  const rx = useLoad<Prescription>(
    () =>
      must(
        db
          .from("prescriptions")
          .select("*, patients(id, name, phone, op_number, birth_year, gender, prakruthi, allergies), staff(name), prescription_lines(*)")
          .order("position", { referencedTable: "prescription_lines" })
          .eq("id", id)
          .single(),
      ),
    id,
  );

  const print = (p: Prescription) => {
    const title = document.title;
    document.title = `Rx ${p.patients?.name ?? ""} ${p.rx_date}`;
    window.print();
    document.title = title;
  };

  return (
    <Loaded from={rx}>
      {(p) => {
        const age = p.patients?.birth_year ? Number(today().slice(0, 4)) - p.patients.birth_year : null;
        const hasCatalogMeds = p.prescription_lines?.some((l) => l.item_id);
        return (
          <>
            <PrintToolbar title={`Rx ${p.patients?.name ?? ""} ${p.rx_date}`} defaultSize="a5" />
            <div className="actions no-print">
              {hasCatalogMeds && (
                <Link className="btn line" href={`/bills/new/?patient=${p.patient_id}&rx=${p.id}`}>Create bill from Rx</Link>
              )}
              {p.consultation_id && (
                <Link className="btn line" href={`/consultations/view/?id=${p.consultation_id}`}>View consultation</Link>
              )}
              <Link className="btn line" href={`/patients/view/?id=${p.patient_id}`}>Patient case sheet</Link>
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
                  <b>{p.patients?.name}</b>
                  {p.patients?.op_number && <> ({p.patients.op_number})</>}
                  <br />
                  {[age !== null && `${age} yrs`, genderName(p.patients?.gender), p.patients?.prakruthi && `Prakruthi: ${p.patients.prakruthi}`].filter(Boolean).join(" · ")}
                </p>
                <p style={{ textAlign: "right" }}>
                  <small>Prescription</small><br />
                  <b>{date(p.rx_date)}</b><br />
                  {p.staff?.name}
                </p>
              </div>

              {p.patients?.allergies && <p className="allergy">Allergies: {p.patients.allergies}</p>}

              <p className="rx-symbol">℞</p>
              <table>
                <thead><tr><th>Medicine</th><th>Dosage</th><th>Timing &amp; Anupana</th><th>Days / Qty</th></tr></thead>
                <tbody>
                  {p.prescription_lines?.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <b>{l.medicine_name}</b>
                        {l.instructions && <><br /><small className="soft">{l.instructions}</small></>}
                      </td>
                      <td>{l.dosage || "—"}</td>
                      <td>{[rxTimingName(l.timing), l.anupana && `with ${l.anupana}`].filter(Boolean).join(" ") || "—"}</td>
                      <td>
                        {l.duration_days ? `${l.duration_days} days` : ""}
                        {l.duration_days && l.qty ? " · " : ""}
                        {l.qty}{l.unit ? ` ${l.unit}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {p.notes && <p><b>Advice:</b> {p.notes}</p>}
              <p className="soft" style={{ justifySelf: "end", paddingTop: 28 }}>
                {p.staff?.name}
              </p>
            </article>
          </>
        );
      }}
    </Loaded>
  );
}

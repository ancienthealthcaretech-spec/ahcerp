"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PrintToolbar } from "@/components/PrintToolbar";
import { Head, Loaded } from "@/components/ui";
import { type Consultation, db, must, type Patient } from "@/lib/db";
import { date } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

const rows: { label: string; group?: string; get: (c: Consultation) => string }[] = [
  { label: "Chief complaints", group: "Summary", get: (c) => c.chief_complaints || "—" },
  { label: "Diagnosis (Nidana)", get: (c) => c.diagnosis || "—" },
  { label: "Dosha / Vikruthi", get: (c) => c.dosha_state || "—" },
  { label: "Pain score (0–10)", group: "Vitals & progress", get: (c) => (c.pain_score != null ? `${c.pain_score} / 10` : "—") },
  { label: "Weight (kg)", get: (c) => (c.weight_kg != null ? `${c.weight_kg} kg` : "—") },
  { label: "BP (mmHg)", get: (c) => c.bp || "—" },
  { label: "Pulse (/min)", get: (c) => c.pulse || "—" },
  { label: "Temp (°F)", get: (c) => c.temp || "—" },
  { label: "SpO2 (%)", get: (c) => c.spo2 || "—" },
  { label: "Nadi (Pulse)", group: "Ashtavidha Pariksha", get: (c) => c.nadi || "—" },
  { label: "Mutra (Urine)", get: (c) => c.mutra || "—" },
  { label: "Mala (Bowel)", get: (c) => c.mala || "—" },
  { label: "Jihwa (Tongue)", get: (c) => c.jihwa || "—" },
  { label: "Shabda (Voice)", get: (c) => c.shabda || "—" },
  { label: "Sparsha (Skin)", get: (c) => c.sparsha || "—" },
  { label: "Drik (Eyes)", get: (c) => c.drik || "—" },
  { label: "Akriti (Build)", get: (c) => c.akriti || "—" },
  { label: "Pathya (follow)", group: "Advice", get: (c) => c.pathya || "—" },
  { label: "Apathya (avoid)", get: (c) => c.apathya || "—" },
  { label: "Follow-up date", get: (c) => (c.follow_up_date ? date(c.follow_up_date) : "—") },
];

export default function PatientComparePage() {
  const id = useSearchParams().get("id") ?? "";
  const data = useLoad(async () => {
    const [patient, consultations] = await Promise.all([
      must(db.from("patients").select("*").eq("id", id).single()) as Promise<Patient>,
      must(
        db
          .from("consultations")
          .select("*, staff(name)")
          .eq("patient_id", id)
          .order("consult_date", { ascending: true })
          .order("created_at", { ascending: true }),
      ) as Promise<Consultation[]>,
    ]);
    return { patient, consultations };
  }, id);

  return (
    <Loaded from={data}>
      {({ patient: p, consultations }) => (
        <>
          <nav className="crumb" aria-label="Breadcrumb">
            <Link href="/patients/">Patients</Link> /{" "}
            <Link href={`/patients/view/?id=${p.id}&tab=consultations`}>{p.name}</Link> /{" "}
            <span>Follow-up comparison</span>
          </nav>
          <Head title={`Progress comparison · ${p.name}`}>
            <Link className="btn no-print" href={`/consultations/new/?patient=${p.id}`}>New consultation</Link>
          </Head>
          <PrintToolbar title={`Progress Comparison ${p.name}`} allowLetterhead={false} defaultSize="a4" />
          <p className="soft">
            {[p.op_number, p.prakruthi && `Prakruthi: ${p.prakruthi}`, `${consultations.length} visit${consultations.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
          </p>

          {consultations.length < 2 ? (
            <section className="card">
              <h2>Not enough visits to compare yet</h2>
              <p className="soft">Record at least two consultations to compare pain scores, vitals, and Ashtavidha Pariksha side-by-side.</p>
            </section>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ minWidth: 160 }}>Parameter</th>
                    {consultations.map((c, idx) => (
                      <th key={c.id} style={{ minWidth: 155 }}>
                        <Link className="row-link" href={`/consultations/view/?id=${c.id}`}>
                          Visit {idx + 1} · {date(c.consult_date)}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label}>
                      <td>
                        {r.group && <small style={{ display: "block", textTransform: "uppercase", letterSpacing: "0.04em", fontSize: 11, fontWeight: 700, color: "var(--green)" }}>{r.group}</small>}
                        <b>{r.label}</b>
                      </td>
                      {consultations.map((c, idx) => {
                        const val = r.get(c);
                        const prev = idx > 0 ? r.get(consultations[idx - 1]) : val;
                        const changed = idx > 0 && val !== "—" && prev !== "—" && val !== prev;
                        return (
                          <td key={c.id} style={changed ? { background: "var(--gold-soft)" } : undefined}>
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Loaded>
  );
}

"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BillRows } from "@/components/BillRows";
import { useMe } from "@/components/Shell";
import { Head, Loaded } from "@/components/ui";
import {
  type BillRow,
  billRow,
  type Consultation,
  db,
  must,
  type Patient,
  type Prescription,
  type TreatmentPlan,
} from "@/lib/db";
import { date, genderName, money, planStatusName, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

type Tab = "profile" | "consultations" | "prescriptions" | "therapies" | "bills";

export default function PatientPage() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const initialTab = (params.get("tab") as Tab | null) ?? "profile";
  const { can } = useMe();
  const [tab, setTab] = useState<Tab>(initialTab);

  const page = useLoad(async () => {
    const [patient, bills, consultations, prescriptions, plans] = await Promise.all([
      must(db.from("patients").select("*").eq("id", id).single()) as Promise<Patient>,
      must(db.from("bills").select(billRow).eq("patient_id", id).order("bill_date", { ascending: false }).order("created_at", { ascending: false })) as Promise<BillRow[]>,
      can("clinical")
        ? (must(db.from("consultations").select("*, staff(name)").eq("patient_id", id).order("consult_date", { ascending: false }).order("created_at", { ascending: false })) as Promise<Consultation[]>)
        : Promise.resolve([]),
      can("clinical")
        ? (must(db.from("prescriptions").select("*, staff(name), prescription_lines(id, medicine_name)").eq("patient_id", id).order("rx_date", { ascending: false }).order("created_at", { ascending: false })) as Promise<Prescription[]>)
        : Promise.resolve([]),
      can("appointments") || can("clinical")
        ? (must(db.from("treatment_plans").select("*, therapy_sessions(*)").eq("patient_id", id).order("start_date", { ascending: false }).order("created_at", { ascending: false })) as Promise<TreatmentPlan[]>)
        : Promise.resolve([]),
    ]);
    return { patient, bills, consultations, prescriptions, plans };
  }, `${id}|${can("clinical")}`);

  return (
    <Loaded from={page}>
      {({ patient: p, bills, consultations, prescriptions, plans }) => {
        const due = bills.reduce((n, b) => n + b.due, 0);
        const age = p.birth_year ? Number(today().slice(0, 4)) - p.birth_year : null;
        const doshaSum = (p.vata_pct ?? 0) + (p.pitta_pct ?? 0) + (p.kapha_pct ?? 0);
        return (
          <>
            <nav className="crumb" aria-label="Breadcrumb">
              <Link href="/patients/">Patients</Link> / <span>{p.name}</span>
            </nav>
            <Head title={p.name}>
              {can("clinical") && <Link className="btn" href={`/consultations/new/?patient=${p.id}`}>New consultation</Link>}
              {can("appointments") && <Link className="btn line" href={`/appointments/new/?patient=${p.id}`}>Book visit</Link>}
              <Link className="btn line" href={`/bills/new/?patient=${p.id}`}>New bill</Link>
              <Link className="btn line" href={`/patients/edit/?id=${p.id}`}>Edit</Link>
            </Head>

            <p className="soft">
              {[
                p.op_number,
                age !== null && `Age ${age}`,
                genderName(p.gender),
                p.blood_group && `Blood ${p.blood_group}`,
                p.phone,
                p.place,
                p.prakruthi && `Prakruthi: ${p.prakruthi}`,
              ].filter(Boolean).join(" · ")}
            </p>

            {p.allergies && <p className="allergy">Allergies: {p.allergies}</p>}
            {due > 0 && <p className="problem">{money(due)} is due from this patient.</p>}

            <div className="tabs" role="tablist" aria-label="Patient record sections">
              <button type="button" role="tab" aria-pressed={tab === "profile"} onClick={() => setTab("profile")}>Profile</button>
              {can("clinical") && (
                <>
                  <button type="button" role="tab" aria-pressed={tab === "consultations"} onClick={() => setTab("consultations")}>
                    Consultations ({consultations.length})
                  </button>
                  <button type="button" role="tab" aria-pressed={tab === "prescriptions"} onClick={() => setTab("prescriptions")}>
                    Prescriptions ({prescriptions.length})
                  </button>
                </>
              )}
              {(can("appointments") || can("clinical")) && (
                <button type="button" role="tab" aria-pressed={tab === "therapies"} onClick={() => setTab("therapies")}>
                  Therapies ({plans.length})
                </button>
              )}
              <button type="button" role="tab" aria-pressed={tab === "bills"} onClick={() => setTab("bills")}>
                Bills ({bills.length})
              </button>
            </div>

            {tab === "profile" && (
              <section className="card">
                <div className="head">
                  <h2>Ayurvedic &amp; clinical profile</h2>
                  <Link className="quiet" href={`/patients/edit/?id=${p.id}`}>Edit profile</Link>
                </div>
                {doshaSum > 0 && (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div className="dosha-bar" aria-label="Dosha constitution">
                      <span className="dosha-v" style={{ width: `${((p.vata_pct ?? 0) / doshaSum) * 100}%` }} />
                      <span className="dosha-p" style={{ width: `${((p.pitta_pct ?? 0) / doshaSum) * 100}%` }} />
                      <span className="dosha-k" style={{ width: `${((p.kapha_pct ?? 0) / doshaSum) * 100}%` }} />
                    </div>
                    <small className="soft">
                      Vata {p.vata_pct ?? 0}% · Pitta {p.pitta_pct ?? 0}% · Kapha {p.kapha_pct ?? 0}%
                    </small>
                  </div>
                )}
                <dl className="note-grid">
                  <div><dt>OP number</dt><dd>{p.op_number || "—"}</dd></div>
                  <div><dt>Phone</dt><dd>{p.phone || "—"}</dd></div>
                  <div><dt>Age / Gender</dt><dd>{[age !== null && `${age} yrs`, genderName(p.gender)].filter(Boolean).join(" · ") || "—"}</dd></div>
                  <div><dt>Blood group</dt><dd>{p.blood_group || "—"}</dd></div>
                  <div><dt>Place</dt><dd>{p.place || "—"}</dd></div>
                  <div><dt>Prakruthi</dt><dd>{p.prakruthi || "Not assessed"}</dd></div>
                  <div><dt>Allergies</dt><dd>{p.allergies || "None recorded"}</dd></div>
                  <div><dt>Chronic conditions</dt><dd>{p.chronic_conditions || "None recorded"}</dd></div>
                  <div><dt>Current medications</dt><dd>{p.current_meds || "None recorded"}</dd></div>
                  <div><dt>Past history</dt><dd>{p.past_history || "None recorded"}</dd></div>
                  <div><dt>Emergency contact</dt><dd>{p.emergency_contact || "—"}</dd></div>
                  <div><dt>Occupation</dt><dd>{p.occupation || "—"}</dd></div>
                  <div><dt>Referred by</dt><dd>{p.referred_by || "—"}</dd></div>
                  <div><dt>Address</dt><dd>{p.address || "—"}</dd></div>
                </dl>
              </section>
            )}

            {tab === "consultations" && can("clinical") && (
              <section>
                <div className="head">
                  <h2>Consultations</h2>
                  <div className="actions">
                    {consultations.length >= 2 && (
                      <Link className="btn line small" href={`/patients/compare/?id=${p.id}`}>Compare visits</Link>
                    )}
                    <Link className="btn small" href={`/consultations/new/?patient=${p.id}`}>New consultation</Link>
                  </div>
                </div>
                {consultations.length ? (
                  <div className="card">
                    <ul className="rows">
                      {consultations.map((c) => (
                        <li key={c.id}>
                          <Link className="fill" href={`/consultations/view/?id=${c.id}`}>
                            <span>
                              <b>{c.diagnosis || c.chief_complaints || "Consultation"}</b>
                              <small>
                                {[
                                  date(c.consult_date),
                                  c.dosha_state,
                                  c.bp && `BP ${c.bp}`,
                                  c.weight_kg && `${c.weight_kg} kg`,
                                  c.pain_score != null && `Pain ${c.pain_score}/10`,
                                  c.follow_up_date && `Follow-up: ${date(c.follow_up_date)}`,
                                  c.staff?.name,
                                ].filter(Boolean).join(" · ")}
                              </small>
                            </span>
                            <span className="badge muted">View</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : <p className="empty">No consultations recorded yet.</p>}
              </section>
            )}

            {tab === "prescriptions" && can("clinical") && (
              <section>
                <div className="head">
                  <h2>Prescriptions (Rx)</h2>
                  <Link className="btn small" href={`/prescriptions/new/?patient=${p.id}`}>New prescription</Link>
                </div>
                {prescriptions.length ? (
                  <div className="card">
                    <ul className="rows">
                      {prescriptions.map((rx) => (
                        <li key={rx.id}>
                          <Link className="fill" href={`/prescriptions/view/?id=${rx.id}`}>
                            <span>
                              <b>{date(rx.rx_date)} · {rx.prescription_lines?.length ?? 0} medicine{(rx.prescription_lines?.length ?? 0) === 1 ? "" : "s"}</b>
                              <small>{rx.prescription_lines?.map((l) => l.medicine_name).slice(0, 3).join(", ")}</small>
                            </span>
                            <span className="badge green">View Rx</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : <p className="empty">No prescriptions yet.</p>}
              </section>
            )}

            {tab === "therapies" && (can("appointments") || can("clinical")) && (
              <section>
                <div className="head">
                  <h2>Panchakarma &amp; therapy plans</h2>
                  {can("clinical") && <Link className="btn small" href={`/therapies/new/?patient=${p.id}`}>New therapy plan</Link>}
                </div>
                {plans.length ? (
                  <div style={{ display: "grid", gap: 14 }}>
                    {plans.map((pl) => {
                      const sessions = [...(pl.therapy_sessions ?? [])].sort((a, b) => a.session_no - b.session_no);
                      const doneCount = sessions.filter((s) => s.status === "done").length;
                      const pct = pl.total_sessions ? Math.round((doneCount / pl.total_sessions) * 100) : 0;
                      return (
                        <article key={pl.id} className="card">
                          <div className="head">
                            <div>
                              <Link href={`/therapies/view/?id=${pl.id}`} style={{ textDecoration: "none" }}>
                                <h3>{pl.therapy_name}</h3>
                              </Link>
                              <small className="soft">
                                {[
                                  `${doneCount}/${pl.total_sessions} done (${pct}%)`,
                                  `Started ${date(pl.start_date)}`,
                                  pl.therapist && `Therapist: ${pl.therapist}`,
                                  pl.room && `Room: ${pl.room}`,
                                ].filter(Boolean).join(" · ")}
                              </small>
                            </div>
                            <div className="actions">
                              <span className={pl.status === "active" ? "badge gold" : pl.status === "completed" ? "badge green" : "badge muted"}>
                                {planStatusName(pl.status)}
                              </span>
                              <Link className="btn line small" href={`/therapies/view/?id=${pl.id}`}>Manage</Link>
                              {pl.service_id && (
                                <Link className="quiet" href={`/bills/new/?patient=${p.id}&plan=${pl.id}`}>Bill course</Link>
                              )}
                            </div>
                          </div>
                          <div className="progress"><span style={{ width: `${pct}%` }} /></div>
                          <div className="session-grid">
                            {sessions.map((s) => (
                              <Link
                                key={s.id}
                                className={`session-chip ${s.status}`}
                                href={`/therapies/session/?id=${s.id}`}
                                title={`Day ${s.session_no} · ${date(s.session_date)} (${s.status})`}
                              >
                                D{s.session_no}
                              </Link>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : <p className="empty">No therapy plans yet.</p>}
              </section>
            )}

            {tab === "bills" && (
              <section className="card">
                <h2>Bills</h2>
                <BillRows bills={bills} empty="No bills yet." />
              </section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

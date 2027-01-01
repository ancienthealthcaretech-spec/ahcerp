"use client";
import Link from "next/link";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Head, Loaded } from "@/components/ui";
import { db, must, type SessionStatus, type TherapySession, type TreatmentPlan } from "@/lib/db";
import { date, planStatusName, today, uuid } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { enqueueOffline, isNetworkError } from "@/lib/offline";

export default function TherapiesPage() {
  const { can } = useMe();
  const now = today();
  const [tab, setTab] = useState<"today" | "plans">("today");

  const data = useLoad(async () => {
    const [sessions, plans] = await Promise.all([
      must(
        db
          .from("therapy_sessions")
          .select("*, treatment_plans!inner(id, therapy_name, total_sessions, room, patient_id, status, patients(id, name, op_number))")
          .eq("session_date", now)
          .eq("treatment_plans.status", "active")
          .order("session_no"),
      ) as Promise<TherapySession[]>,
      must(
        db
          .from("treatment_plans")
          .select("*, patients(id, name, phone, op_number), therapy_sessions(*)")
          .in("status", ["active", "paused"])
          .order("start_date", { ascending: false }),
      ) as Promise<TreatmentPlan[]>,
    ]);
    return { sessions, plans };
  });

  const [notice, setNotice] = useState("");
  const mark = async (s: TherapySession, status: SessionStatus) => {
    setNotice("");
    const args = { p_session: s.id, p_status: status, p_observation: null, p_oils: null };
    const queueIt = async () => {
      await enqueueOffline({
        id: uuid(),
        kind: "rpc",
        rpc: "update_session_status",
        args,
        label: `Therapy D${s.session_no} (${s.treatment_plans?.patients?.name ?? "Patient"}) → ${status}`,
      });
      setNotice(`Saved offline: Day ${s.session_no} marked ${status}. It will sync once online.`);
    };
    if (!navigator.onLine) {
      await queueIt();
      return;
    }
    try {
      await must(db.rpc("update_session_status", args));
      void data.reload();
    } catch (err) {
      if (isNetworkError(err)) await queueIt();
      else setNotice(err instanceof Error ? err.message : "Could not update session.");
    }
  };

  return (
    <>
      <Head title="Panchakarma &amp; therapies">
        {can("clinical") && <Link className="btn" href="/therapies/new/">New therapy plan</Link>}
      </Head>

      <div className="tabs" role="group" aria-label="Therapy views">
        <button type="button" aria-pressed={tab === "today"} onClick={() => setTab("today")}>Today’s sessions</button>
        <button type="button" aria-pressed={tab === "plans"} onClick={() => setTab("plans")}>Active plans</button>
      </div>

      {notice && <p className="soft" role="status">{notice}</p>}

      <Loaded from={data}>
        {({ sessions, plans }) =>
          tab === "today" ? (
            sessions.length ? (
              <div className="table-wrap" role="region" aria-label="Today's therapy sessions" tabIndex={0}>
                <table className="data-table stack">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Patient</th>
                      <th>Therapy</th>
                      <th>Therapist / Room</th>
                      <th>Status</th>
                      <th className="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td data-label="Day"><span className="token therapy">D{s.session_no}</span></td>
                        <td className="cell-main">
                          <Link className="row-link" href={`/patients/view/?id=${s.treatment_plans?.patient_id}&tab=therapies`}>
                            {s.treatment_plans?.patients?.name ?? "Patient"}
                          </Link>
                          <small style={{ display: "block" }}>{s.treatment_plans?.patients?.op_number}</small>
                        </td>
                        <td data-label="Therapy">
                          <span>
                            <Link className="row-link" href={`/therapies/view/?id=${s.plan_id}`}>{s.treatment_plans?.therapy_name}</Link>
                            <small style={{ display: "block" }}>Day {s.session_no} of {s.treatment_plans?.total_sessions}</small>
                          </span>
                        </td>
                        <td data-label="Therapist / Room">{[s.therapist, s.treatment_plans?.room].filter(Boolean).join(" · ") || "—"}</td>
                        <td data-label="Status">
                          <span className={s.status === "done" ? "badge green" : s.status === "missed" ? "badge red" : "badge gold"}>
                            {s.status === "done" ? "Done" : s.status === "missed" ? "Missed" : "Scheduled"}
                          </span>
                        </td>
                        <td className="num cell-actions">
                          <div className="actions" style={{ justifyContent: "flex-end" }}>
                            {s.status !== "done" && (
                              <button type="button" className="btn small" onClick={() => void mark(s, "done")}>Mark done</button>
                            )}
                            <Link className="quiet" href={`/therapies/session/?id=${s.id}`}>Log / Edit</Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="empty">No therapy sessions scheduled for {date(now)}.</p>
          ) : plans.length ? (
            <div style={{ display: "grid", gap: 14 }}>
              {plans.map((pl) => {
                const list = [...(pl.therapy_sessions ?? [])].sort((a, b) => a.session_no - b.session_no);
                const done = list.filter((x) => x.status === "done").length;
                const pct = pl.total_sessions ? Math.round((done / pl.total_sessions) * 100) : 0;
                return (
                  <article key={pl.id} className="card">
                    <div className="head">
                      <div>
                        <Link href={`/therapies/view/?id=${pl.id}`} style={{ textDecoration: "none" }}>
                          <h3>{pl.therapy_name} · {pl.patients?.name}</h3>
                        </Link>
                        <small className="soft">
                          {[
                            `${done}/${pl.total_sessions} completed (${pct}%)`,
                            pl.patients?.op_number,
                            `Started ${date(pl.start_date)}`,
                            pl.therapist && `Therapist: ${pl.therapist}`,
                            pl.room && `Room: ${pl.room}`,
                          ].filter(Boolean).join(" · ")}
                        </small>
                      </div>
                      <div className="actions">
                        <span className={pl.status === "active" ? "badge gold" : "badge muted"}>{planStatusName(pl.status)}</span>
                        <Link className="btn line small" href={`/therapies/view/?id=${pl.id}`}>Manage</Link>
                      </div>
                    </div>
                    <div className="progress"><span style={{ width: `${pct}%` }} /></div>
                    <div className="session-grid">
                      {list.map((s) => (
                        <Link key={s.id} className={`session-chip ${s.status}`} href={`/therapies/session/?id=${s.id}`} title={date(s.session_date)}>
                          D{s.session_no}
                        </Link>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <p className="empty">No active therapy plans.</p>
        }
      </Loaded>
    </>
  );
}

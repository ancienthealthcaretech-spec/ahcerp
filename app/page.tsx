"use client";
import Link from "next/link";
import { useMe } from "@/components/Shell";
import { Head, Loaded } from "@/components/ui";
import { type Appointment, db, must, type StockLevel, type TherapySession } from "@/lib/db";
import { apptKindName, apptStatusName, date, money, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { warning } from "@/lib/stock";

type Summary = {
  received: number; bills: number; due: number; due_bills: number;
  appointments_today: number; waiting_count: number; follow_ups_today: number;
  active_plans: number; sessions_today: number;
  alerts: StockLevel[];
};

const statusTone: Record<string, string> = {
  scheduled: "badge muted",
  checked_in: "badge gold",
  in_progress: "badge green",
  completed: "badge green",
  cancelled: "badge red",
  no_show: "badge red",
};

export default function Today() {
  const { staff, can } = useMe();
  const now = today();
  const data = useLoad(async () => {
    const [summary, queue, sessions] = await Promise.all([
      must(db.rpc("today_summary")) as Promise<Summary>,
      can("appointments")
        ? must(db.from("appointments")
            .select("*, patients(id, name, phone, op_number, prakruthi), items(id, name, minutes)")
            .eq("appt_date", now)
            .neq("status", "cancelled")
            .order("token_no")
            .limit(8)) as Promise<Appointment[]>
        : Promise.resolve([]),
      can("appointments")
        ? must(db.from("therapy_sessions")
            .select("*, treatment_plans!inner(id, therapy_name, total_sessions, room, patient_id, status, patients(id, name, op_number))")
            .eq("session_date", now)
            .eq("treatment_plans.status", "active")
            .order("session_no")
            .limit(8)) as Promise<TherapySession[]>
        : Promise.resolve([]),
    ]);
    return { summary, queue, sessions };
  });

  return (
    <>
      <Head title="Today">
        {can("appointments") && <Link className="btn line" href="/appointments/">Open queue</Link>}
        {can("clinical") && <Link className="btn line" href="/consultations/new/">New consultation</Link>}
        {can("bill") && <Link className="btn" href="/bills/new/">New bill</Link>}
      </Head>
      <p className="soft">{date(now)} · {staff.name}</p>
      <Loaded from={data}>
        {({ summary: s, queue, sessions }) => (
          <>
            {can("appointments") && (
              <dl className="figures">
                <div><dt>Appointments today</dt><dd><Link href="/appointments/">{s.appointments_today ?? 0}</Link></dd></div>
                <div className="gold-top"><dt>Waiting / in room</dt><dd>{s.waiting_count ?? 0}</dd></div>
                <div><dt>Therapy sessions today</dt><dd><Link href="/therapies/">{s.sessions_today ?? 0}</Link></dd></div>
                <div className="gold-top"><dt>Active therapy plans</dt><dd>{s.active_plans ?? 0}</dd></div>
              </dl>
            )}
            <dl className="figures">
              <div><dt>Received today</dt><dd>{money(s.received)}</dd></div>
              <div><dt>Bills today</dt><dd>{s.bills}</dd></div>
              <div className={s.due > 0 ? "red-top" : undefined}><dt>Balance due</dt><dd className={s.due > 0 ? "red" : undefined}>{money(s.due)}</dd></div>
              <div className="gold-top"><dt>Follow-ups today</dt><dd>{s.follow_ups_today ?? 0}</dd></div>
            </dl>
            <div className="two">
              {can("appointments") && (
                <section className="card">
                  <div className="head"><h2>OPD &amp; therapy queue</h2><Link className="quiet" href="/appointments/">View all</Link></div>
                  {queue.length ? (
                    <ul className="rows">
                      {queue.map((a) => (
                        <li key={a.id}>
                          <span className={a.kind === "therapy" ? "token therapy" : "token"}>{a.token_no}</span>
                          <Link className="fill" href={`/patients/view/?id=${a.patient_id}`}>
                            <span>
                              <b>{a.patients?.name ?? "Patient"}</b>
                              <small>
                                {[apptKindName(a.kind), a.appt_time, a.items?.name, a.patients?.op_number].filter(Boolean).join(" · ")}
                              </small>
                            </span>
                            <span className={statusTone[a.status] ?? "badge"}>{apptStatusName(a.status)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="empty">No appointments booked for today yet.</p>}
                </section>
              )}
              {can("appointments") && (
                <section className="card">
                  <div className="head"><h2>Today’s Panchakarma sessions</h2><Link className="quiet" href="/therapies/">View all</Link></div>
                  {sessions.length ? (
                    <ul className="rows">
                      {sessions.map((ts) => (
                        <li key={ts.id}>
                          <Link className="fill" href={`/patients/view/?id=${ts.treatment_plans?.patient_id}&tab=therapies`}>
                            <span>
                              <b>{ts.treatment_plans?.therapy_name} · Day {ts.session_no}/{ts.treatment_plans?.total_sessions}</b>
                              <small>{[ts.treatment_plans?.patients?.name, ts.therapist, ts.treatment_plans?.room].filter(Boolean).join(" · ")}</small>
                            </span>
                            <span className={ts.status === "done" ? "badge green" : ts.status === "missed" ? "badge red" : "badge gold"}>
                              {ts.status === "done" ? "Done" : ts.status === "missed" ? "Missed" : "Scheduled"}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="empty">No therapy sessions scheduled today.</p>}
                </section>
              )}
            </div>
            {can("stock") && (
              <section className="card">
                <div className="head"><h2>Medicines to check</h2><Link className="quiet" href="/stock/">Open stock</Link></div>
                {s.alerts.length ? (
                  <ul className="rows">{s.alerts.map((a) => <li key={a.id}><Link className="fill" href="/stock/"><span><b>{a.name}</b><small className="red">{warning(a)}</small></span></Link></li>)}</ul>
                ) : <p className="empty">Nothing is running low or close to expiry.</p>}
              </section>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

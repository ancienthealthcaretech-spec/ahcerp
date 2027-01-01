"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMe } from "@/components/Shell";
import { Head, Loaded } from "@/components/ui";
import { type Appointment, type AppointmentStatus, db, must } from "@/lib/db";
import { addDays, apptKindName, apptStatusName, date, today, uuid } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { enqueueOffline, isNetworkError } from "@/lib/offline";

const statusBadge: Record<AppointmentStatus, string> = {
  scheduled: "badge muted",
  checked_in: "badge gold",
  in_progress: "badge green",
  completed: "badge green",
  cancelled: "badge red",
  no_show: "badge red",
};

type Filter = "active" | "all" | "consultation" | "therapy" | "completed";

export default function AppointmentsPage() {
  const { can } = useMe();
  const params = useSearchParams();
  const [day, setDay] = useState(params.get("date") || today());
  const [filter, setFilter] = useState<Filter>("active");

  const list = useLoad<Appointment[]>(
    () =>
      must(
        db
          .from("appointments")
          .select("*, patients(id, name, phone, op_number, prakruthi), items(id, name, minutes)")
          .eq("appt_date", day)
          .order("token_no"),
      ),
    day,
  );

  const [notice, setNotice] = useState("");
  const setStatus = async (a: Appointment, status: AppointmentStatus) => {
    setNotice("");
    const queueIt = async () => {
      await enqueueOffline({
        id: uuid(),
        kind: "update",
        table: "appointments",
        match: { id: a.id },
        values: { status },
        label: `Queue token #${a.token_no} (${a.patients?.name ?? "Patient"}) → ${apptStatusName(status)}`,
      });
      setNotice(`Saved offline: token #${a.token_no} marked ${apptStatusName(status)}. It will sync once online.`);
    };
    if (!navigator.onLine) {
      await queueIt();
      return;
    }
    try {
      await must(db.from("appointments").update({ status }).eq("id", a.id));
      void list.reload();
    } catch (err) {
      if (isNetworkError(err)) await queueIt();
      else setNotice(err instanceof Error ? err.message : "Could not update status.");
    }
  };

  return (
    <>
      <Head title="Queue &amp; appointments">
        <Link className="btn" href={`/appointments/new/?date=${day}`}>Book appointment</Link>
      </Head>

      <div className="toolbar">
        <div className="actions">
          <button type="button" className="btn line small" onClick={() => setDay(addDays(day, -1))}>← Prev</button>
          <input
            type="date"
            aria-label="Appointment date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            style={{ minHeight: 44, padding: "6px 12px", border: "1px solid #bfb8aa", borderRadius: 10, background: "#fff", font: "inherit" }}
          />
          <button type="button" className="btn line small" onClick={() => setDay(today())}>Today</button>
          <button type="button" className="btn line small" onClick={() => setDay(addDays(day, 1))}>Next →</button>
        </div>
        <small className="soft">{date(day)}</small>
      </div>

      <div className="tabs" role="group" aria-label="Filter queue">
        {([
          ["active", "Active queue"],
          ["consultation", "Consultations"],
          ["therapy", "Therapies"],
          ["completed", "Completed"],
          ["all", "All"],
        ] as [Filter, string][]).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>

      {notice && <p className="soft" role="status">{notice}</p>}

      <Loaded from={list}>
        {(rows) => {
          const shown = rows.filter((a) => {
            if (filter === "active") return !["completed", "cancelled", "no_show"].includes(a.status);
            if (filter === "consultation") return a.kind === "consultation" || a.kind === "follow_up" || a.kind === "online";
            if (filter === "therapy") return a.kind === "therapy";
            if (filter === "completed") return a.status === "completed";
            return true;
          });
          if (!shown.length) return <p className="empty">No appointments in this view for {date(day)}.</p>;
          return (
            <div className="table-wrap" role="region" aria-label="Appointment queue" tabIndex={0}>
              <table className="data-table stack">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Patient</th>
                    <th>Visit</th>
                    <th>Slot / Room</th>
                    <th>Status</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => (
                    <tr key={a.id}>
                      <td data-label="Token"><span className={a.kind === "therapy" ? "token therapy" : "token"}>{a.token_no}</span></td>
                      <td className="cell-main">
                        <Link className="row-link" href={`/patients/view/?id=${a.patient_id}`}>{a.patients?.name ?? "Patient"}</Link>
                        <small style={{ display: "block" }}>
                          {[a.patients?.op_number, a.patients?.prakruthi].filter(Boolean).join(" · ")}
                        </small>
                      </td>
                      <td data-label="Visit">
                        <span>
                          {apptKindName(a.kind)}
                          {a.items?.name && <small style={{ display: "block" }}>{a.items.name}</small>}
                        </span>
                      </td>
                      <td data-label="Slot / Room">
                        <span>
                          {a.appt_time || "Walk-in"}
                          {(a.room || a.therapist) && (
                            <small style={{ display: "block" }}>{[a.room, a.therapist].filter(Boolean).join(" · ")}</small>
                          )}
                        </span>
                      </td>
                      <td data-label="Status"><span className={statusBadge[a.status]}>{apptStatusName(a.status)}</span></td>
                      <td className="num cell-actions">
                        <div className="actions" style={{ justifyContent: "flex-end" }}>
                          {a.status === "scheduled" && (
                            <button type="button" className="btn small" onClick={() => void setStatus(a, "checked_in")}>Check in</button>
                          )}
                          {a.status === "checked_in" && (
                            <button type="button" className="btn small" onClick={() => void setStatus(a, "in_progress")}>Start</button>
                          )}
                          {a.status === "in_progress" && (
                            <button type="button" className="btn small" onClick={() => void setStatus(a, "completed")}>Done</button>
                          )}
                          {can("clinical") && a.kind !== "therapy" && a.status !== "cancelled" && (
                            <Link className="btn line small" href={`/consultations/new/?patient=${a.patient_id}&appt=${a.id}`}>Consult</Link>
                          )}
                          <Link className="quiet" href={`/appointments/edit/?id=${a.id}`}>Edit</Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

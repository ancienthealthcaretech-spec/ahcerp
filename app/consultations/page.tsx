"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { type Consultation, db, must } from "@/lib/db";
import { date, today } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function ConsultationsPage() {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<"all" | "follow_up">("all");
  const now = today();

  const list = useLoad<Consultation[]>(() =>
    must(
      db
        .from("consultations")
        .select("*, patients(id, name, phone, op_number, birth_year, gender, prakruthi, allergies), staff(name)")
        .order("consult_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80),
    ),
  );

  return (
    <>
      <Head title="Consultations">
        <Link className="btn" href="/consultations/new/">New consultation</Link>
      </Head>
      <div className="tabs" role="group" aria-label="Filter consultations">
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Recent</button>
        <button type="button" aria-pressed={filter === "follow_up"} onClick={() => setFilter("follow_up")}>Follow-ups due</button>
      </div>
      <input
        className="search"
        type="search"
        aria-label="Search consultations"
        placeholder="Search by patient, OP number or diagnosis"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Loaded from={list}>
        {(rows) => {
          const q = text.trim().toLowerCase();
          const shown = rows.filter((c) => {
            if (filter === "follow_up" && (!c.follow_up_date || c.follow_up_date < now)) return false;
            if (!q) return true;
            return `${c.patients?.name ?? ""} ${c.patients?.op_number ?? ""} ${c.diagnosis} ${c.chief_complaints}`.toLowerCase().includes(q);
          });
          if (!shown.length) return <p className="empty">No consultations found.</p>;
          return (
            <ul className="rows">
              {shown.map((c) => (
                <li key={c.id}>
                  <Link className="fill" href={`/consultations/view/?id=${c.id}`}>
                    <span>
                      <b>{c.patients?.name ?? "Patient"} {c.patients?.op_number && <small style={{ display: "inline" }}>· {c.patients.op_number}</small>}</b>
                      <small>{[date(c.consult_date), c.diagnosis || c.chief_complaints || "Consultation", c.dosha_state].filter(Boolean).join(" · ")}</small>
                    </span>
                    {c.follow_up_date && (
                      <span className={c.follow_up_date === now ? "badge gold" : "badge muted"}>
                        F/U {date(c.follow_up_date)}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
    </>
  );
}

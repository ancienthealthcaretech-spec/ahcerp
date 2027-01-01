"use client";
import Link from "next/link";
import { useState } from "react";
import { Head, Loaded } from "@/components/ui";
import { db, must, type Prescription } from "@/lib/db";
import { date } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

export default function PrescriptionsPage() {
  const [text, setText] = useState("");
  const list = useLoad<Prescription[]>(() =>
    must(
      db
        .from("prescriptions")
        .select("*, patients(id, name, phone, op_number, birth_year, gender, prakruthi, allergies), staff(name), prescription_lines(id, medicine_name)")
        .order("rx_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80),
    ),
  );

  return (
    <>
      <Head title="Prescriptions (Rx)">
        <Link className="btn" href="/prescriptions/new/">New prescription</Link>
        <Link className="btn line" href="/consultations/new/">Via consultation</Link>
      </Head>
      <input
        className="search"
        type="search"
        aria-label="Search prescriptions"
        placeholder="Search by patient, OP number or medicine"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Loaded from={list}>
        {(rows) => {
          const q = text.trim().toLowerCase();
          const shown = rows.filter((rx) => {
            if (!q) return true;
            const meds = rx.prescription_lines?.map((l) => l.medicine_name).join(" ") ?? "";
            return `${rx.patients?.name ?? ""} ${rx.patients?.op_number ?? ""} ${meds}`.toLowerCase().includes(q);
          });
          if (!shown.length) return <p className="empty">No prescriptions found.</p>;
          return (
            <ul className="rows">
              {shown.map((rx) => (
                <li key={rx.id}>
                  <Link className="fill" href={`/prescriptions/view/?id=${rx.id}`}>
                    <span>
                      <b>{rx.patients?.name ?? "Patient"} {rx.patients?.op_number && <small style={{ display: "inline" }}>· {rx.patients.op_number}</small>}</b>
                      <small>{date(rx.rx_date)} · {rx.prescription_lines?.map((l) => l.medicine_name).slice(0, 4).join(", ")}</small>
                    </span>
                    <span className="badge green">{rx.prescription_lines?.length ?? 0} Rx</span>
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

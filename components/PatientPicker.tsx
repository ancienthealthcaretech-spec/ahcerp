"use client";
import Link from "next/link";
import { useState } from "react";
import { db, must, type Patient } from "@/lib/db";
import { useLoad } from "@/lib/hooks";
import { Problem } from "./ui";

export function PatientPicker({
  patient,
  onPick,
  placeholder = "Search patient by name, phone or OP number",
  requiredHint,
}: {
  patient: Patient | null;
  onPick: (p: Patient | null) => void;
  placeholder?: string;
  requiredHint?: string;
}) {
  const [text, setText] = useState("");
  const found = useLoad<Patient[]>(
    async () => (text.trim() ? must(db.from("patients").select("*").ilike("search", `%${text.trim()}%`).order("name").limit(8)) : []),
    text,
  );
  if (patient) {
    return (
      <div className="chosen">
        <span>
          <b>{patient.name}</b>{" "}
          <small>{[patient.op_number, patient.phone, patient.prakruthi].filter(Boolean).join(" · ")}</small>
        </span>
        <button type="button" className="quiet" onClick={() => onPick(null)}>Change</button>
      </div>
    );
  }
  return (
    <div>
      <input
        className="search"
        type="search"
        aria-label="Search patient"
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
      />
      {requiredHint && <small className="soft">{requiredHint}</small>}
      {text.trim() && (
        <div className="pick">
          {found.data?.map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); setText(""); }}>
              <span>{p.name} {p.op_number && <small>· {p.op_number}</small>}</span>
              <small>{[p.phone, p.place].filter(Boolean).join(" · ")}</small>
            </button>
          ))}
          <Link href={`/patients/new/?name=${encodeURIComponent(text.trim())}`}>
            <b>Register “{text.trim()}” as a new patient →</b>
          </Link>
        </div>
      )}
      <Problem>{found.error}</Problem>
    </div>
  );
}

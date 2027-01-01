"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Field, Head, Problem } from "@/components/ui";
import { db, must, type Role, type Staff } from "@/lib/db";
import { useSave } from "@/lib/hooks";

const roles: Record<Role, string> = {
  doctor: "Doctor: everything (clinical, billing, stock, reports, settings)",
  receptionist: "Receptionist: queue, therapies, patients, bills and stock",
};

export default function StaffEditorPage() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [person, setPerson] = useState<Staff | null>(null);
  const [f, setF] = useState({ name: "", email: "", role: "receptionist" as Role, active: true });
  const { busy, error, save } = useSave();

  useEffect(() => {
    if (!id) return;
    void db.from("staff").select("*").eq("id", id).single().then(({ data }) => {
      if (data) {
        const s = data as Staff;
        setPerson(s);
        setF({ name: s.name, email: s.email, role: s.role, active: s.active });
      }
    });
  }, [id]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const table = db.from("staff");
    const ok = await save(() =>
      must(
        person
          ? table.update({ name: f.name.trim(), role: f.role, active: f.active }).eq("id", person.id)
          : table.insert({ name: f.name.trim(), role: f.role, email: f.email.trim().toLowerCase() }),
      ),
    );
    if (ok) router.replace("/settings/");
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/settings/">Settings</Link> / <span>{person ? person.name : "Add staff"}</span>
      </nav>
      <Head title={person ? `Edit ${person.name}` : "Add staff member"} />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <div className="pair">
            <Field label="Full name">
              <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="Email">
              <input type="email" required disabled={!!person} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
          </div>
          <Field label="Permissions role">
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              {Object.entries(roles).map(([rid, label]) => <option key={rid} value={rid}>{label}</option>)}
            </select>
          </Field>
          {person && (
            <label className="check">
              <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
              Can sign in
            </label>
          )}
        </section>
        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href="/settings/">Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save staff member"}</button>
        </div>
      </form>
    </>
  );
}

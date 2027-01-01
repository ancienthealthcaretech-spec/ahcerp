"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { db, must, type Supplier } from "@/lib/db";
import { useLoad, useSave } from "@/lib/hooks";

export default function EditSupplierPage() {
  const id = useSearchParams().get("id") ?? "";
  const supplier = useLoad<Supplier>(() => must(db.from("suppliers").select("*").eq("id", id).single()), id);
  return <Loaded from={supplier}>{(s) => <EditForm s={s} />}</Loaded>;
}

function EditForm({ s }: { s: Supplier }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: s.name,
    phone: s.phone,
    email: s.email,
    address: s.address,
    gst_no: s.gst_no,
    dl_no: s.dl_no,
    notes: s.notes,
    active: s.active,
  });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await save(() =>
      must(
        db
          .from("suppliers")
          .update({
            name: f.name.trim(),
            phone: f.phone.trim(),
            email: f.email.trim(),
            address: f.address.trim(),
            gst_no: f.gst_no.trim().toUpperCase(),
            dl_no: f.dl_no.trim().toUpperCase(),
            notes: f.notes.trim(),
            active: f.active,
          })
          .eq("id", s.id),
      ),
    );
    if (ok) router.replace(`/suppliers/view/?id=${s.id}`);
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/suppliers/">Suppliers</Link> / <Link href={`/suppliers/view/?id=${s.id}`}>{s.name}</Link> / <span>Edit</span>
      </nav>
      <Head title={`Edit ${s.name}`} />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <div className="pair">
            <Field label="Supplier / Company name"><input required value={f.name} onChange={set("name")} /></Field>
            <Field label="Phone / WhatsApp"><input type="tel" value={f.phone} onChange={set("phone")} /></Field>
            <Field label="Email"><input type="email" value={f.email} onChange={set("email")} /></Field>
            <Field label="Address"><input value={f.address} onChange={set("address")} /></Field>
            <Field label="GST number"><input value={f.gst_no} onChange={set("gst_no")} /></Field>
            <Field label="Drug Licence (DL) no"><input value={f.dl_no} onChange={set("dl_no")} /></Field>
          </div>
          <Field label="Notes"><textarea value={f.notes} onChange={set("notes")} /></Field>
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            Active supplier
          </label>
        </section>
        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href={`/suppliers/view/?id=${s.id}`}>Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </>
  );
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, Head, Problem } from "@/components/ui";
import { db, must } from "@/lib/db";
import { useSave } from "@/lib/hooks";

export default function NewSupplierPage() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", gst_no: "", dl_no: "", notes: "" });
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    void save(async () => {
      const s = await must(
        db
          .from("suppliers")
          .insert({
            name: f.name.trim(),
            phone: f.phone.trim(),
            email: f.email.trim(),
            address: f.address.trim(),
            gst_no: f.gst_no.trim().toUpperCase(),
            dl_no: f.dl_no.trim().toUpperCase(),
            notes: f.notes.trim(),
          })
          .select("id")
          .single(),
      );
      router.replace(`/suppliers/view/?id=${s.id}`);
    });
  };

  return (
    <>
      <nav className="crumb" aria-label="Breadcrumb">
        <Link href="/suppliers/">Suppliers</Link> / <span>Add supplier</span>
      </nav>
      <Head title="Add supplier" />
      <form onSubmit={submit} style={{ gap: 20 }}>
        <section className="card">
          <h2>Distributor details</h2>
          <div className="pair">
            <Field label="Supplier / Company name"><input required autoFocus value={f.name} onChange={set("name")} placeholder="e.g. Arya Vaidya Sala, Kottakkal" /></Field>
            <Field label="Phone / WhatsApp"><input type="tel" value={f.phone} onChange={set("phone")} placeholder="+91 98470 00000" /></Field>
            <Field label="Email"><input type="email" value={f.email} onChange={set("email")} /></Field>
            <Field label="Address"><input value={f.address} onChange={set("address")} /></Field>
            <Field label="GST number"><input value={f.gst_no} onChange={set("gst_no")} placeholder="32AAAAA0000A1Z5" /></Field>
            <Field label="Drug Licence (DL) no"><input value={f.dl_no} onChange={set("dl_no")} /></Field>
          </div>
          <Field label="Notes (credit terms, sales rep, delivery days)">
            <textarea value={f.notes} onChange={set("notes")} />
          </Field>
        </section>
        <Problem>{error}</Problem>
        <div className="form-actions">
          <Link className="btn line" href="/suppliers/">Cancel</Link>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save supplier"}</button>
        </div>
      </form>
    </>
  );
}

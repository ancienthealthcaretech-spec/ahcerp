"use client";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { useMe } from "@/components/Shell";
import { Field, Head, Loaded, Problem } from "@/components/ui";
import { db, must, type Role, type Staff } from "@/lib/db";
import { useLoad, useSave } from "@/lib/hooks";
import { getInstallPrompt, initPwaInstall, promptInstall, subscribeInstallPrompt } from "@/lib/pwa";

export default function Settings() {
  const { can } = useMe();
  return (
    <>
      <Head title="Settings" />
      {can("settings") && <><ClinicForm /><StaffList /></>}
      <PasswordForm />
      <InstallAppCard />
    </>
  );
}

function ClinicForm() {
  const { clinic, refresh } = useMe();
  const [f, setF] = useState({
    name: clinic.name,
    address: clinic.address,
    phone: clinic.phone,
    email: clinic.email,
    bill_prefix: clinic.bill_prefix,
    bill_note: clinic.bill_note,
  });
  const [done, setDone] = useState(false);
  const { busy, error, save } = useSave();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setDone(false); setF({ ...f, [k]: e.target.value }); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(() => must(db.from("clinics").update(f).eq("id", clinic.id))).then((ok) => { if (ok) { setDone(true); refresh(); } });
  };
  return (
    <section className="card">
      <h2>Clinic profile (printed on bills &amp; prescriptions)</h2>
      <form onSubmit={submit}>
        <Field label="Clinic name"><input required value={f.name} onChange={set("name")} /></Field>
        <Field label="Address"><input required value={f.address} onChange={set("address")} /></Field>
        <div className="pair">
          <Field label="Phone"><input value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email"><input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field label="Bill number starts with" hint="2 to 5 capital letters"><input required pattern="[A-Z]{2,5}" value={f.bill_prefix} onChange={set("bill_prefix")} /></Field>
          <Field label="Note at the bottom of bills"><input value={f.bill_note} onChange={set("bill_note")} /></Field>
        </div>
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="btn" disabled={busy}>Save clinic details</button>
          {done && <span role="status" className="soft">Saved. Earlier bills keep their old details.</span>}
        </div>
      </form>
    </section>
  );
}

const roles: Record<Role, string> = {
  doctor: "Doctor: everything (clinical, billing, stock, reports, settings)",
  receptionist: "Receptionist: queue, therapies, patients, bills and stock",
};

function StaffList() {
  const { staff: me } = useMe();
  const people = useLoad<Staff[]>(() => must(db.from("staff").select("*").order("created_at")));
  return (
    <section className="card">
      <div className="head">
        <h2>Staff</h2>
        <Link className="btn line small" href="/settings/staff/">Add staff</Link>
      </div>
      <Loaded from={people}>
        {(list) => (
          <ul className="rows">
            {list.map((s) => (
              <li key={s.id} className={s.active ? undefined : "off"}>
                <span>
                  <b>{s.name}</b>
                  <small>{s.email} · {!s.active ? "switched off" : s.user_id ? roles[s.role].split(":")[0] : "waiting for a login"}</small>
                </span>
                {s.id === me.id ? <small>You</small> : <Link className="quiet" href={`/settings/staff/?id=${s.id}`}>Edit</Link>}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      <p className="soft">After adding someone, create their login with the same email in Supabase, under Authentication, Users.</p>
    </section>
  );
}

function PasswordForm() {
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(() => must<unknown>(db.auth.updateUser({ password }))).then((ok) => { if (ok) { setPassword(""); setDone(true); } });
  };
  return (
    <section className="card">
      <h2>Your password</h2>
      <form onSubmit={submit}>
        <Field label="New password" hint="At least 10 characters">
          <input type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => { setDone(false); setPassword(e.target.value); }} />
        </Field>
        <Problem>{error}</Problem>
        <div className="actions">
          <button className="btn line" disabled={busy}>Change password</button>
          {done && <span role="status" className="soft">Password changed.</span>}
        </div>
      </form>
    </section>
  );
}

function InstallAppCard() {
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    initPwaInstall();
    setCanInstall(Boolean(getInstallPrompt()));
    return subscribeInstallPrompt(() => setCanInstall(Boolean(getInstallPrompt())));
  }, []);

  if (!canInstall) return null;

  return (
    <section className="card">
      <h2>App</h2>
      <p className="soft">Install the clinic app on this device for quick access and offline use.</p>
      <div className="actions">
        <button type="button" className="btn line" onClick={() => void promptInstall()}>
          Install app
        </button>
      </div>
    </section>
  );
}

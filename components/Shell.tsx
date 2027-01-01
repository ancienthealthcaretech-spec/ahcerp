"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type FormEvent, type ReactNode, Suspense, useContext, useEffect, useState } from "react";
import { type Clinic, db, must, type Permission, type Staff } from "@/lib/db";
import { useSave } from "@/lib/hooks";
import { OfflineStatus } from "./OfflineStatus";
import { Field, Problem } from "./ui";

type Me = { staff: Staff; clinic: Clinic; can: (p: Permission) => boolean; refresh: () => void };
const Context = createContext<Me | null>(null);
export const useMe = () => useContext(Context)!;

type NavLink = { href: string; label: string; group: string; needs?: Permission; phone?: boolean };
const links: NavLink[] = [
  { href: "/", label: "Today", group: "Desk", phone: true },
  { href: "/appointments/", label: "Queue", group: "Desk", needs: "appointments", phone: true },
  { href: "/patients/", label: "Patients", group: "Desk", needs: "bill", phone: true },
  { href: "/consultations/", label: "Consultations", group: "Clinical", needs: "clinical" },
  { href: "/prescriptions/", label: "Prescriptions", group: "Clinical", needs: "clinical" },
  { href: "/therapies/", label: "Therapies", group: "Clinical", needs: "appointments" },
  { href: "/programmes/", label: "Programmes", group: "Clinical", needs: "bill" },
  { href: "/bills/", label: "Bills", group: "Operations", needs: "bill", phone: true },
  { href: "/stock/", label: "Stock", group: "Operations", needs: "stock" },
  { href: "/stock/reorder/", label: "Reorder list", group: "Operations", needs: "stock" },
  { href: "/suppliers/", label: "Suppliers", group: "Operations", needs: "stock" },
  { href: "/fees/", label: "Fees & catalogue", group: "Operations", needs: "fees" },
  { href: "/expenses/", label: "Expenses", group: "Finance", needs: "money" },
  { href: "/report/", label: "Month report", group: "Finance", needs: "money" },
  { href: "/settings/", label: "Settings", group: "System" },
];

async function loadMe(user: string) {
  const [staff, clinics, permissions] = await Promise.all([
    must(db.from("staff").select("*").eq("user_id", user).eq("active", true)),
    must(db.from("clinics").select("*")),
    must(db.from("role_permissions").select("*")),
  ]);
  const me = staff[0] as Staff | undefined;
  if (!me || !clinics[0]) return null;
  const mine = new Set(permissions.filter((p) => p.role === me.role).map((p) => p.permission));
  return { staff: me, clinic: clinics[0] as Clinic, can: (p: Permission) => mine.has(p) };
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [user, setUser] = useState<string | null>(); // undefined while checking, null when signed out
  const [me, setMe] = useState<Awaited<ReturnType<typeof loadMe>>>();
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_, session) => setUser(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let current = true;
    setError("");
    if (!user) { setMe(undefined); return; }
    loadMe(user).then((m) => current && setMe(m), (e: Error) => current && setError(e.message));
    return () => { current = false; };
  }, [user, round]);
  useEffect(() => setMenu(false), [path, user]);

  const refresh = () => setRound((n) => n + 1);
  const signOut = () => db.auth.signOut();

  if (user === null) return <SignIn />;
  if (error) return <main className="gate"><Problem>{error}</Problem><button className="btn" onClick={refresh}>Try again</button></main>;
  if (me === null) return (
    <main className="gate"><h1>No access yet</h1><p>This login is not on the clinic’s staff list. Ask the doctor to add your email in Settings.</p><button className="btn line" onClick={signOut}>Sign out</button></main>
  );
  if (!me) return <main className="gate"><p>Loading…</p></main>;

  const shown = links.filter((l) => !l.needs || me.can(l.needs));
  const groups = [...new Set(shown.map((l) => l.group))];
  const current = (href: string) => (href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined;

  return (
    <Context value={{ ...me, refresh }}>
      <nav className="side" aria-label="Main">
        <Link href="/" className="side-brand">
          <img src="/logo-small.webp" alt="" width={34} height={48} />
          <span><b>{me.clinic.name}</b><small>Ayurveda Clinic</small></span>
        </Link>
        {groups.map((g) => (
          <div key={g} className="side-section">
            <div className="side-group">{g}</div>
            {shown.filter((l) => l.group === g).map((l) => (
              <Link key={l.href} className="nav-link" href={l.href} aria-current={current(l.href)}>{l.label}</Link>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <div className="side-user">{me.staff.name} · {me.staff.role}</div>
          <button className="side-out" style={{ width: "100%" }} onClick={signOut}>Sign out</button>
        </div>
      </nav>
      <main id="main"><OfflineStatus /><Suspense>{children}</Suspense></main>
      {menu && (
        <div className="more">
          {shown.filter((l) => !l.phone).map((l) => <Link key={l.href} href={l.href} aria-current={current(l.href)}>{l.label}</Link>)}
          <button onClick={signOut}>Sign out</button>
        </div>
      )}
      <nav className="bar" aria-label="Main, phone">
        {shown.filter((l) => l.phone).map((l) => <Link key={l.href} href={l.href} aria-current={current(l.href)}>{l.label}</Link>)}
        <button aria-expanded={menu} onClick={() => setMenu(!menu)}>More</button>
      </nav>
    </Context>
  );
}

function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(() => must<unknown>(db.auth.signInWithPassword({ email, password })));
  };
  return (
    <main className="gate">
      <span className="arch"><img src="/logo-small.webp" alt="Ancient Health Care" width={82} height={116} /></span>
      <h1>Clinic desk</h1>
      <form onSubmit={submit}>
        <Field label="Email"><input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Problem>{error}</Problem>
        <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}

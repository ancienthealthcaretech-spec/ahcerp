"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type FormEvent, type ReactNode, Suspense, useContext, useEffect, useState } from "react";
import { type Clinic, db, must, type Permission, type Staff } from "@/lib/db";
import { useSave } from "@/lib/hooks";
import { cacheClearAll, cacheGet, cacheSet, isNetworkError } from "@/lib/offline";
import { OfflineStatus } from "./OfflineStatus";
import { Field, Problem } from "./ui";

type Me = { staff: Staff; clinic: Clinic; can: (p: Permission) => boolean; refresh: () => void };
const Context = createContext<Me | null>(null);
export const useMe = () => useContext(Context)!;

type NavLink = { href: string; label: string; group: string; needs?: Permission; phone?: boolean; icon?: ReactNode };

function NavIcon({ name }: { name: "today" | "queue" | "patients" | "bills" | "more" }) {
  const props = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "today") return <svg {...props}><rect x="3" y="4" width="18" height="18" rx="3" /><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01" /></svg>;
  if (name === "queue") return <svg {...props}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>;
  if (name === "patients") return <svg {...props}><circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" /></svg>;
  if (name === "bills") return <svg {...props}><path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2Z" /><path d="M9 7h6M9 11h6M9 15h4" /></svg>;
  return <svg {...props}><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></svg>;
}

const links: NavLink[] = [
  { href: "/", label: "Today", group: "Desk", phone: true, icon: <NavIcon name="today" /> },
  { href: "/appointments/", label: "Queue", group: "Desk", needs: "appointments", phone: true, icon: <NavIcon name="queue" /> },
  { href: "/patients/", label: "Patients", group: "Desk", needs: "bill", phone: true, icon: <NavIcon name="patients" /> },
  { href: "/consultations/", label: "Consultations", group: "Clinical", needs: "clinical" },
  { href: "/prescriptions/", label: "Prescriptions", group: "Clinical", needs: "clinical" },
  { href: "/therapies/", label: "Therapies", group: "Clinical", needs: "appointments" },
  { href: "/programmes/", label: "Programmes", group: "Clinical", needs: "bill" },
  { href: "/bills/", label: "Bills", group: "Operations", needs: "bill", phone: true, icon: <NavIcon name="bills" /> },
  { href: "/stock/", label: "Stock", group: "Operations", needs: "stock" },
  { href: "/stock/reorder/", label: "Reorder list", group: "Operations", needs: "stock" },
  { href: "/suppliers/", label: "Suppliers", group: "Operations", needs: "stock" },
  { href: "/fees/", label: "Fees & catalogue", group: "Operations", needs: "fees" },
  { href: "/expenses/", label: "Expenses", group: "Finance", needs: "money" },
  { href: "/report/", label: "Month report", group: "Finance", needs: "money" },
  { href: "/settings/", label: "Settings", group: "System" },
];

type CachedMe = { staff: Staff; clinic: Clinic; permissions: Permission[] };

async function loadMe(user: string) {
  const key = `me:${user}`;
  const hydrate = (c: CachedMe) => {
    const mine = new Set(c.permissions);
    return { staff: c.staff, clinic: c.clinic, can: (p: Permission) => mine.has(p) };
  };

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const cached = await cacheGet<CachedMe>(key);
    if (cached) return hydrate(cached);
    throw new Error("You are offline. Connect once to sign in and cache your clinic profile.");
  }

  try {
    const [staff, clinics, permissions] = await Promise.all([
      must(db.from("staff").select("*").eq("user_id", user).eq("active", true)),
      must(db.from("clinics").select("*")),
      must(db.from("role_permissions").select("*")),
    ]);
    const me = staff[0] as Staff | undefined;
    if (!me || !clinics[0]) return null;
    const perms = permissions.filter((p) => p.role === me.role).map((p) => p.permission as Permission);
    const record: CachedMe = { staff: me, clinic: clinics[0] as Clinic, permissions: perms };
    void cacheSet(key, record);
    return hydrate(record);
  } catch (err) {
    if (isNetworkError(err)) {
      const cached = await cacheGet<CachedMe>(key);
      if (cached) return hydrate(cached);
    }
    throw err;
  }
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
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const refresh = () => setRound((n) => n + 1);
  const signOut = () => {
    void cacheClearAll();
    void db.auth.signOut();
  };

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
        <>
          <div className="more-backdrop no-print" aria-hidden="true" onClick={() => setMenu(false)} />
          <div id="more-menu" className="more no-print" role="dialog" aria-label="More navigation">
            <div className="more-head">
              <div>
                <b>{me.clinic.name}</b>
                <small>{me.staff.name} · {me.staff.role}</small>
              </div>
              <button type="button" className="more-close" aria-label="Close menu" onClick={() => setMenu(false)}>Close</button>
            </div>
            <div className="more-list">
              {[...new Set(shown.filter((l) => !l.phone).map((l) => l.group))].map((g) => (
                <div key={g} className="more-group">
                  <div className="more-label">{g}</div>
                  <div className="more-grid">
                    {shown.filter((l) => !l.phone && l.group === g).map((l) => (
                      <Link key={l.href} href={l.href} aria-current={current(l.href)} onClick={() => setMenu(false)}>{l.label}</Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="more-out" onClick={signOut}>Sign out</button>
          </div>
        </>
      )}
      <nav className="bar no-print" aria-label="Main, phone">
        {shown.filter((l) => l.phone).map((l) => (
          <Link key={l.href} href={l.href} aria-current={current(l.href)}>
            {l.icon}
            <span>{l.label}</span>
          </Link>
        ))}
        <button type="button" aria-expanded={menu} aria-controls="more-menu" onClick={() => setMenu(!menu)}>
          <NavIcon name="more" />
          <span>More</span>
        </button>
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

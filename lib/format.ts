const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const money = (n: number) => rupees.format(n).replace(/\.(\d)$/, ".$10");

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const monthYear = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const date = (iso: string) => day.format(new Date(iso.slice(0, 10)));
export const month = (iso: string) => monthYear.format(new Date(iso.slice(0, 10)));

/** Today in India as YYYY-MM-DD, whatever the device is set to. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

/** First day of the month that is `step` months from the given date. */
export function monthStart(iso: string, step = 0) {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}

/** "2027-03" from an expiry field means the last day of March 2027. */
export function monthEnd(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export const modes = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer" } as const;
export const modeName = (m: string) => modes[m as keyof typeof modes] ?? m;

export const prakruthiTypes = ["Vata", "Pitta", "Kapha", "Vata-Pitta", "Pitta-Kapha", "Vata-Kapha", "Tridosha"] as const;
export const genders = { female: "Female", male: "Male", other: "Other" } as const;
export const genderName = (g?: string) => (g ? genders[g as keyof typeof genders] ?? g : "");

export const apptKinds = { consultation: "Consultation", follow_up: "Follow-up", therapy: "Therapy", online: "Online" } as const;
export const apptKindName = (k: string) => apptKinds[k as keyof typeof apptKinds] ?? k;

export const apptStatuses = {
  scheduled: "Scheduled",
  checked_in: "Waiting",
  in_progress: "In room",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No show",
} as const;
export const apptStatusName = (s: string) => apptStatuses[s as keyof typeof apptStatuses] ?? s;

export const rxTimings = {
  before_food: "Before food",
  after_food: "After food",
  empty_stomach: "Empty stomach",
  with_food: "With food",
  bedtime: "At bedtime",
  sos: "As needed (SOS)",
} as const;
export const rxTimingName = (t: string) => rxTimings[t as keyof typeof rxTimings] ?? t;

export const planStatuses = { active: "Active", completed: "Completed", paused: "Paused", cancelled: "Cancelled" } as const;
export const planStatusName = (s: string) => planStatuses[s as keyof typeof planStatuses] ?? s;

export const sessionStatuses = { scheduled: "Scheduled", done: "Done", missed: "Missed" } as const;
export const sessionStatusName = (s: string) => sessionStatuses[s as keyof typeof sessionStatuses] ?? s;

export const commonAnupanas = ["Warm water", "Lukewarm water", "Honey", "Ghee", "Warm milk", "Buttermilk", "Kashayam", "Ginger juice"];

/** Adds `days` to a YYYY-MM-DD date string in UTC. */
export function addDays(iso: string, days: number) {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** crypto.randomUUID needs https, and a phone testing over the local network does not have it. */
export function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Downloads rows as a file that Excel opens. Text that Excel would run as a formula is made plain. */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const t = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
    return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ItemPicker } from "@/components/ItemPicker";
import { PatientPicker } from "@/components/PatientPicker";
import { Field, Head, Loaded, Mode, Problem } from "@/components/ui";
import { db, type Item, must, type Patient } from "@/lib/db";
import { money, today, uuid } from "@/lib/format";
import { useLoad, useSave } from "@/lib/hooks";
import { enqueueOffline, isNetworkError } from "@/lib/offline";

type Line = { item: Item; qty: string; price: string };
const round = (n: number) => Math.round(n * 100) / 100;
const amount = (l: Line) => round(Number(l.qty) * Number(l.price));

export default function NewBill() {
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient");
  const rxId = params.get("rx");
  const planId = params.get("plan");
  const catalogue = useLoad(async () => {
    const [items, stock] = await Promise.all([
      must(db.from("items").select("*").eq("active", true).order("name")) as Promise<Item[]>,
      must(db.from("stock_levels").select("id, qty")),
    ]);
    return { items, left: new Map(stock.map((s) => [s.id as string, s.qty as number])) };
  });
  const [request] = useState(uuid);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [rxAlerts, setRxAlerts] = useState<string[]>([]);
  const [prefilled, setPrefilled] = useState(false);
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState<string | null>(null); // null follows the total
  const [mode, setMode] = useState("cash");
  const [on, setOn] = useState(today);
  const [queuedMsg, setQueuedMsg] = useState("");
  const { busy, error, save } = useSave();

  useEffect(() => {
    if (patientId) void db.from("patients").select("*").eq("id", patientId).single().then(({ data }) => data && setPatient(data as Patient));
  }, [patientId]);

  useEffect(() => {
    if (prefilled || !catalogue.data || (!rxId && !planId)) return;
    const byId = new Map(catalogue.data.items.map((i) => [i.id, i]));
    if (rxId) {
      setPrefilled(true);
      void db.from("prescription_lines").select("item_id, medicine_name, qty").eq("prescription_id", rxId).then(({ data }) => {
        if (!data) return;
        const next: Line[] = [];
        const alerts: string[] = [];
        for (const r of data) {
          if (!r.item_id) continue;
          const item = byId.get(r.item_id as string);
          if (!item) continue;
          const avail = catalogue.data?.left.get(item.id) ?? 0;
          const req = Number(r.qty ?? 1);
          if (item.kind === "medicine" && avail < req) {
            alerts.push(`${item.name}: ${avail} ${item.unit || "units"} in stock, ${req} prescribed.`);
          }
          next.push({ item, qty: String(req), price: String(item.price ?? "") });
        }
        setRxAlerts(alerts);
        if (next.length) setLines(next);
      });
    } else if (planId) {
      setPrefilled(true);
      void db.from("treatment_plans").select("service_id, total_sessions").eq("id", planId).single().then(({ data }) => {
        if (!data?.service_id) return;
        const item = byId.get(data.service_id as string);
        if (item) setLines([{ item, qty: String(data.total_sessions ?? 1), price: String(item.price ?? "") }]);
      });
    }
  }, [catalogue.data, rxId, planId, prefilled]);

  const add = (item: Item) => setLines((all) => {
    const at = all.findIndex((l) => l.item.id === item.id);
    if (at < 0) return [...all, { item, qty: "1", price: String(item.price ?? "") }];
    return all.map((l, i) => (i === at ? { ...l, qty: String(Number(l.qty) + 1) } : l));
  });
  const change = (at: number, part: Partial<Line>) => setLines(lines.map((l, i) => (i === at ? { ...l, ...part } : l)));

  const subtotal = round(lines.reduce((n, l) => n + amount(l), 0));
  const total = round(subtotal - Number(discount));
  const paying = paid === null ? total : Number(paid);
  const due = round(total - paying);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setQueuedMsg("");
    const payload = {
      request_id: request,
      patient_id: patient?.id ?? null,
      bill_date: on,
      discount: Number(discount),
      paid: paying,
      mode,
      lines: lines.map((l) => ({
        item_id: l.item.id,
        qty: Number(l.qty),
        price: l.price === "" ? null : Number(l.price),
      })),
    };
    void save(async () => {
      if (!navigator.onLine) {
        await enqueueOffline({
          id: request,
          label: `Bill for ${patient?.name ?? "Walk-in"} (${money(total)})`,
          rpc: "create_bill",
          args: { p: payload },
        });
        setLines([]);
        setQueuedMsg(`Saved offline for ${patient?.name ?? "Walk-in"} (${money(total)}). It will sync automatically and receive its official bill number once online.`);
        return;
      }
      try {
        const id = await must(db.rpc("create_bill", { p: payload }));
        router.replace(`/bills/view/?id=${id}`);
      } catch (err) {
        if (isNetworkError(err)) {
          await enqueueOffline({
            id: request,
            label: `Bill for ${patient?.name ?? "Walk-in"} (${money(total)})`,
            rpc: "create_bill",
            args: { p: payload },
          });
          setLines([]);
          setQueuedMsg(`Connection lost — bill saved offline (${money(total)}). It will sync automatically when online.`);
          return;
        }
        throw err;
      }
    });
  };

  return (
    <>
      <Head title="New bill" />
      <Loaded from={catalogue}>
        {({ items, left }) => (
          <form onSubmit={submit} style={{ gap: 28 }}>
            <section><h2>Patient</h2><PatientPicker patient={patient} onPick={setPatient} placeholder="Name, phone or OP number. Leave empty for a walk-in." /></section>
            <section>
              <h2>Services and medicines</h2>
              {rxAlerts.length > 0 && (
                <p className="problem" role="alert">
                  <b>Pharmacy dispensing alert:</b> {rxAlerts.join(" ")} Adjust quantities or add stock before saving.
                </p>
              )}
              <ItemPicker items={items} left={left} label="Search a service or medicine" onPick={add} />
              {lines.length > 0 && (
                <ul className="lines">
                  {lines.map((l, i) => (
                    <li key={l.item.id}>
                      <span className="head"><span><b>{l.item.name}</b>{l.item.kind === "medicine" && <small> · {left.get(l.item.id) ?? 0} {l.item.unit} left</small>}</span>
                        <button type="button" className="quiet" aria-label={`Remove ${l.item.name}`} onClick={() => setLines(lines.filter((x) => x !== l))}>Remove</button></span>
                      <Field label="Quantity"><input type="number" inputMode="decimal" required min={0.01} step="0.01" max={l.item.kind === "medicine" ? left.get(l.item.id) ?? 0 : undefined} value={l.qty} onChange={(e) => change(i, { qty: e.target.value })} /></Field>
                      <Field label="Price (₹)"><input type="number" inputMode="decimal" required min={0} step="0.01" value={l.price} onChange={(e) => change(i, { price: e.target.value })} /></Field>
                      <output>{money(amount(l))}</output>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {lines.length > 0 && (
              <section>
                <h2>Payment</h2>
                <div className="pair">
                  <Field label="Discount (₹)"><input type="number" inputMode="decimal" min={0} max={subtotal} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
                  <Field label="Bill date"><input type="date" required max={today()} value={on} onChange={(e) => setOn(e.target.value)} /></Field>
                  <Field label="Paid now (₹)" hint="Lower this to leave a balance"><input type="number" inputMode="decimal" min={0} max={total} step="0.01" value={paid ?? String(total)} onChange={(e) => setPaid(e.target.value)} /></Field>
                  <Field label="Paid by"><Mode value={mode} onChange={setMode} /></Field>
                </div>
                <div className="sums">
                  {Number(discount) > 0 && <div><span>Before discount</span><span>{money(subtotal)}</span></div>}
                  <div className="strong"><span>Total</span><span>{money(total)}</span></div>
                  {due > 0 && <div className="red"><span>Balance due</span><span>{money(due)}</span></div>}
                </div>
              </section>
            )}
            {queuedMsg && <p className="card" role="status" style={{ borderColor: "var(--gold)", background: "var(--gold-soft)" }}>{queuedMsg}</p>}
            <Problem>{error || (due > 0 && !patient && lines.length ? "Choose a patient to leave a balance due." : "")}</Problem>
            <button className="btn" disabled={busy || !lines.length || (due > 0 && !patient)}>{busy ? "Saving…" : "Save bill"}</button>
          </form>
        )}
      </Loaded>
    </>
  );
}

import assert from "node:assert/strict";
import { before, test } from "node:test";
import { as, database } from "./setup.mjs";

let db, clinic, doctor, desk, patient, oil, today, doctorStaffId;
const one = async (user, sql, params) => (await as(db, user, sql, params))[0];
const uuid = () => crypto.randomUUID();

before(async () => {
  db = await database();
  clinic = (await db.query("select id from clinics")).rows[0].id;
  today = (await db.query("select app.today()::text d")).rows[0].d;
  const user = async (email) =>
    (await db.query("insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id", [email])).rows[0].id;
  doctor = await user("doctor@example.com");
  doctorStaffId = (
    await db.query("insert into staff (clinic_id, email, name, role) values ($1, 'doctor@example.com', 'Dr. AHC', 'doctor') returning id", [clinic])
  ).rows[0].id;
  await as(db, doctor, "insert into staff (email, name, role) values ('desk@example.com', 'Desk', 'receptionist')");
  desk = await user("desk@example.com");
  patient = await one(desk, "insert into patients (name, phone) values ('Devika', '9847000010') returning id");
  oil = (await one(doctor, "insert into items (kind, name, unit, price, low_stock) values ('medicine', 'Kshirabala', 'bottle', 180, 5) returning id")).id;
});

test("suppliers support directory fields, preferred reorder mapping, and partial credit payments", async () => {
  const sup = await one(
    desk,
    `insert into suppliers (name, phone, gst_no, dl_no) values ('Arya Vaidya Sala', '+91 9847000099', '32AAAAA0000A1Z5', 'KL-DL-123') returning id`,
  );
  await as(db, doctor, "update items set preferred_supplier_id = $1, reorder_qty = 12 where id = $2", [sup.id, oil]);

  await as(db, desk, "select add_stock($1)", [
    { request_id: uuid(), supplier_id: sup.id, invoice_no: "INV-100", purchase_date: today, paid: false, lines: [{ item_id: oil, qty: 10, cost: 1000 }] },
  ]);
  const pur = await one(desk, "select * from purchases where invoice_no = 'INV-100'");
  assert.equal(Number(pur.total), 1000);
  assert.equal(Number(pur.paid_amount), 0);
  assert.equal(pur.paid_on, null);

  // First partial payment (idempotent)
  const req1 = uuid();
  await as(db, desk, "select record_supplier_payment($1, 400, 'upi', 'Part 1', $2)", [pur.id, req1]);
  await as(db, desk, "select record_supplier_payment($1, 400, 'upi', 'Part 1', $2)", [pur.id, req1]);
  let after1 = await one(desk, "select paid_amount, paid_on from purchases where id = $1", [pur.id]);
  assert.equal(Number(after1.paid_amount), 400);
  assert.equal(after1.paid_on, null);

  // Overpayment rejected
  await assert.rejects(as(db, desk, "select record_supplier_payment($1, 601, 'bank', 'Too much', $2)", [pur.id, uuid()]), /up to the balance/);

  // Month report reflects 400 paid and 600 still owed
  let { r } = await one(doctor, "select month_report($1) r", [today]);
  assert.equal(r.purchases, 400);
  assert.equal(r.owed_suppliers, 600);

  // Final settlement
  await as(db, desk, "select record_supplier_payment($1, 600, 'bank', 'Final', $2)", [pur.id, uuid()]);
  let after2 = await one(desk, "select paid_amount, paid_on::text paid_on from purchases where id = $1", [pur.id]);
  assert.equal(Number(after2.paid_amount), 1000);
  assert.equal(after2.paid_on, today);
});

test("programmes track milestones, session usage, and installment schedules", async () => {
  const prog = await one(
    doctor,
    `insert into programmes (patient_id, name, total_fee, total_sessions, created_by)
     values ($1, 'AHC Roopantara, 150 days', 15000, 10, $2) returning id`,
    [patient.id, doctorStaffId],
  );
  const ms = await one(doctor, "insert into programme_milestones (programme_id, title) values ($1, 'Day 30 review') returning id", [prog.id]);
  await as(db, doctor, "update programme_milestones set done = true, done_on = $1 where id = $2", [today, ms.id]);
  await as(db, desk, "insert into programme_payments (programme_id, amount, mode, status, paid_on, note) values ($1, 5000, 'upi', 'paid', $2, 'Advance')", [prog.id, today]);
  await as(db, desk, "update programmes set sessions_used = 2 where id = $1", [prog.id]);

  const check = await one(doctor, "select sessions_used from programmes where id = $1", [prog.id]);
  assert.equal(check.sessions_used, 2);
});

test("consultations accept pain_score between 0 and 10", async () => {
  const c = await one(
    doctor,
    "insert into consultations (patient_id, doctor_id, pain_score, diagnosis) values ($1, $2, 7, 'Sandhivata') returning pain_score",
    [patient.id, doctorStaffId],
  );
  assert.equal(c.pain_score, 7);
  await assert.rejects(
    as(db, doctor, "insert into consultations (patient_id, doctor_id, pain_score) values ($1, $2, 11)", [patient.id, doctorStaffId]),
    /pain_score/,
  );
});

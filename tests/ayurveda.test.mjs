import assert from "node:assert/strict";
import { before, test } from "node:test";
import { as, database } from "./setup.mjs";

let db, clinic, doctor, desk, outsider, patient, oil, today, doctorStaffId;
const one = async (user, sql, params) => (await as(db, user, sql, params))[0];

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
  outsider = await user("outsider@example.com");

  patient = await one(
    desk,
    `insert into patients (name, phone, gender, prakruthi, vata_pct, pitta_pct, kapha_pct, allergies)
     values ('Meera Nair', '9847000001', 'female', 'Vata-Pitta', 45, 35, 20, 'Sesame oil')
     returning *`,
  );
  oil = (
    await one(doctor, "insert into items (kind, name, unit, price, low_stock) values ('medicine', 'Dhanwantharam Thailam', 'bottle', 240, 3) returning id")
  ).id;
});

test("patients receive sequential OP numbers and searchable Prakruthi profiles", async () => {
  assert.equal(patient.op_number, "OP-0001");
  const p2 = await one(desk, "insert into patients (name, phone) values ('Arun Kumar', '9847000002') returning *");
  assert.equal(p2.op_number, "OP-0002");
  const found = await as(db, desk, "select name from patients where search ilike '%op-0001%'");
  assert.equal(found.length, 1);
  assert.equal(found[0].name, "Meera Nair");
});

test("appointments auto-assign daily token numbers and enforce status workflow", async () => {
  const a1 = (await one(desk, "select create_appointment($1) id", [{ patient_id: patient.id, kind: "consultation", appt_date: today }])).id;
  const a2 = (await one(desk, "select create_appointment($1) id", [{ patient_id: patient.id, kind: "therapy", appt_date: today }])).id;
  const rows = await as(db, desk, "select id, token_no, kind from appointments order by token_no");
  assert.deepEqual(rows.map((r) => r.token_no), [1, 2]);
  assert.equal(rows[0].id, a1);
  assert.equal(rows[1].id, a2);
  await as(db, desk, "update appointments set status = 'checked_in' where id = $1", [a1]);
  assert.equal((await one(desk, "select status from appointments where id = $1", [a1])).status, "checked_in");
});

test("consultations and Ayurvedic prescriptions (Rx) enforce clinical permissions", async () => {
  await assert.rejects(
    as(db, desk, "insert into consultations (patient_id, doctor_id, diagnosis) values ($1, $2, 'Gridhrasi')", [patient.id, doctorStaffId]),
    /row-level security/,
  );

  const c = await one(
    doctor,
    `insert into consultations (patient_id, doctor_id, chief_complaints, nadi, jihwa, dosha_state, diagnosis, pathya, apathya, follow_up_date)
     values ($1, $2, 'Lower back pain', 'Vata-Pitta', 'Sama', 'Vata aggravation', 'Gridhrasi', 'Warm food', 'Cold drinks', $3)
     returning id`,
    [patient.id, doctorStaffId, today],
  );
  assert.ok(c.id);

  await assert.rejects(
    as(db, desk, "select create_prescription($1)", [{ patient_id: patient.id, lines: [{ medicine_name: "Test" }] }]),
    /does not allow/,
  );

  const rx = await one(doctor, "select create_prescription($1) id", [
    {
      patient_id: patient.id,
      consultation_id: c.id,
      notes: "Review after 14 days",
      lines: [
        { item_id: oil, medicine_name: "Dhanwantharam Thailam", dosage: "Apply externally", timing: "empty_stomach", anupana: "Warm water", duration_days: 14, qty: 2, unit: "bottle" },
        { medicine_name: "Dashamoolarishtam", dosage: "15 ml BD", timing: "after_food", anupana: "Lukewarm water", duration_days: 14, qty: 1, unit: "bottle" },
      ],
    },
  ]);
  const lines = await as(db, doctor, "select medicine_name, anupana from prescription_lines where prescription_id = $1 order by position", [rx.id]);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].anupana, "Lukewarm water");
  assert.equal((await as(db, desk, "select * from consultations")).length, 0);
  assert.equal((await as(db, desk, "select * from prescriptions")).length, 0);
});

test("treatment plans auto-generate sessions and auto-complete when all sessions finish", async () => {
  await assert.rejects(
    as(db, desk, "select create_treatment_plan($1)", [{ patient_id: patient.id, therapy_name: "Elakizhi", total_sessions: 3 }]),
    /does not allow/,
  );

  const planId = (
    await one(doctor, "select create_treatment_plan($1) id", [
      { patient_id: patient.id, therapy_name: "Elakizhi", total_sessions: 3, start_date: today, therapist: "Sreeja" },
    ])
  ).id;
  const sessions = await as(db, desk, "select id, session_no, status from therapy_sessions where plan_id = $1 order by session_no", [planId]);
  assert.equal(sessions.length, 3);

  for (const s of sessions) {
    await as(db, desk, "select update_session_status($1, 'done', 'Patient comfortable', 'Dhanwantharam')", [s.id]);
  }
  const plan = await one(doctor, "select status from treatment_plans where id = $1", [planId]);
  assert.equal(plan.status, "completed");
});

test("outsiders cannot see Ayurveda records and today_summary exposes clinic KPIs", async () => {
  for (const t of ["appointments", "consultations", "prescriptions", "prescription_lines", "treatment_plans", "therapy_sessions"]) {
    assert.equal((await as(db, outsider, `select * from ${t}`)).length, 0, t);
  }
  const { s } = await one(doctor, "select today_summary() s");
  assert.equal(s.appointments_today, 2);
  assert.equal(s.waiting_count, 1);
  assert.equal(s.follow_ups_today, 1);
  assert.equal(s.active_plans, 0); // Elakizhi completed above
});

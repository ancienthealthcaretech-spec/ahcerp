import assert from "node:assert/strict";
import { before, test } from "node:test";
import { as, database } from "./setup.mjs";

let db, clinic, doctor, desk, oil, sup;
const one = async (user, sql, params) => (await as(db, user, sql, params))[0];

before(async () => {
  db = await database();
  clinic = (await db.query("select id from clinics")).rows[0].id;
  const user = async (email) =>
    (await db.query("insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id", [email])).rows[0].id;
  doctor = await user("doctor@example.com");
  await db.query("insert into staff (clinic_id, email, name, role) values ($1, 'doctor@example.com', 'Dr. AHC', 'doctor')", [clinic]);
  await as(db, doctor, "insert into staff (email, name, role) values ('desk@example.com', 'Desk', 'receptionist')");
  desk = await user("desk@example.com");
  oil = (await one(doctor, "insert into items (kind, name, unit, price, low_stock, hsn_code) values ('medicine', 'Normalin Tab', 'strip', 43, 5, '3004901') returning id")).id;
  sup = (await one(desk, "insert into suppliers (name, gst_no) values ('Galaxy Pharma', '32AVYPT7772M1ZC') returning id")).id;
});

test("supplier_item_aliases stores and enforces unique supplier/raw_name mappings under stock RLS", async () => {
  await as(
    db,
    desk,
    "insert into supplier_item_aliases (supplier_id, raw_name, item_id) values ($1, 'normalin tab', $2)",
    [sup, oil],
  );
  const rows = await as(db, desk, "select raw_name, item_id from supplier_item_aliases where supplier_id = $1", [sup]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].item_id, oil);

  await assert.rejects(
    as(db, desk, "insert into supplier_item_aliases (supplier_id, raw_name, item_id) values ($1, 'normalin tab', $2)", [sup, oil]),
    /duplicate|unique/i,
  );
});

test("items accept hsn_code and purchases accept bill_images and tax columns", async () => {
  const item = await one(doctor, "select hsn_code from items where id = $1", [oil]);
  assert.equal(item.hsn_code, "3004901");

  const today = (await db.query("select app.today()::text d")).rows[0].d;
  await as(db, desk, "select add_stock($1)", [
    {
      request_id: crypto.randomUUID(),
      supplier_id: sup,
      invoice_no: "GPC6741",
      purchase_date: today,
      paid: false,
      lines: [{ item_id: oil, qty: 10, cost: 298.61 }],
    },
  ]);
  const pur = await one(
    desk,
    "update purchases set taxable_value = 3171.54, gst_amount = 158.58, bill_images = array['gpc6741-p1.jpg'] where invoice_no = 'GPC6741' returning taxable_value, gst_amount, bill_images",
  );
  assert.equal(Number(pur.taxable_value), 3171.54);
  assert.equal(Number(pur.gst_amount), 158.58);
  assert.deepEqual(pur.bill_images, ["gpc6741-p1.jpg"]);
});

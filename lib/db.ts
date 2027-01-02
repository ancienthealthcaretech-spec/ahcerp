import { createClient } from "@supabase/supabase-js";

export const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!);

type Result<T> = { data: T; error: { message: string; code?: string } | null };

/** Returns the data, or throws an error with words the person can act on. */
export async function must<T>(query: PromiseLike<Result<T>>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) {
    if (error.code === "23505") throw new Error("This already exists.");
    if (error.code === "42501") throw new Error("Your login does not allow this.");
    if (/fetch/i.test(error.message)) throw new Error("No connection. Check the internet and try again.");
    throw new Error(error.message);
  }
  return data as NonNullable<T>;
}

export type Permission = "bill" | "cancel" | "stock" | "fees" | "money" | "settings" | "appointments" | "clinical";
export type Role = "doctor" | "receptionist";
export type Staff = { id: string; user_id: string | null; name: string; email: string; role: Role; active: boolean };
export type Clinic = {
  id: string; name: string; address: string; phone: string; email: string;
  bill_prefix: string; bill_note: string; gst_no?: string; state_code?: string;
};
export type Patient = {
  id: string; op_number?: string | null; name: string; phone: string; birth_year: number | null; place: string;
  gender?: string; blood_group?: string; address?: string; emergency_contact?: string; occupation?: string; referred_by?: string;
  prakruthi?: string; vata_pct?: number | null; pitta_pct?: number | null; kapha_pct?: number | null;
  allergies?: string; chronic_conditions?: string; past_history?: string; current_meds?: string;
};
export type AppointmentStatus = "scheduled" | "checked_in" | "in_progress" | "completed" | "cancelled" | "no_show";
export type AppointmentKind = "consultation" | "follow_up" | "therapy" | "online";
export type Appointment = {
  id: string; patient_id: string; doctor_id: string | null; service_id: string | null;
  kind: AppointmentKind; appt_date: string; appt_time: string; token_no: number;
  therapist: string; room: string; status: AppointmentStatus; notes: string;
  patients?: { id: string; name: string; phone: string; op_number: string | null; prakruthi: string };
  items?: { id: string; name: string; minutes: number | null } | null;
};
export type Consultation = {
  id: string; patient_id: string; appointment_id: string | null; doctor_id: string; consult_date: string;
  chief_complaints: string; history: string;
  bp: string; pulse: string; temp: string; weight_kg: number | null; height_cm: number | null; spo2: string;
  nadi: string; mutra: string; mala: string; jihwa: string; shabda: string; sparsha: string; drik: string; akriti: string;
  dosha_state: string; diagnosis: string; clinical_notes: string; pathya: string; apathya: string; follow_up_date: string | null;
  pain_score?: number | null;
  patients?: {
    id: string; name: string; phone: string; op_number: string | null; birth_year: number | null;
    gender: string; blood_group?: string; place?: string; prakruthi: string;
    vata_pct?: number | null; pitta_pct?: number | null; kapha_pct?: number | null;
    allergies: string; chronic_conditions?: string; past_history?: string; current_meds?: string;
  };
  staff?: { name: string } | null;
};
export type PrescriptionLine = {
  id: string; item_id: string | null; position: number; medicine_name: string;
  dosage: string; timing: string; anupana: string; duration_days: number | null;
  qty: number; unit: string; instructions: string;
};
export type Prescription = {
  id: string; patient_id: string; consultation_id: string | null; doctor_id: string; rx_date: string; notes: string;
  patients?: {
    id: string; name: string; phone: string; op_number: string | null; birth_year: number | null;
    gender: string; blood_group?: string; place?: string; prakruthi: string;
    vata_pct?: number | null; pitta_pct?: number | null; kapha_pct?: number | null;
    allergies: string; chronic_conditions?: string; past_history?: string; current_meds?: string;
  };
  staff?: { name: string } | null;
  prescription_lines?: PrescriptionLine[];
};
export type PlanStatus = "active" | "completed" | "paused" | "cancelled";
export type SessionStatus = "scheduled" | "done" | "missed";
export type TherapySession = {
  id: string; plan_id: string; session_no: number; session_date: string;
  therapist: string; oils_used: string; observation: string; status: SessionStatus; completed_at: string | null;
  treatment_plans?: { id: string; therapy_name: string; total_sessions: number; room: string; patient_id: string; status: PlanStatus; patients?: { id: string; name: string; op_number: string | null } };
};
export type TreatmentPlan = {
  id: string; patient_id: string; consultation_id: string | null; service_id: string | null;
  therapy_name: string; total_sessions: number; start_date: string;
  therapist: string; room: string; oils_used: string; instructions: string; status: PlanStatus;
  patients?: { id: string; name: string; phone: string; op_number: string | null };
  therapy_sessions?: TherapySession[];
};
export type Item = {
  id: string; kind: "service" | "medicine"; category: string; name: string; unit: string;
  minutes: number | null; price: number | null; low_stock: number; active: boolean;
  preferred_supplier_id?: string | null; reorder_qty?: number; hsn_code?: string;
};
export type SupplierItemAlias = {
  id: string; supplier_id: string; raw_name: string; item_id: string;
};
export type Supplier = {
  id: string; name: string; phone: string; email: string; address: string;
  gst_no: string; dl_no: string; notes: string; active: boolean;
  upi_id?: string; bank_name?: string; bank_account_no?: string; bank_ifsc?: string; bank_branch?: string;
};
export type SupplierPayment = {
  id: string; purchase_id: string; supplier_id: string | null; amount: number;
  mode: string; paid_on: string; note: string;
};
export type Programme = {
  id: string; patient_id: string; service_id: string | null; name: string;
  start_date: string; end_date: string | null; total_fee: number;
  total_sessions: number; sessions_used: number; status: PlanStatus; notes: string;
  patients?: { id: string; name: string; phone: string; op_number: string | null };
  programme_milestones?: ProgrammeMilestone[];
  programme_payments?: ProgrammePayment[];
};
export type ProgrammeMilestone = {
  id: string; programme_id: string; title: string; due_date: string | null;
  done: boolean; done_on: string | null; notes: string;
};
export type ProgrammePayment = {
  id: string; programme_id: string; amount: number; mode: string;
  paid_on: string | null; due_date: string | null; status: "paid" | "due"; note: string;
};
export type BillRow = {
  id: string; number: string; bill_date: string; patient_id: string | null; patient_name: string;
  total: number; due: number; cancelled_at: string | null;
};
export type Bill = BillRow & {
  patient_phone: string; clinic_name: string; clinic_address: string; clinic_contact: string;
  subtotal: number; discount: number; paid: number; cancel_reason: string | null;
  bill_lines: { id: string; position: number; name: string; unit: string; qty: number; price: number; amount: number }[];
  payments: { id: string; amount: number; mode: string; paid_on: string }[];
};
export type StockLevel = {
  id: string; name: string; unit: string; low_stock: number; price: number | null; active: boolean;
  qty: number; expired: number; next_expiry: string | null;
};
export type Batch = {
  id: string; batch_no: string; expiry: string | null; qty: number;
  purchase_id?: string | null; item_id?: string; received?: number; cost?: number;
  sl_no?: number | null; raw_name?: string; hsn_code?: string;
  paid_qty?: number | null; free_qty?: number;
  old_mrp?: number | null; mrp?: number | null; unit_price?: number | null;
  gross_value?: number | null; discount_amt?: number | null;
  gst_pct?: number | null; gst_amt?: number | null; net_value?: number | null;
  unit_cost?: number | null;
  items?: { id: string; name: string; unit: string; price: number | null } | null;
};
export type GstSlab = { rate: number; cgst?: number | null; sgst?: number | null };
export type Purchase = {
  id: string; supplier: string; supplier_id?: string | null; invoice_no: string;
  purchase_date: string; total: number; paid_amount?: number; paid_on: string | null; void_reason: string | null;
  bill_images?: string[]; invoice_type?: string; bill_form?: string; state_code?: string;
  old_balance?: number | null; printed_bill_amount?: number | null;
  received_cash?: number | null; total_balance?: number | null;
  discount_amount?: number | null; taxable_value?: number | null;
  cgst_amount?: number | null; sgst_amount?: number | null; gst_amount?: number | null;
  additional_discount?: number | null; grand_total?: number | null;
  gst_summary?: GstSlab[]; amount_in_words?: string; terms?: string;
};
export type Recurring = { id: string; category: string; note: string; amount: number; active: boolean };
export type Expense = {
  id: string; category: string; note: string; amount: number; mode: string; spent_on: string;
  recurring_id: string | null; recurring_month: string | null;
};

export const billRow = "id, number, bill_date, patient_id, patient_name, total, due, cancelled_at";

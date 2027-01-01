// Supabase Edge Function: scan-bill
// Extracts structured supplier invoice data from 1+ bill images using Gemini Vision.
// Required Supabase Secret: GEMINI_API_KEY
// Optional Secret: GEMINI_MODEL (defaults to gemini-3.5-flash-lite)
//
// Deploy: supabase functions deploy scan-bill
// Set key: supabase secrets set GEMINI_API_KEY=your_key

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPT = `You are an expert OCR and data extraction assistant for Indian Ayurvedic and pharmacy supplier tax invoices (GST invoices).
Extract all details from the provided bill image(s) or PDF file(s) into the exact JSON schema requested.

Rules:
- The uploaded image(s) or PDF(s) may contain ONE invoice (single or multi-page) OR MULTIPLE SEPARATE invoices in the same file.
- Group pages into separate entries in "invoices":
  - Merge pages that belong to the SAME invoice (matching invoice_no and supplier, or a continuation page with no new invoice header) and avoid duplicating identical rows.
  - Start a NEW entry in "invoices" whenever a page shows a different invoice_no or a different supplier.
- If there is only one invoice, return "invoices" with 1 item.
- Normalize dates to YYYY-MM-DD (e.g. "29-Dec-2026" -> "2026-12-29").
- Keep GSTIN, invoice numbers, phone numbers, UPI IDs, bank account numbers, IFSC codes, and HSN codes exact.
- Extract supplier payment details if printed (UPI ID near the QR code, bank name, account number, IFSC, branch).
- Ignore "Old Balance", "Received Cash", and "Total Balance" when calculating "bill_amount" — use "This Bill Amt" / "Grand Total" / "Invoice Total" instead (still put all of them in their own fields if present).
- Extract "gst_summary" slab rows (Nil/0, 5, 12, 18, 28) if printed with CGST/SGST values.
- Extract "amount_in_words" and "terms" (Terms And Condition) if visible.
- For each line item:
  - "sl_no": printed serial number as an integer or null.
  - "raw_name": exact printed product name (preserve brand/pack size hints).
  - "hsn": printed HSN code (empty string if blank).
  - "qty": paid/billed quantity as a number.
  - "free_qty": free/scheme quantity as a number (0 if blank).
  - "old_mrp": number or null.
  - "mrp": number or null.
  - "unit_price": number or null.
  - "gross_value": number or null.
  - "discount_amt": cash discount amount or null.
  - "gst_pct": GST percentage as a number (e.g. 5, 12, 18) or null.
  - "gst_amt": GST rupee amount for this line if printed, else null.
  - "net_value": printed line net value / total as a number (fallback to gross_value if missing).
  - "batch_no": string (empty string if not printed on the bill).
  - "expiry": "YYYY-MM" string if printed, else empty string.
  - "confidence": "high", "medium", or "low" based on legibility.
- Add concise strings to "warnings" whenever:
  - The sum of line net_value differs from bill_amount by more than ₹2 (e.g. missing page).
  - Any column is cut off, blurry, or ambiguous.
  - Batch or expiry is missing.
- Never invent numbers that are not visible on the bill.`;

const INVOICE_SCHEMA = {
  type: "OBJECT",
  properties: {
    supplier: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        gst_no: { type: "STRING" },
        phone: { type: "STRING" },
        address: { type: "STRING" },
        upi_id: { type: "STRING" },
        bank_name: { type: "STRING" },
        bank_account_no: { type: "STRING" },
        bank_ifsc: { type: "STRING" },
        bank_branch: { type: "STRING" },
      },
      required: ["name", "gst_no", "phone", "address"],
    },
    invoice_no: { type: "STRING" },
    invoice_date: { type: "STRING" },
    invoice_type: { type: "STRING" },
    bill_form: { type: "STRING" },
    state_code: { type: "STRING" },
    bill_amount: { type: "NUMBER", nullable: true },
    discount_amount: { type: "NUMBER", nullable: true },
    taxable_value: { type: "NUMBER", nullable: true },
    cgst: { type: "NUMBER", nullable: true },
    sgst: { type: "NUMBER", nullable: true },
    additional_discount: { type: "NUMBER", nullable: true },
    grand_total: { type: "NUMBER", nullable: true },
    old_balance: { type: "NUMBER", nullable: true },
    received_cash: { type: "NUMBER", nullable: true },
    total_balance: { type: "NUMBER", nullable: true },
    gst_summary: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          rate: { type: "NUMBER" },
          cgst: { type: "NUMBER", nullable: true },
          sgst: { type: "NUMBER", nullable: true },
        },
        required: ["rate"],
      },
    },
    amount_in_words: { type: "STRING" },
    terms: { type: "STRING" },
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          sl_no: { type: "INTEGER", nullable: true },
          raw_name: { type: "STRING" },
          hsn: { type: "STRING" },
          qty: { type: "NUMBER" },
          free_qty: { type: "NUMBER" },
          old_mrp: { type: "NUMBER", nullable: true },
          mrp: { type: "NUMBER", nullable: true },
          unit_price: { type: "NUMBER", nullable: true },
          gross_value: { type: "NUMBER", nullable: true },
          discount_amt: { type: "NUMBER", nullable: true },
          gst_pct: { type: "NUMBER", nullable: true },
          gst_amt: { type: "NUMBER", nullable: true },
          net_value: { type: "NUMBER" },
          batch_no: { type: "STRING" },
          expiry: { type: "STRING" },
          confidence: { type: "STRING", enum: ["high", "medium", "low"] },
        },
        required: ["raw_name", "hsn", "qty", "free_qty", "net_value", "batch_no", "expiry", "confidence"],
      },
    },
    warnings: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["supplier", "invoice_no", "invoice_date", "lines", "warnings"],
};

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    invoices: {
      type: "ARRAY",
      items: INVOICE_SCHEMA,
    },
  },
  required: ["invoices"],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Sign in required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userRes, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userRes?.user) return json({ error: "Invalid or expired session." }, 401);

  // Verify the signed-in staff member has stock permission (RLS returns empty if not).
  const { error: permErr } = await supabase.from("suppliers").select("id").limit(1);
  if (permErr) return json({ error: "Your login does not allow stock scanning." }, 403);

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return json({ error: "Bill scanner is not configured yet (missing GEMINI_API_KEY secret on Supabase)." }, 503);
  }

  let body: { images?: { mimeType: string; data: string }[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const images = body.images ?? [];
  if (!images.length || images.length > 10) {
    return json({ error: "Upload between 1 and 10 bill files/pages." }, 400);
  }

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const parts = [
    { text: "Extract every supplier invoice found in these file(s)/image(s). Group pages belonging to the same invoice together and separate distinct invoices into separate items in the 'invoices' array." },
    ...images.map((img) => ({
      inlineData: {
        mimeType: img.mimeType || "image/jpeg",
        data: img.data,
      },
    })),
  ];

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    },
  );

  if (!geminiRes.ok) {
    const detail = await geminiRes.text();
    console.error("Gemini error:", geminiRes.status, detail);
    return json({ error: "Could not read the bill image right now. Try a clearer photo or enter manually." }, 502);
  }

  const geminiJson = await geminiRes.json();
  const text = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return json({ error: "No text was extracted from this image." }, 502);

  try {
    return json(JSON.parse(text));
  } catch {
    return json({ error: "Could not parse the extracted bill data." }, 502);
  }
});

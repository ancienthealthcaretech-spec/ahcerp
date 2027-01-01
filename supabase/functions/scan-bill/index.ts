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
Extract all details from the provided bill image(s) into the exact JSON schema requested.

Rules:
- Read every line item across all provided images. If multiple pages overlap, avoid duplicating identical rows.
- Normalize dates to YYYY-MM-DD (e.g. "29-Dec-2026" -> "2026-12-29").
- Keep GSTIN, invoice numbers, phone numbers, and HSN codes exact.
- Ignore "Old Balance", "Received Cash", and "Total Balance" when calculating "bill_amount" — use "This Bill Amt" / "Grand Total" / "Invoice Total" instead (still put Old Balance in "old_balance" if present).
- For each line item:
  - "raw_name": exact printed product name (preserve brand/pack size hints).
  - "qty": paid/billed quantity as a number.
  - "free_qty": free/scheme quantity as a number (0 if blank).
  - "old_mrp": number or null.
  - "mrp": number or null.
  - "unit_price": number or null.
  - "gross_value": number or null.
  - "discount_amt": cash discount amount or null.
  - "gst_pct": GST percentage as a number (e.g. 5, 12, 18) or null.
  - "net_value": printed line net value / total as a number (fallback to gross_value if missing).
  - "batch_no": string (empty string if not printed on the bill).
  - "expiry": "YYYY-MM" string if printed, else empty string.
  - "confidence": "high", "medium", or "low" based on legibility.
- Add concise strings to "warnings" whenever:
  - The sum of line net_value differs from bill_amount by more than ₹2 (e.g. missing page).
  - Any column is cut off, blurry, or ambiguous.
  - Batch or expiry is missing.
- Never invent numbers that are not visible on the bill.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    supplier: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        gst_no: { type: "STRING" },
        phone: { type: "STRING" },
        address: { type: "STRING" },
      },
      required: ["name", "gst_no", "phone", "address"],
    },
    invoice_no: { type: "STRING" },
    invoice_date: { type: "STRING" },
    bill_amount: { type: "NUMBER", nullable: true },
    taxable_value: { type: "NUMBER", nullable: true },
    cgst: { type: "NUMBER", nullable: true },
    sgst: { type: "NUMBER", nullable: true },
    old_balance: { type: "NUMBER", nullable: true },
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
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
  if (!images.length || images.length > 5) {
    return json({ error: "Upload between 1 and 5 bill pages." }, 400);
  }

  const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const parts = [
    { text: "Extract all supplier header info, invoice totals, and medicine line items from these bill image(s)." },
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

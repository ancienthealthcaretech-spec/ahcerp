-- Complete GST supplier invoice attribute storage (mapped from sample GALAXY PHARMA invoice GPC6741).
-- Safe to run after 20270101020000_bill_scan.sql. Uses IF NOT EXISTS so it is idempotent.

-- 1. Clinic (purchaser) GST metadata
alter table public.clinics
  add column if not exists gst_no text not null default '',
  add column if not exists state_code text not null default '';

-- 2. Supplier payment details (UPI from QR code + Company Bank Details)
alter table public.suppliers
  add column if not exists upi_id text not null default '',
  add column if not exists bank_name text not null default '',
  add column if not exists bank_account_no text not null default '',
  add column if not exists bank_ifsc text not null default '',
  add column if not exists bank_branch text not null default '';

-- 3. Purchase (invoice header, balances, discounts, tax breakdown, terms)
alter table public.purchases
  add column if not exists bill_images text[] not null default '{}',
  add column if not exists invoice_type text not null default '',
  add column if not exists bill_form text not null default '',
  add column if not exists state_code text not null default '',
  add column if not exists old_balance numeric(12,2),
  add column if not exists printed_bill_amount numeric(12,2),
  add column if not exists received_cash numeric(12,2),
  add column if not exists total_balance numeric(12,2),
  add column if not exists discount_amount numeric(12,2),
  add column if not exists taxable_value numeric(12,2),
  add column if not exists cgst_amount numeric(12,2),
  add column if not exists sgst_amount numeric(12,2),
  add column if not exists gst_amount numeric(12,2),
  add column if not exists additional_discount numeric(12,2),
  add column if not exists grand_total numeric(12,2),
  add column if not exists gst_summary jsonb not null default '[]'::jsonb,
  add column if not exists amount_in_words text not null default '',
  add column if not exists terms text not null default '';

-- 4. Batch (every line-item column on the invoice + effective unit cost for profit/margin)
alter table public.batches
  add column if not exists sl_no int,
  add column if not exists raw_name text not null default '',
  add column if not exists hsn_code text not null default '',
  add column if not exists paid_qty numeric(12,2) check (paid_qty is null or paid_qty >= 0),
  add column if not exists free_qty numeric(12,2) not null default 0 check (free_qty >= 0),
  add column if not exists old_mrp numeric(12,2) check (old_mrp is null or old_mrp >= 0),
  add column if not exists mrp numeric(12,2) check (mrp is null or mrp >= 0),
  add column if not exists unit_price numeric(12,2) check (unit_price is null or unit_price >= 0),
  add column if not exists gross_value numeric(12,2) check (gross_value is null or gross_value >= 0),
  add column if not exists discount_amt numeric(12,2) check (discount_amt is null or discount_amt >= 0),
  add column if not exists gst_pct numeric(5,2) check (gst_pct is null or gst_pct >= 0),
  add column if not exists gst_amt numeric(12,2) check (gst_amt is null or gst_amt >= 0),
  add column if not exists net_value numeric(12,2) check (net_value is null or net_value >= 0),
  -- Effective landed buying cost per unit (accounts for free/scheme qty automatically).
  add column if not exists unit_cost numeric(12,4) generated always as (cost / received) stored;

-- 5. Grants (column-level where restricted)
grant update (gst_no, state_code) on public.clinics to authenticated;

grant update (
  bill_images,
  invoice_type,
  bill_form,
  state_code,
  old_balance,
  printed_bill_amount,
  received_cash,
  total_balance,
  discount_amount,
  taxable_value,
  cgst_amount,
  sgst_amount,
  gst_amount,
  additional_discount,
  grand_total,
  gst_summary,
  amount_in_words,
  terms
) on public.purchases to authenticated;

-- Note: public.suppliers already has table-level `grant select, insert, update on public.suppliers to authenticated;`,
-- so the new UPI and bank columns are automatically accessible.

-- 6. Updated add_stock RPC: saves purchase header metadata AND all line-item details atomically.
-- Backwards-compatible with existing manual /stock/add calls (all new JSON keys are optional).
create or replace function public.add_stock(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('stock');
  l record;
  v_purchase uuid;
  v_batch uuid;
  v_opening boolean := coalesce((p->>'opening')::boolean, false);
  v_date date := coalesce((p->>'purchase_date')::date, app.today());
  v_paid boolean := coalesce((p->>'paid')::boolean, false);
  v_total numeric(12,2);
  v_supplier_id uuid := nullif(p->>'supplier_id', '')::uuid;
  v_supplier_name text := btrim(coalesce(p->>'supplier', ''));
  v_cgst numeric(12,2) := nullif(p->>'cgst_amount', '')::numeric;
  v_sgst numeric(12,2) := nullif(p->>'sgst_amount', '')::numeric;
  v_gst_total numeric(12,2) := coalesce(
    nullif(p->>'gst_amount', '')::numeric,
    case when v_cgst is not null or v_sgst is not null then coalesce(v_cgst, 0) + coalesce(v_sgst, 0) end
  );
begin
  if v_date > app.today() then raise exception 'The date cannot be in the future.'; end if;
  if coalesce(jsonb_array_length(p->'lines'), 0) = 0 then raise exception 'Add at least one medicine.'; end if;

  if v_opening then
    if exists (select 1 from public.batches where clinic_id = me.clinic_id and request_id = (p->>'request_id')::uuid) then return; end if;
  else
    if exists (select 1 from public.purchases where clinic_id = me.clinic_id and request_id = (p->>'request_id')::uuid) then return; end if;
    if v_supplier_id is not null then
      select name into v_supplier_name from public.suppliers where id = v_supplier_id and clinic_id = me.clinic_id;
      if v_supplier_name is null then raise exception 'Supplier not found.'; end if;
    end if;
    if v_supplier_name = '' then raise exception 'Enter the supplier.'; end if;

    select coalesce(sum(round(coalesce((x->>'cost')::numeric, 0), 2)), 0)
      into v_total
      from jsonb_array_elements(p->'lines') x;

    insert into public.purchases (
      clinic_id, request_id, supplier, supplier_id, invoice_no, purchase_date,
      total, paid_amount, paid_on, mode, created_by,
      invoice_type, bill_form, state_code,
      old_balance, printed_bill_amount, received_cash, total_balance,
      discount_amount, taxable_value, cgst_amount, sgst_amount, gst_amount,
      additional_discount, grand_total, gst_summary, amount_in_words, terms
    ) values (
      me.clinic_id, (p->>'request_id')::uuid, v_supplier_name, v_supplier_id, coalesce(p->>'invoice_no', ''), v_date,
      v_total, case when v_paid then v_total else 0 end,
      case when v_paid then v_date end, case when v_paid then p->>'mode' end, me.id,
      coalesce(p->>'invoice_type', ''),
      coalesce(p->>'bill_form', ''),
      coalesce(p->>'state_code', ''),
      nullif(p->>'old_balance', '')::numeric,
      nullif(p->>'printed_bill_amount', '')::numeric,
      nullif(p->>'received_cash', '')::numeric,
      nullif(p->>'total_balance', '')::numeric,
      nullif(p->>'discount_amount', '')::numeric,
      nullif(p->>'taxable_value', '')::numeric,
      v_cgst,
      v_sgst,
      v_gst_total,
      nullif(p->>'additional_discount', '')::numeric,
      nullif(p->>'grand_total', '')::numeric,
      coalesce(p->'gst_summary', '[]'::jsonb),
      coalesce(p->>'amount_in_words', ''),
      coalesce(p->>'terms', '')
    ) returning id into v_purchase;

    if v_paid and v_total > 0 then
      insert into public.supplier_payments (clinic_id, request_id, purchase_id, supplier_id, amount, mode, paid_on, note, created_by)
        values (me.clinic_id, (p->>'request_id')::uuid, v_purchase, v_supplier_id, v_total, coalesce(p->>'mode', 'bank'), v_date, 'Paid on purchase', me.id);
    end if;
  end if;

  for l in
    select
      (x->>'item_id')::uuid item,
      coalesce(x->>'batch_no', '') batch_no,
      nullif(x->>'expiry', '')::date expiry,
      (x->>'qty')::numeric qty,
      coalesce((x->>'cost')::numeric, 0) cost,
      nullif(x->>'sl_no', '')::int sl_no,
      coalesce(x->>'raw_name', '') raw_name,
      coalesce(x->>'hsn_code', '') hsn_code,
      coalesce(nullif(x->>'paid_qty', '')::numeric, (x->>'qty')::numeric) paid_qty,
      coalesce(nullif(x->>'free_qty', '')::numeric, 0) free_qty,
      nullif(x->>'old_mrp', '')::numeric old_mrp,
      nullif(x->>'mrp', '')::numeric mrp,
      nullif(x->>'unit_price', '')::numeric unit_price,
      nullif(x->>'gross_value', '')::numeric gross_value,
      nullif(x->>'discount_amt', '')::numeric discount_amt,
      nullif(x->>'gst_pct', '')::numeric gst_pct,
      nullif(x->>'gst_amt', '')::numeric gst_amt,
      nullif(x->>'net_value', '')::numeric net_value
    from jsonb_array_elements(p->'lines') x
  loop
    if not exists (select 1 from public.items where id = l.item and clinic_id = me.clinic_id and kind = 'medicine') then
      raise exception 'Choose a medicine on every line.';
    end if;
    if l.qty is null or l.qty <= 0 then
      raise exception 'Enter a quantity on every line.';
    end if;

    insert into public.batches (
      clinic_id, item_id, purchase_id, request_id, batch_no, expiry, received, qty, cost,
      sl_no, raw_name, hsn_code, paid_qty, free_qty, old_mrp, mrp, unit_price,
      gross_value, discount_amt, gst_pct, gst_amt, net_value
    ) values (
      me.clinic_id, l.item, v_purchase, case when v_opening then (p->>'request_id')::uuid end,
      l.batch_no, l.expiry, l.qty, l.qty, l.cost,
      l.sl_no, l.raw_name, l.hsn_code, l.paid_qty, l.free_qty, l.old_mrp, l.mrp, l.unit_price,
      l.gross_value, l.discount_amt, l.gst_pct, l.gst_amt, l.net_value
    ) returning id into v_batch;

    insert into public.stock_moves (clinic_id, batch_id, qty, reason, moved_on, created_by)
      values (me.clinic_id, v_batch, l.qty, case when v_opening then 'opening' else 'purchase' end, v_date, me.id);
  end loop;
end $$;

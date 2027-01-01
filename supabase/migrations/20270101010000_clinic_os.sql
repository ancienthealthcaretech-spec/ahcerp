-- Clinic OS expansion:
-- 1. Suppliers directory & partial supplier credit payments
-- 2. Package & programme tracking (e.g. AHC Roopantara, Sutika Care) with milestones & installments
-- 3. Preferred supplier & reorder quantity on medicines for Reorder list
-- 4. Pain score (0-10) on consultations for side-by-side Ayurvedic follow-up comparison

-- Suppliers & partial credit payments ----------------------------------------

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  name text not null check (btrim(name) <> ''),
  phone text not null default '',
  email text not null default '',
  address text not null default '',
  gst_no text not null default '',
  dl_no text not null default '',
  notes text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (clinic_id, name),
  unique (clinic_id, id)
);
create index on public.suppliers (clinic_id);

alter table public.items
  add column preferred_supplier_id uuid,
  add column reorder_qty numeric(12,2) not null default 0 check (reorder_qty >= 0);

alter table public.purchases
  add column supplier_id uuid,
  add column paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0);

-- Backfill paid_amount for any already-paid purchases.
update public.purchases set paid_amount = total where paid_on is not null and paid_amount = 0;

create table public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  request_id uuid not null,
  purchase_id uuid not null references public.purchases,
  supplier_id uuid,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null check (mode in ('cash', 'upi', 'card', 'bank')),
  paid_on date not null default app.today(),
  note text not null default '',
  created_by uuid not null references public.staff,
  created_at timestamptz not null default now(),
  unique (clinic_id, request_id),
  foreign key (clinic_id, supplier_id) references public.suppliers (clinic_id, id)
);
create index on public.supplier_payments (clinic_id, paid_on desc);
create index on public.supplier_payments (purchase_id);
create index on public.supplier_payments (clinic_id, supplier_id);

-- Backfill supplier_payments rows for previously paid purchases so ledgers stay consistent.
insert into public.supplier_payments (clinic_id, request_id, purchase_id, supplier_id, amount, mode, paid_on, note, created_by)
select clinic_id, gen_random_uuid(), id, supplier_id, total, coalesce(mode, 'bank'), paid_on, 'Settled', created_by
from public.purchases
where paid_on is not null and void_reason is null and total > 0
  and not exists (select 1 from public.supplier_payments sp where sp.purchase_id = public.purchases.id);

-- Keep add_stock supporting supplier_id and paid_amount cleanly.
create or replace function public.add_stock(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('stock'); l record; v_purchase uuid; v_batch uuid;
  v_opening boolean := coalesce((p->>'opening')::boolean, false);
  v_date date := coalesce((p->>'purchase_date')::date, app.today());
  v_paid boolean := coalesce((p->>'paid')::boolean, false);
  v_total numeric(12,2);
  v_supplier_id uuid := nullif(p->>'supplier_id', '')::uuid;
  v_supplier_name text := btrim(coalesce(p->>'supplier', ''));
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
    select coalesce(sum(round(coalesce((x->>'cost')::numeric, 0), 2)), 0) into v_total from jsonb_array_elements(p->'lines') x;
    insert into public.purchases (clinic_id, request_id, supplier, supplier_id, invoice_no, purchase_date, total, paid_amount, paid_on, mode, created_by)
      values (me.clinic_id, (p->>'request_id')::uuid, v_supplier_name, v_supplier_id, coalesce(p->>'invoice_no', ''), v_date,
        v_total, case when v_paid then v_total else 0 end,
        case when v_paid then v_date end, case when v_paid then p->>'mode' end, me.id)
      returning id into v_purchase;
    if v_paid and v_total > 0 then
      insert into public.supplier_payments (clinic_id, request_id, purchase_id, supplier_id, amount, mode, paid_on, note, created_by)
        values (me.clinic_id, (p->>'request_id')::uuid, v_purchase, v_supplier_id, v_total, coalesce(p->>'mode', 'bank'), v_date, 'Paid on purchase', me.id);
    end if;
  end if;
  for l in select (x->>'item_id')::uuid item, coalesce(x->>'batch_no', '') batch_no, (x->>'expiry')::date expiry,
             (x->>'qty')::numeric qty, coalesce((x->>'cost')::numeric, 0) cost from jsonb_array_elements(p->'lines') x loop
    if not exists (select 1 from public.items where id = l.item and clinic_id = me.clinic_id and kind = 'medicine') then raise exception 'Choose a medicine on every line.'; end if;
    if l.qty is null or l.qty <= 0 then raise exception 'Enter a quantity on every line.'; end if;
    insert into public.batches (clinic_id, item_id, purchase_id, request_id, batch_no, expiry, received, qty, cost)
      values (me.clinic_id, l.item, v_purchase, case when v_opening then (p->>'request_id')::uuid end, l.batch_no, l.expiry, l.qty, l.qty, l.cost) returning id into v_batch;
    insert into public.stock_moves (clinic_id, batch_id, qty, reason, moved_on, created_by)
      values (me.clinic_id, v_batch, l.qty, case when v_opening then 'opening' else 'purchase' end, v_date, me.id);
  end loop;
end $$;

-- Partial or full payment against a supplier credit invoice.
create function public.record_supplier_payment(p_purchase uuid, p_amount numeric, p_mode text, p_note text, p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('stock');
  pur public.purchases;
  v_amt numeric(12,2) := round(coalesce(p_amount, 0), 2);
  v_new_paid numeric(12,2);
begin
  if exists (select 1 from public.supplier_payments where clinic_id = me.clinic_id and request_id = p_request) then return; end if;
  select * into pur from public.purchases where id = p_purchase and clinic_id = me.clinic_id;
  if pur.id is null or pur.void_reason is not null then raise exception 'This purchase cannot take a payment.'; end if;
  if v_amt <= 0 or v_amt > pur.total - pur.paid_amount then
    raise exception 'Enter an amount up to the balance owed.';
  end if;
  insert into public.supplier_payments (clinic_id, request_id, purchase_id, supplier_id, amount, mode, paid_on, note, created_by)
    values (me.clinic_id, p_request, pur.id, pur.supplier_id, v_amt, p_mode, app.today(), btrim(coalesce(p_note, '')), me.id);
  v_new_paid := pur.paid_amount + v_amt;
  update public.purchases set
    paid_amount = v_new_paid,
    paid_on = case when v_new_paid >= total then app.today() else null end,
    mode = p_mode
  where id = pur.id;
end $$;

-- Keep legacy pay_purchase working as "settle remaining balance".
create or replace function public.pay_purchase(p_purchase uuid, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pur public.purchases;
begin
  select * into pur from public.purchases where id = p_purchase;
  if pur.id is null or pur.void_reason is not null or pur.paid_amount >= pur.total then
    raise exception 'This purchase is already paid.';
  end if;
  perform public.record_supplier_payment(pur.id, pur.total - pur.paid_amount, p_mode, 'Settled in full', gen_random_uuid());
end $$;

-- Update month_report to reflect partial supplier payments accurately.
create or replace function public.month_report(p_month date) returns jsonb language plpgsql stable set search_path = '' as $$
declare a date := date_trunc('month', p_month)::date; z date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  if not app.can('money') then raise exception 'Your login does not allow this.'; end if;
  return jsonb_build_object(
    'received', (select coalesce(jsonb_object_agg(mode, s), '{}') from (select mode, sum(amount) s from public.payments where paid_on >= a and paid_on < z group by mode) t),
    'refunds', (select coalesce(-sum(amount), 0) from public.payments where paid_on >= a and paid_on < z and amount < 0),
    'expenses', (select coalesce(jsonb_object_agg(category, s), '{}') from (select category, sum(amount) s from public.expenses where not removed and spent_on >= a and spent_on < z group by category) t),
    'purchases', (select coalesce(sum(sp.amount), 0) from public.supplier_payments sp join public.purchases p on p.id = sp.purchase_id where p.void_reason is null and sp.paid_on >= a and sp.paid_on < z),
    'owed_suppliers', (select coalesce(sum(total - paid_amount), 0) from public.purchases where void_reason is null and paid_amount < total),
    'billed', (select coalesce(sum(total), 0) from public.bills where cancelled_at is null and bill_date >= a and bill_date < z),
    'bills', (select count(*) from public.bills where cancelled_at is null and bill_date >= a and bill_date < z),
    'due', (select coalesce(sum(due), 0) from public.bills),
    'top', (select coalesce(jsonb_agg(t), '[]') from (
      select l.name, l.kind, sum(l.qty) qty, sum(l.amount) amount from public.bill_lines l join public.bills b on b.id = l.bill_id
      where b.cancelled_at is null and b.bill_date >= a and b.bill_date < z group by l.name, l.kind order by sum(l.amount) desc, l.name limit 10) t));
end $$;

-- Packages & Programmes (e.g. AHC Roopantara, Sutika Care) ------------------

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  patient_id uuid not null,
  service_id uuid,
  name text not null check (btrim(name) <> ''),
  start_date date not null default app.today(),
  end_date date,
  total_fee numeric(12,2) not null default 0 check (total_fee >= 0),
  total_sessions int not null default 0 check (total_sessions >= 0),
  sessions_used int not null default 0 check (sessions_used >= 0),
  status text not null default 'active' check (status in ('active', 'completed', 'paused', 'cancelled')),
  notes text not null default '',
  created_by uuid not null references public.staff,
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  foreign key (clinic_id, service_id) references public.items (clinic_id, id)
);
create index on public.programmes (clinic_id, patient_id);
create index on public.programmes (clinic_id, status);

create table public.programme_milestones (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  programme_id uuid not null references public.programmes on delete cascade,
  title text not null check (btrim(title) <> ''),
  due_date date,
  done boolean not null default false,
  done_on date,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index on public.programme_milestones (programme_id);

create table public.programme_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  programme_id uuid not null references public.programmes on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'cash' check (mode in ('cash', 'upi', 'card', 'bank')),
  paid_on date,
  due_date date,
  status text not null default 'due' check (status in ('paid', 'due')),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index on public.programme_payments (programme_id);

-- Consultations: pain score for Ayurvedic follow-up comparison ---------------

alter table public.consultations
  add column pain_score int check (pain_score is null or pain_score between 0 and 10);

-- Access (RLS & grants) ------------------------------------------------------

do $$ declare t text; begin
  foreach t in array array['suppliers','supplier_payments','programmes','programme_milestones','programme_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant insert (preferred_supplier_id, reorder_qty), update (preferred_supplier_id, reorder_qty) on public.items to authenticated;
grant insert (pain_score), update (pain_score) on public.consultations to authenticated;

grant select, insert, update on public.suppliers to authenticated;
grant select on public.supplier_payments to authenticated;
grant select, insert, update on public.programmes to authenticated;
grant select, insert, update, delete on public.programme_milestones to authenticated;
grant select, insert, update, delete on public.programme_payments to authenticated;

create policy read on public.suppliers for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));
create policy add on public.suppliers for insert to authenticated with check (clinic_id = (select app.clinic_id()) and (select app.can('stock')));
create policy edit on public.suppliers for update to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));

create policy read on public.supplier_payments for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));

create policy read on public.programmes for select to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy add on public.programmes for insert to authenticated with check (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy edit on public.programmes for update to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));

create policy read on public.programme_milestones for select to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy add on public.programme_milestones for insert to authenticated with check (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy edit on public.programme_milestones for update to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy del on public.programme_milestones for delete to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));

create policy read on public.programme_payments for select to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy add on public.programme_payments for insert to authenticated with check (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy edit on public.programme_payments for update to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));
create policy del on public.programme_payments for delete to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('bill')) or (select app.can('clinical'))));

revoke execute on function public.record_supplier_payment(uuid,numeric,text,text,uuid) from public, anon;
grant execute on function public.record_supplier_payment(uuid,numeric,text,text,uuid) to authenticated;

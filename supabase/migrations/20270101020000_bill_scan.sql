-- Bill Scan → Stock support:
-- 1. Remember supplier-specific item name mappings for future scans.
-- 2. Optional HSN code on medicines for better matching & GST tracking.
-- 3. Optional invoice photo paths & tax summary on purchases.

create table public.supplier_item_aliases (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  supplier_id uuid not null,
  raw_name text not null check (btrim(raw_name) <> ''),
  item_id uuid not null,
  created_at timestamptz not null default now(),
  unique (clinic_id, supplier_id, raw_name),
  foreign key (clinic_id, supplier_id) references public.suppliers (clinic_id, id) on delete cascade,
  foreign key (clinic_id, item_id) references public.items (clinic_id, id) on delete cascade
);
create index on public.supplier_item_aliases (clinic_id, supplier_id);
create index on public.supplier_item_aliases (item_id);

alter table public.items
  add column hsn_code text not null default '';

alter table public.purchases
  add column bill_images text[] not null default '{}',
  add column taxable_value numeric(12,2),
  add column gst_amount numeric(12,2);

alter table public.supplier_item_aliases enable row level security;
revoke all on public.supplier_item_aliases from anon, authenticated;

grant insert (hsn_code), update (hsn_code) on public.items to authenticated;
grant update (bill_images, taxable_value, gst_amount) on public.purchases to authenticated;
grant select, insert, update, delete on public.supplier_item_aliases to authenticated;

create policy edit_meta on public.purchases for update to authenticated
  using (clinic_id = (select app.clinic_id()) and (select app.can('stock')))
  with check (clinic_id = (select app.clinic_id()) and (select app.can('stock')));

create policy read on public.supplier_item_aliases for select to authenticated
  using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));
create policy add on public.supplier_item_aliases for insert to authenticated
  with check (clinic_id = (select app.clinic_id()) and (select app.can('stock')));
create policy edit on public.supplier_item_aliases for update to authenticated
  using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));
create policy del on public.supplier_item_aliases for delete to authenticated
  using (clinic_id = (select app.clinic_id()) and (select app.can('stock')));

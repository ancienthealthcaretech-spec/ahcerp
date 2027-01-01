-- Ayurveda clinic management: OP numbers, Prakruthi & clinical profile, appointments & queue,
-- consultations with Ashtavidha Pariksha, Ayurvedic prescriptions (Rx), and Panchakarma therapy plans.

-- Permissions ----------------------------------------------------------------

alter table public.role_permissions drop constraint if exists role_permissions_permission_check;
alter table public.role_permissions
  add constraint role_permissions_permission_check
  check (permission in ('bill', 'cancel', 'stock', 'fees', 'money', 'settings', 'appointments', 'clinical'));

insert into public.role_permissions (role, permission) values
  ('doctor', 'appointments'),
  ('doctor', 'clinical'),
  ('receptionist', 'appointments')
on conflict do nothing;

-- Patient OP numbers & Ayurvedic clinical profile ----------------------------

create table public.op_counters (
  clinic_id uuid primary key references public.clinics,
  last int not null default 0
);

alter table public.patients
  add column op_number text,
  add column gender text not null default '' check (gender in ('', 'female', 'male', 'other')),
  add column blood_group text not null default '',
  add column address text not null default '',
  add column emergency_contact text not null default '',
  add column occupation text not null default '',
  add column referred_by text not null default '',
  add column prakruthi text not null default '' check (prakruthi in ('', 'Vata', 'Pitta', 'Kapha', 'Vata-Pitta', 'Pitta-Kapha', 'Vata-Kapha', 'Tridosha')),
  add column vata_pct int check (vata_pct is null or vata_pct between 0 and 100),
  add column pitta_pct int check (pitta_pct is null or pitta_pct between 0 and 100),
  add column kapha_pct int check (kapha_pct is null or kapha_pct between 0 and 100),
  add column allergies text not null default '',
  add column chronic_conditions text not null default '',
  add column past_history text not null default '',
  add column current_meds text not null default '';

create unique index on public.patients (clinic_id, op_number) where op_number is not null;

-- Rebuild search column to also match OP number.
alter table public.patients drop column search;
alter table public.patients
  add column search text generated always as (lower(coalesce(op_number, '') || ' ' || name || ' ' || phone)) stored;

create function app.next_op_number(p_clinic uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_seq int;
begin
  insert into public.op_counters (clinic_id, last) values (p_clinic, 1)
    on conflict (clinic_id) do update set last = public.op_counters.last + 1
    returning last into v_seq;
  return 'OP-' || lpad(v_seq::text, greatest(4, length(v_seq::text)), '0');
end $$;

create function app.assign_op_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.op_number is null or btrim(new.op_number) = '' then
    new.op_number := app.next_op_number(new.clinic_id);
  else
    new.op_number := upper(btrim(new.op_number));
  end if;
  return new;
end $$;

create trigger patients_op_number before insert on public.patients
  for each row execute function app.assign_op_number();

-- Backfill OP numbers for any existing patients.
do $$ declare r record; begin
  for r in select id, clinic_id from public.patients where op_number is null order by created_at, id loop
    update public.patients set op_number = app.next_op_number(r.clinic_id) where id = r.id;
  end loop;
end $$;

-- Appointments & queue -------------------------------------------------------

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  patient_id uuid not null,
  doctor_id uuid references public.staff,
  service_id uuid,
  kind text not null default 'consultation' check (kind in ('consultation', 'follow_up', 'therapy', 'online')),
  appt_date date not null default app.today(),
  appt_time text not null default '',
  token_no int not null default 1 check (token_no > 0),
  therapist text not null default '',
  room text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show')),
  notes text not null default '',
  created_by uuid not null references public.staff,
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  foreign key (clinic_id, service_id) references public.items (clinic_id, id)
);
create index on public.appointments (clinic_id, appt_date, token_no);
create index on public.appointments (clinic_id, patient_id);

-- Consultations (Ayurvedic Case Sheet & Ashtavidha Pariksha) -----------------

create table public.consultations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  patient_id uuid not null,
  appointment_id uuid,
  doctor_id uuid not null references public.staff,
  consult_date date not null default app.today(),
  chief_complaints text not null default '',
  history text not null default '',
  -- Vitals
  bp text not null default '',
  pulse text not null default '',
  temp text not null default '',
  weight_kg numeric(5,1) check (weight_kg is null or weight_kg > 0),
  height_cm numeric(5,1) check (height_cm is null or height_cm > 0),
  spo2 text not null default '',
  -- Ashtavidha Pariksha (8-fold Ayurvedic examination)
  nadi text not null default '',
  mutra text not null default '',
  mala text not null default '',
  jihwa text not null default '',
  shabda text not null default '',
  sparsha text not null default '',
  drik text not null default '',
  akriti text not null default '',
  -- Assessment & plan
  dosha_state text not null default '',
  diagnosis text not null default '',
  clinical_notes text not null default '',
  pathya text not null default '',
  apathya text not null default '',
  follow_up_date date,
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  foreign key (clinic_id, appointment_id) references public.appointments (clinic_id, id)
);
create index on public.consultations (clinic_id, patient_id, consult_date desc);
create index on public.consultations (clinic_id, follow_up_date) where follow_up_date is not null;

-- Ayurvedic Prescriptions (Rx) -----------------------------------------------

create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  patient_id uuid not null,
  consultation_id uuid,
  doctor_id uuid not null references public.staff,
  rx_date date not null default app.today(),
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  foreign key (clinic_id, consultation_id) references public.consultations (clinic_id, id)
);
create index on public.prescriptions (clinic_id, patient_id, rx_date desc);
create index on public.prescriptions (clinic_id, consultation_id);

create table public.prescription_lines (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics,
  prescription_id uuid not null references public.prescriptions on delete cascade,
  item_id uuid,
  position int not null,
  medicine_name text not null check (btrim(medicine_name) <> ''),
  dosage text not null default '',
  timing text not null default '' check (timing in ('', 'before_food', 'after_food', 'empty_stomach', 'with_food', 'bedtime', 'sos')),
  anupana text not null default '',
  duration_days int check (duration_days is null or duration_days > 0),
  qty numeric(12,2) not null default 1 check (qty > 0),
  unit text not null default '',
  instructions text not null default '',
  foreign key (clinic_id, item_id) references public.items (clinic_id, id)
);
create index on public.prescription_lines (prescription_id);

-- Panchakarma / Therapy Treatment Plans & Sessions ---------------------------

create table public.treatment_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default app.clinic_id() references public.clinics,
  patient_id uuid not null,
  consultation_id uuid,
  service_id uuid,
  therapy_name text not null check (btrim(therapy_name) <> ''),
  total_sessions int not null check (total_sessions > 0 and total_sessions <= 180),
  start_date date not null default app.today(),
  therapist text not null default '',
  room text not null default '',
  oils_used text not null default '',
  instructions text not null default '',
  status text not null default 'active' check (status in ('active', 'completed', 'paused', 'cancelled')),
  created_by uuid not null references public.staff,
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  foreign key (clinic_id, consultation_id) references public.consultations (clinic_id, id),
  foreign key (clinic_id, service_id) references public.items (clinic_id, id)
);
create index on public.treatment_plans (clinic_id, patient_id, start_date desc);
create index on public.treatment_plans (clinic_id, status);

create table public.therapy_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics,
  plan_id uuid not null references public.treatment_plans on delete cascade,
  session_no int not null check (session_no > 0),
  session_date date not null,
  therapist text not null default '',
  oils_used text not null default '',
  observation text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'missed')),
  completed_at timestamptz,
  unique (plan_id, session_no)
);
create index on public.therapy_sessions (clinic_id, session_date);
create index on public.therapy_sessions (plan_id);

-- Access (RLS & grants) ------------------------------------------------------

do $$ declare t text; begin
  foreach t in array array['op_counters','appointments','consultations','prescriptions','prescription_lines','treatment_plans','therapy_sessions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Extend patient update/insert grants for the new clinical columns.
grant insert (op_number, gender, blood_group, address, emergency_contact, occupation, referred_by, prakruthi, vata_pct, pitta_pct, kapha_pct, allergies, chronic_conditions, past_history, current_meds),
      update (gender, blood_group, address, emergency_contact, occupation, referred_by, prakruthi, vata_pct, pitta_pct, kapha_pct, allergies, chronic_conditions, past_history, current_meds)
  on public.patients to authenticated;

grant select on public.appointments, public.consultations, public.prescriptions, public.prescription_lines, public.treatment_plans, public.therapy_sessions to authenticated;
grant update (appt_date, appt_time, therapist, room, status, notes, doctor_id, kind, service_id) on public.appointments to authenticated;
grant insert (patient_id, appointment_id, doctor_id, consult_date, chief_complaints, history, bp, pulse, temp, weight_kg, height_cm, spo2, nadi, mutra, mala, jihwa, shabda, sparsha, drik, akriti, dosha_state, diagnosis, clinical_notes, pathya, apathya, follow_up_date),
      update (chief_complaints, history, bp, pulse, temp, weight_kg, height_cm, spo2, nadi, mutra, mala, jihwa, shabda, sparsha, drik, akriti, dosha_state, diagnosis, clinical_notes, pathya, apathya, follow_up_date)
  on public.consultations to authenticated;
grant update (therapist, room, oils_used, instructions, status) on public.treatment_plans to authenticated;
grant update (session_date, therapist, oils_used, observation, status, completed_at) on public.therapy_sessions to authenticated;

create policy read on public.appointments for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('appointments')));
create policy edit on public.appointments for update to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('appointments')));

create policy read on public.consultations for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));
create policy add on public.consultations for insert to authenticated with check (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));
create policy edit on public.consultations for update to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));

create policy read on public.prescriptions for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));
create policy read on public.prescription_lines for select to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));

create policy read on public.treatment_plans for select to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('appointments')) or (select app.can('clinical'))));
create policy edit on public.treatment_plans for update to authenticated using (clinic_id = (select app.clinic_id()) and (select app.can('clinical')));

create policy read on public.therapy_sessions for select to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('appointments')) or (select app.can('clinical'))));
create policy edit on public.therapy_sessions for update to authenticated using (clinic_id = (select app.clinic_id()) and ((select app.can('appointments')) or (select app.can('clinical'))));

-- RPC functions --------------------------------------------------------------

-- p: {patient_id, doctor_id?, service_id?, kind, appt_date, appt_time?, therapist?, room?, notes?}
create function public.create_appointment(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('appointments');
  v_id uuid;
  v_date date := coalesce((p->>'appt_date')::date, app.today());
  v_patient uuid := (p->>'patient_id')::uuid;
  v_token int;
begin
  if not exists (select 1 from public.patients where id = v_patient and clinic_id = me.clinic_id) then
    raise exception 'Patient not found.';
  end if;
  if p->>'service_id' is not null and not exists (select 1 from public.items where id = (p->>'service_id')::uuid and clinic_id = me.clinic_id) then
    raise exception 'Service not found.';
  end if;
  select coalesce(max(token_no), 0) + 1 into v_token
    from public.appointments where clinic_id = me.clinic_id and appt_date = v_date;
  insert into public.appointments (
    clinic_id, patient_id, doctor_id, service_id, kind, appt_date, appt_time, token_no, therapist, room, notes, created_by
  ) values (
    me.clinic_id, v_patient, (p->>'doctor_id')::uuid, (p->>'service_id')::uuid,
    coalesce(nullif(p->>'kind', ''), 'consultation'), v_date, coalesce(p->>'appt_time', ''),
    v_token, coalesce(p->>'therapist', ''), coalesce(p->>'room', ''), coalesce(p->>'notes', ''), me.id
  ) returning id into v_id;
  return v_id;
end $$;

-- p: {patient_id, consultation_id?, rx_date?, notes?, lines: [{item_id?, medicine_name, dosage, timing, anupana, duration_days?, qty, unit?, instructions?}]}
create function public.create_prescription(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('clinical');
  v_id uuid;
  v_patient uuid := (p->>'patient_id')::uuid;
  l record;
begin
  if not exists (select 1 from public.patients where id = v_patient and clinic_id = me.clinic_id) then
    raise exception 'Patient not found.';
  end if;
  if p->>'consultation_id' is not null and not exists (select 1 from public.consultations where id = (p->>'consultation_id')::uuid and clinic_id = me.clinic_id) then
    raise exception 'Consultation not found.';
  end if;
  if coalesce(jsonb_array_length(p->'lines'), 0) = 0 then
    raise exception 'Add at least one medicine to the prescription.';
  end if;
  insert into public.prescriptions (clinic_id, patient_id, consultation_id, doctor_id, rx_date, notes)
    values (me.clinic_id, v_patient, (p->>'consultation_id')::uuid, me.id, coalesce((p->>'rx_date')::date, app.today()), coalesce(p->>'notes', ''))
    returning id into v_id;
  for l in select x, n from jsonb_array_elements(p->'lines') with ordinality t(x, n) loop
    if btrim(coalesce(l.x->>'medicine_name', '')) = '' then
      raise exception 'Every medicine needs a name.';
    end if;
    if l.x->>'item_id' is not null and not exists (select 1 from public.items where id = (l.x->>'item_id')::uuid and clinic_id = me.clinic_id) then
      raise exception 'Medicine not found in catalogue.';
    end if;
    insert into public.prescription_lines (
      clinic_id, prescription_id, item_id, position, medicine_name, dosage, timing, anupana, duration_days, qty, unit, instructions
    ) values (
      me.clinic_id, v_id, (l.x->>'item_id')::uuid, l.n, btrim(l.x->>'medicine_name'),
      coalesce(l.x->>'dosage', ''), coalesce(l.x->>'timing', ''), coalesce(l.x->>'anupana', ''),
      nullif(l.x->>'duration_days', '')::int, greatest(coalesce(nullif(l.x->>'qty', '')::numeric, 1), 0.01),
      coalesce(l.x->>'unit', ''), coalesce(l.x->>'instructions', '')
    );
  end loop;
  return v_id;
end $$;

-- p: {patient_id, consultation_id?, service_id?, therapy_name, total_sessions, start_date?, therapist?, room?, oils_used?, instructions?}
create function public.create_treatment_plan(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff := app.start('clinical');
  v_id uuid;
  v_patient uuid := (p->>'patient_id')::uuid;
  v_total int := coalesce((p->>'total_sessions')::int, 0);
  v_start date := coalesce((p->>'start_date')::date, app.today());
  i int;
begin
  if not exists (select 1 from public.patients where id = v_patient and clinic_id = me.clinic_id) then
    raise exception 'Patient not found.';
  end if;
  if btrim(coalesce(p->>'therapy_name', '')) = '' then
    raise exception 'Enter the therapy name.';
  end if;
  if v_total <= 0 or v_total > 180 then
    raise exception 'Sessions must be between 1 and 180.';
  end if;
  if p->>'service_id' is not null and not exists (select 1 from public.items where id = (p->>'service_id')::uuid and clinic_id = me.clinic_id) then
    raise exception 'Service not found.';
  end if;
  insert into public.treatment_plans (
    clinic_id, patient_id, consultation_id, service_id, therapy_name, total_sessions, start_date, therapist, room, oils_used, instructions, created_by
  ) values (
    me.clinic_id, v_patient, (p->>'consultation_id')::uuid, (p->>'service_id')::uuid, btrim(p->>'therapy_name'),
    v_total, v_start, coalesce(p->>'therapist', ''), coalesce(p->>'room', ''), coalesce(p->>'oils_used', ''), coalesce(p->>'instructions', ''), me.id
  ) returning id into v_id;
  for i in 1..v_total loop
    insert into public.therapy_sessions (clinic_id, plan_id, session_no, session_date, therapist, oils_used)
      values (me.clinic_id, v_id, i, v_start + (i - 1), coalesce(p->>'therapist', ''), coalesce(p->>'oils_used', ''));
  end loop;
  return v_id;
end $$;

create function public.update_session_status(p_session uuid, p_status text, p_observation text, p_oils text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.staff;
  s public.therapy_sessions;
  v_remaining int;
begin
  if not (app.can('appointments') or app.can('clinical')) then
    raise exception 'Your login does not allow this.';
  end if;
  select * into me from public.staff where user_id = auth.uid();
  select * into s from public.therapy_sessions where id = p_session and clinic_id = me.clinic_id;
  if s.id is null then raise exception 'Session not found.'; end if;
  if p_status not in ('scheduled', 'done', 'missed') then raise exception 'Invalid session status.'; end if;
  update public.therapy_sessions set
    status = p_status,
    observation = coalesce(p_observation, observation),
    oils_used = coalesce(p_oils, oils_used),
    completed_at = case when p_status = 'done' then now() else null end
  where id = s.id;
  select count(*) into v_remaining from public.therapy_sessions where plan_id = s.plan_id and status = 'scheduled';
  if v_remaining = 0 then
    update public.treatment_plans set status = 'completed' where id = s.plan_id and status = 'active';
  end if;
end $$;

-- Enhanced Today summary (keeps all existing keys for backwards compatibility)
create or replace function public.today_summary() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'received', (select coalesce(sum(amount), 0) from public.payments where paid_on = app.today()),
    'bills', (select count(*) from public.bills where bill_date = app.today() and cancelled_at is null),
    'due', (select coalesce(sum(due), 0) from public.bills),
    'due_bills', (select count(*) from public.bills where due > 0),
    'appointments_today', (select count(*) from public.appointments where appt_date = app.today() and status <> 'cancelled'),
    'waiting_count', (select count(*) from public.appointments where appt_date = app.today() and status in ('checked_in', 'in_progress')),
    'follow_ups_today', (select count(*) from public.consultations where follow_up_date = app.today()),
    'active_plans', (select count(*) from public.treatment_plans where status = 'active'),
    'sessions_today', (select count(*) from public.therapy_sessions s join public.treatment_plans p on p.id = s.plan_id where s.session_date = app.today() and p.status = 'active'),
    'alerts', (select coalesce(jsonb_agg(to_jsonb(s) order by s.name), '[]') from public.stock_levels s
      where (s.active and s.qty <= s.low_stock) or s.expired > 0 or s.next_expiry <= app.today() + 60))
$$;

revoke execute on function app.next_op_number(uuid), app.assign_op_number() from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'create_appointment(jsonb)',
    'create_prescription(jsonb)',
    'create_treatment_plan(jsonb)',
    'update_session_status(uuid,text,text,text)'
  ] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
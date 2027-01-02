-- Allow client-generated UUID on public.patients INSERT so offline-created patients
-- keep the same ID when synced alongside offline bills or appointments.
grant insert (id) on public.patients to authenticated;

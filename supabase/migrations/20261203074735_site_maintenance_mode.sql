-- Reconciled to the production migration ledger version 20261203074735.
-- The setting was already applied in production; this idempotent definition is retained for source/ledger parity.
begin;

create table if not exists public.site_settings (
  id boolean primary key default true check (id = true),
  maintenance_enabled boolean not null default false,
  maintenance_message text not null default 'تم إيقاف المنصة حتى إشعار آخر',
  updated_at timestamptz not null default now(),
  updated_by uuid null references auth.users(id) on delete set null
);

insert into public.site_settings (id, maintenance_enabled, maintenance_message)
values (true, false, 'تم إيقاف المنصة حتى إشعار آخر')
on conflict (id) do nothing;

alter table public.site_settings enable row level security;
revoke all on table public.site_settings from public, anon, authenticated;
grant select on table public.site_settings to anon, authenticated;
grant all on table public.site_settings to service_role;

drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read
  on public.site_settings for select
  to anon, authenticated
  using (true);

commit;

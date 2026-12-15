-- Customer property requests require administrator approval before public visibility.
-- Existing requests are grandfathered as approved so the current live test data stays visible.
alter table public.property_requests
  add column if not exists moderation_status text not null default 'pending_review';

update public.property_requests
set moderation_status = 'approved'
where moderation_status = 'pending_review';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.property_requests'::regclass
      and conname = 'property_requests_moderation_status_check'
  ) then
    alter table public.property_requests
      add constraint property_requests_moderation_status_check
      check (moderation_status = any (array['pending_review','approved','rejected']::text[]));
  end if;
end $$;

create index if not exists property_requests_public_moderation_idx
  on public.property_requests (moderation_status, status, created_at desc);

create or replace function public.guard_property_request_moderation_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.is_admin(), false)
     and new.moderation_status is distinct from old.moderation_status then
    raise exception 'Only platform administrators can change request moderation status'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists property_request_moderation_guard on public.property_requests;
create trigger property_request_moderation_guard
before update of moderation_status on public.property_requests
for each row execute function public.guard_property_request_moderation_status();

drop policy if exists "authenticated read open property requests" on public.property_requests;
create policy "authenticated read approved open or own property requests"
on public.property_requests
for select to authenticated
using (
  (status = 'open' and moderation_status = 'approved')
  or created_by = (select auth.uid())
  or (select is_admin())
);

drop policy if exists "users create own property requests" on public.property_requests;
create policy "users create own pending property requests"
on public.property_requests
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and status = 'open'
  and moderation_status = 'pending_review'
);

drop policy if exists "users start response threads" on public.property_request_threads;
create policy "users start response threads on approved requests"
on public.property_request_threads
for insert to authenticated
with check (
  responder_id = (select auth.uid())
  and requester_id <> (select auth.uid())
  and status = 'open'
  and exists (
    select 1
    from public.property_requests r
    where r.id = property_request_threads.request_id
      and r.created_by = property_request_threads.requester_id
      and r.status = 'open'
      and r.moderation_status = 'approved'
  )
);

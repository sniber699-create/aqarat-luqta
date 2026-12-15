-- Customer property-request core reconstructed from the validated test schema.
-- Additive only: creates request/chat/report tables without touching existing user or listing rows.
-- The moderation and read-receipt migrations that follow add the final approval/read columns and guards.

begin;

create table if not exists public.property_requests (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 5 and 120),
  governorate text not null check (governorate = any (array['دمشق','ريف دمشق','حلب','حمص','حماة','اللاذقية','طرطوس','إدلب','درعا','السويداء','القنيطرة','دير الزور','الرقة','الحسكة']::text[])),
  area text,
  property_type text not null check (property_type = any (array['شقة','بيت','فيلا','أرض','محل تجاري','مكتب','مستودع','مزرعة']::text[])),
  deal_type text not null check (deal_type = any (array['للبيع','للإيجار']::text[])),
  budget_min numeric check (budget_min is null or budget_min >= 0),
  budget_max numeric check (budget_max is null or budget_max >= 0),
  currency text not null default '$' check (currency = any (array['ل.س','$','€']::text[])),
  details text not null check (char_length(btrim(details)) between 10 and 2000),
  status text not null default 'open' check (status = any (array['open','closed','cancelled','hidden']::text[])),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  selected_thread_id uuid,
  moderation_status text not null default 'pending_review' check (moderation_status = any (array['pending_review','approved','rejected']::text[])),
  constraint property_requests_budget_range_check check (budget_min is null or budget_max is null or budget_max >= budget_min)
);

create table if not exists public.property_request_threads (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.property_requests(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  responder_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'open' check (status = any (array['open','closed','blocked']::text[])),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_request_threads_distinct_participants check (requester_id <> responder_id),
  constraint property_request_threads_request_responder_key unique (request_id,responder_id),
  constraint property_request_threads_request_id_id_key unique (request_id,id)
);

do $block$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.property_requests'::regclass
      and conname='property_requests_selected_thread_same_request_fkey'
  ) then
    alter table public.property_requests
      add constraint property_requests_selected_thread_same_request_fkey
      foreign key (id,selected_thread_id)
      references public.property_request_threads(request_id,id)
      on update restrict on delete restrict;
  end if;
end $block$;

create table if not exists public.property_request_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.property_request_threads(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  moderation_status text not null default 'visible' check (moderation_status = any (array['visible','pending_review','blocked']::text[])),
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.property_request_reports (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid references public.property_request_threads(id) on delete set null,
  message_id uuid references public.property_request_messages(id) on delete set null,
  reported_by uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'pending' check (status = any (array['pending','reviewed','dismissed','actioned']::text[])),
  admin_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.property_chat_blocked_terms (
  id uuid primary key default gen_random_uuid(),
  term text not null unique check (char_length(btrim(term)) between 2 and 100),
  category text not null default 'other' check (category = any (array['profanity','political','religious_slogan','non_real_estate','other']::text[])),
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists property_requests_created_by_idx on public.property_requests(created_by);
create index if not exists property_requests_status_created_idx on public.property_requests(status,created_at desc);
create index if not exists property_request_threads_request_idx on public.property_request_threads(request_id,created_at desc);
create index if not exists property_request_threads_participants_idx on public.property_request_threads(requester_id,responder_id);
create index if not exists property_request_messages_thread_created_idx on public.property_request_messages(thread_id,created_at);
create index if not exists property_request_reports_status_created_idx on public.property_request_reports(status,created_at desc);

create or replace function public.property_chat_reject_blocked_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  bad_term text;
begin
  select t.term into bad_term
  from public.property_chat_blocked_terms t
  where t.is_active
    and position(lower(t.term) in lower(new.body)) > 0
  order by char_length(t.term) desc
  limit 1;

  if bad_term is not null then
    raise exception 'تتضمن الرسالة عبارة غير مسموح بها في المحادثات العقارية.';
  end if;
  return new;
end;
$function$;

drop trigger if exists property_chat_blocked_terms_before_insert on public.property_request_messages;
create trigger property_chat_blocked_terms_before_insert
before insert or update of body on public.property_request_messages
for each row execute function public.property_chat_reject_blocked_terms();

alter table public.property_requests enable row level security;
alter table public.property_request_threads enable row level security;
alter table public.property_request_messages enable row level security;
alter table public.property_request_reports enable row level security;
alter table public.property_chat_blocked_terms enable row level security;

drop policy if exists "authenticated read approved open or own property requests" on public.property_requests;
create policy "authenticated read approved open or own property requests"
on public.property_requests for select to authenticated
using ((status='open' and coalesce(moderation_status,'approved')='approved') or created_by=(select auth.uid()) or (select public.is_admin()));

drop policy if exists "users create own pending property requests" on public.property_requests;
create policy "users create own pending property requests"
on public.property_requests for insert to authenticated
with check (created_by=(select auth.uid()) and status='open');

drop policy if exists "owners and admins update property requests" on public.property_requests;
create policy "owners and admins update property requests"
on public.property_requests for update to authenticated
using (created_by=(select auth.uid()) or (select public.is_admin()))
with check (created_by=(select auth.uid()) or (select public.is_admin()));

drop policy if exists "admins delete property requests" on public.property_requests;
create policy "admins delete property requests"
on public.property_requests for delete to authenticated
using ((select public.is_admin()));

drop policy if exists "participants and admins read request threads" on public.property_request_threads;
create policy "participants and admins read request threads"
on public.property_request_threads for select to authenticated
using (requester_id=(select auth.uid()) or responder_id=(select auth.uid()) or (select public.is_admin()));

drop policy if exists "users start response threads on approved requests" on public.property_request_threads;
create policy "users start response threads on approved requests"
on public.property_request_threads for insert to authenticated
with check (
  responder_id=(select auth.uid())
  and requester_id<>(select auth.uid())
  and status='open'
  and exists (
    select 1 from public.property_requests r
    where r.id=property_request_threads.request_id
      and r.created_by=property_request_threads.requester_id
      and r.status='open'
  )
);

drop policy if exists "admins update request threads" on public.property_request_threads;
create policy "admins update request threads"
on public.property_request_threads for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "participants and admins read request messages" on public.property_request_messages;
create policy "participants and admins read request messages"
on public.property_request_messages for select to authenticated
using (
  (select public.is_admin())
  or (
    moderation_status='visible'
    and (
      sender_id=(select auth.uid())
      or exists (
        select 1 from public.property_request_threads t
        where t.id=property_request_messages.thread_id
          and (t.requester_id=(select auth.uid()) or t.responder_id=(select auth.uid()))
      )
    )
  )
);

drop policy if exists "participants send request messages" on public.property_request_messages;
create policy "participants send request messages"
on public.property_request_messages for insert to authenticated
with check (
  sender_id=(select auth.uid())
  and moderation_status='visible'
  and exists (
    select 1 from public.property_request_threads t
    where t.id=property_request_messages.thread_id
      and t.status='open'
      and (t.requester_id=(select auth.uid()) or t.responder_id=(select auth.uid()))
  )
);

drop policy if exists "admins moderate request messages" on public.property_request_messages;
create policy "admins moderate request messages"
on public.property_request_messages for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "reporters and admins read reports" on public.property_request_reports;
create policy "reporters and admins read reports"
on public.property_request_reports for select to authenticated
using (reported_by=(select auth.uid()) or (select public.is_admin()));

drop policy if exists "participants report their request conversations" on public.property_request_reports;
create policy "participants report their request conversations"
on public.property_request_reports for insert to authenticated
with check (
  reported_by=(select auth.uid())
  and status='pending'
  and thread_id is not null
  and exists (
    select 1 from public.property_request_threads t
    where t.id=property_request_reports.thread_id
      and (t.requester_id=(select auth.uid()) or t.responder_id=(select auth.uid()))
  )
  and (
    message_id is null
    or exists (
      select 1 from public.property_request_messages m
      where m.id=property_request_reports.message_id
        and m.thread_id=property_request_reports.thread_id
    )
  )
);

drop policy if exists "admins manage reports" on public.property_request_reports;
create policy "admins manage reports"
on public.property_request_reports for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "admins manage blocked chat terms" on public.property_chat_blocked_terms;
create policy "admins manage blocked chat terms"
on public.property_chat_blocked_terms for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

-- Least-privilege table grants: RLS controls rows; SQL grants constrain the available operations.
revoke all on table public.property_requests, public.property_request_threads,
  public.property_request_messages, public.property_request_reports,
  public.property_chat_blocked_terms from anon, authenticated;

grant select on public.property_requests to anon;
grant select, insert, delete on public.property_requests to authenticated;
grant update (title,governorate,area,property_type,deal_type,budget_min,budget_max,currency,details,status,updated_at,selected_thread_id)
  on public.property_requests to authenticated;

grant select, insert, update on public.property_request_threads to authenticated;
grant select, insert on public.property_request_messages to authenticated;
grant update (moderation_status,moderated_by,moderated_at) on public.property_request_messages to authenticated;
grant select, insert on public.property_request_reports to authenticated;
grant update (status,admin_note,reviewed_by,reviewed_at) on public.property_request_reports to authenticated;
grant select, insert, update, delete on public.property_chat_blocked_terms to authenticated;

grant all on table public.property_requests, public.property_request_threads,
  public.property_request_messages, public.property_request_reports,
  public.property_chat_blocked_terms to service_role;

commit;

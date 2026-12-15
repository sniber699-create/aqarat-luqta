-- DRAFT ONLY — prepared for review against test project aapduimdllxsqgohmnad.
-- DO NOT APPLY TO PRODUCTION until Edge Function/UI integration and final release review.
-- This migration intentionally does not touch Auth settings, existing user roles, or user/listing data.

begin;

-- Role support. Existing admin/member values remain unchanged.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role = any (array['member'::text, 'admin'::text, 'ad_moderator'::text]));

create or replace function public.is_ad_moderator()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'ad_moderator'
  );
$$;
grant execute on function public.is_ad_moderator() to authenticated;

-- Keep ad moderators completely separate from office membership.
-- This protects the boundary even if an office invitation is attempted after role assignment.
create or replace function public.guard_ad_moderator_profile_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $guard$
begin
  if new.role = 'ad_moderator' and exists (
    select 1
    from public.office_members om
    where om.user_id = new.id
      and om.status in ('invited','active','suspended')
  ) then
    raise exception 'An ad moderator cannot hold an office membership or pending invitation.';
  end if;
  return new;
end;
$guard$;

create or replace function public.guard_ad_moderator_office_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $guard$
begin
  if new.status in ('invited','active','suspended') and exists (
    select 1
    from public.profiles p
    where p.id = new.user_id
      and p.role = 'ad_moderator'
  ) then
    raise exception 'An ad moderator cannot be added to an office.';
  end if;
  return new;
end;
$guard$;

drop trigger if exists guard_ad_moderator_profile_role_trigger on public.profiles;
create trigger guard_ad_moderator_profile_role_trigger
  before insert or update of role on public.profiles
  for each row execute function public.guard_ad_moderator_profile_role();

drop trigger if exists guard_ad_moderator_office_member_trigger on public.office_members;
create trigger guard_ad_moderator_office_member_trigger
  before insert or update of user_id, status on public.office_members
  for each row execute function public.guard_ad_moderator_office_member();

-- Owner-declared sale/rent completion audit fields.
alter table public.listings
  add column if not exists sold_at timestamptz,
  add column if not exists sold_by uuid references auth.users(id) on delete set null,
  add column if not exists rented_at timestamptz,
  add column if not exists rented_by uuid references auth.users(id) on delete set null;

alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings
  add constraint listings_status_check
  check (status = any (array['pending'::text, 'published'::text, 'rejected'::text, 'paused'::text, 'sold'::text, 'rented'::text]));

create table if not exists public.listing_completions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  completion_type text not null check (completion_type = any (array['sold'::text, 'rented'::text])),
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz not null default now(),
  listing_title text not null,
  governorate text not null,
  area text,
  deal_type text not null,
  price numeric,
  currency text,
  owner_id uuid references auth.users(id) on delete set null,
  office_id uuid references public.offices(id) on delete set null
);
create index if not exists listing_completions_listing_idx on public.listing_completions (listing_id, completed_at desc);
create index if not exists listing_completions_type_date_idx on public.listing_completions (completion_type, completed_at desc);
create index if not exists listing_completions_completed_by_idx on public.listing_completions (completed_by);
create index if not exists listing_completions_office_id_idx on public.listing_completions (office_id);
create index if not exists listing_completions_owner_id_idx on public.listing_completions (owner_id);

alter table public.listing_completions enable row level security;
drop policy if exists "admins read listing completions" on public.listing_completions;
create policy "admins read listing completions"
  on public.listing_completions for select to authenticated
  using (public.is_admin());
grant select on public.listing_completions to authenticated;
-- Inserts/updates are reserved for the trusted Edge Function service role. Sale/rent status is recorded only by owner_complete_listing.

create or replace function public.guard_listing_completion_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.is_admin() then
    if new.status in ('sold','rented')
       or (old.status in ('sold','rented') and new.status is distinct from old.status)
       or new.sold_at is distinct from old.sold_at
       or new.sold_by is distinct from old.sold_by
       or new.rented_at is distinct from old.rented_at
       or new.rented_by is distinct from old.rented_by then
      raise exception 'Only trusted server operations can change sale or rental completion status.';
    end if;
  end if;
  return new;
end;
$$;
-- Replace the canonical trigger name used in the test schema; also remove the draft alias
-- so applying this migration to either schema cannot leave duplicate guard triggers.
drop trigger if exists guard_listing_completion_fields on public.listings;
drop trigger if exists guard_listing_completion_fields_trigger on public.listings;
create trigger guard_listing_completion_fields
  before update on public.listings
  for each row execute function public.guard_listing_completion_fields();

-- User suspension audit/current state. No direct authenticated policies or grants:
-- all writes and reads are mediated by the admin-api Edge Function.
create table if not exists public.user_moderation (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'active' check (status = any (array['active'::text, 'suspended'::text])),
  reason text not null default '',
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists user_moderation_changed_by_idx on public.user_moderation (changed_by);
alter table public.user_moderation enable row level security;

-- Private admin-to-user conversations.
create table if not exists public.admin_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  subject text not null default 'رسالة من إدارة المنصة',
  status text not null default 'open' check (status = any (array['open'::text, 'closed'::text])),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  category text not null default 'استفسار',
  constraint admin_conversations_subject_check
    check (char_length(btrim(subject)) >= 2 and char_length(btrim(subject)) <= 160)
);
alter table public.admin_conversations
  add column if not exists category text not null default 'استفسار';
create index if not exists admin_conversations_created_by_idx on public.admin_conversations (created_by);
create index if not exists admin_conversations_user_updated_idx on public.admin_conversations (user_id, updated_at desc);
alter table public.admin_conversations enable row level security;

drop policy if exists "admin conversations visible to admin or owner" on public.admin_conversations;
create policy "admin conversations visible to admin or owner"
  on public.admin_conversations for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));

drop policy if exists "admins or owners create admin conversations" on public.admin_conversations;
create policy "admins or owners create admin conversations"
  on public.admin_conversations for insert to authenticated
  with check (
    (public.is_admin() and created_by = (select auth.uid()))
    or (user_id = (select auth.uid()) and created_by = (select auth.uid()))
  );

drop policy if exists "admins and owners update conversation activity" on public.admin_conversations;
create policy "admins and owners update conversation activity"
  on public.admin_conversations for update to authenticated
  using (public.is_admin() or user_id = (select auth.uid()))
  with check (public.is_admin() or user_id = (select auth.uid()));

grant select, insert on public.admin_conversations to authenticated;
grant update (updated_at) on public.admin_conversations to authenticated;

-- Private messages and optional media metadata.
create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.admin_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) >= 1 and char_length(btrim(body)) <= 3000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  attachments jsonb not null default '[]'::jsonb
);
alter table public.admin_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb;
create index if not exists admin_messages_conversation_created_idx on public.admin_messages (conversation_id, created_at);
create index if not exists admin_messages_sender_id_idx on public.admin_messages (sender_id);
alter table public.admin_messages enable row level security;

drop policy if exists "admin messages visible to admin or owner" on public.admin_messages;
create policy "admin messages visible to admin or owner"
  on public.admin_messages for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.admin_conversations c
      where c.id = admin_messages.conversation_id
        and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "admin and conversation owner can send" on public.admin_messages;
create policy "admin and conversation owner can send"
  on public.admin_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.admin_conversations c
      where c.id = admin_messages.conversation_id
        and c.status = 'open'
        and (public.is_admin() or c.user_id = (select auth.uid()))
    )
  );

drop policy if exists "recipient marks admin message read" on public.admin_messages;
create policy "recipient marks admin message read"
  on public.admin_messages for update to authenticated
  using (
    sender_id <> (select auth.uid())
    and (
      public.is_admin()
      or exists (
        select 1 from public.admin_conversations c
        where c.id = admin_messages.conversation_id
          and c.user_id = (select auth.uid())
      )
    )
  )
  with check (
    sender_id <> (select auth.uid())
    and (
      public.is_admin()
      or exists (
        select 1 from public.admin_conversations c
        where c.id = admin_messages.conversation_id
          and c.user_id = (select auth.uid())
      )
    )
  );

grant select, insert on public.admin_messages to authenticated;
grant update (read_at) on public.admin_messages to authenticated;

-- Private media bucket; never public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admin-private-messages',
  'admin-private-messages',
  false,
  20971520,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "private admin message attachments read" on storage.objects;
create policy "private admin message attachments read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'admin-private-messages'
    and exists (
      select 1 from public.admin_conversations c
      where c.id::text = (storage.foldername(objects.name))[2]
        and (c.user_id = (select auth.uid()) or public.is_admin())
    )
  );

drop policy if exists "private admin message attachments upload" on storage.objects;
create policy "private admin message attachments upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'admin-private-messages'
    and (
      (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
          select 1 from public.admin_conversations c
          where c.id::text = (storage.foldername(objects.name))[2]
            and c.user_id = (select auth.uid())
            and c.status = 'open'
        )
      )
      or
      (
        (storage.foldername(name))[1] = 'admin'
        and public.is_admin()
        and exists (
          select 1 from public.admin_conversations c
          where c.id::text = (storage.foldername(objects.name))[2]
            and c.status = 'open'
        )
      )
    )
  );

-- Supabase default privileges may grant broad table privileges to authenticated.
-- RLS does not protect against TRUNCATE, and table-level DELETE/TRIGGER grants
-- are unnecessary here. Remove broad defaults and grant only the intended operations.
revoke all privileges on table public.listing_completions from anon, authenticated;
grant select on table public.listing_completions to authenticated;
grant all privileges on table public.listing_completions to service_role;

revoke all privileges on table public.user_moderation from anon, authenticated;
grant all privileges on table public.user_moderation to service_role;

revoke all privileges on table public.admin_conversations from anon, authenticated;
grant select, insert on table public.admin_conversations to authenticated;
grant update (updated_at) on table public.admin_conversations to authenticated;
grant all privileges on table public.admin_conversations to service_role;

revoke all privileges on table public.admin_messages from anon, authenticated;
grant select, insert on table public.admin_messages to authenticated;
grant update (read_at) on table public.admin_messages to authenticated;
grant all privileges on table public.admin_messages to service_role;

commit;

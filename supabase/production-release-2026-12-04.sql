-- عقارات لقطة — ترحيلات الإنتاج المجمعة
-- مخصص حصراً لمشروع الإنتاج lslcprusixcatigmaoza.
-- يتحقق هذا الملف من سجل الترحيلات قبل أي تغيير، ويُدخل إصدارات الترحيل في السجل
-- داخل المعاملة نفسها. لا تشغّله قبل إغلاق بوابات الاختبار وموافقة صاحب المنصة.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $guard$
declare
  expected_versions text[] := array[
    '20261203050846',
    '20261203053100',
    '20261203053104',
    '20261203053109',
    '20261203053726',
    '20261203074735'
  ];
  matched_versions integer;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'Migration ledger is missing; refusing to continue.';
  end if;

  select count(*) into matched_versions
  from supabase_migrations.schema_migrations
  where version = any(expected_versions);

  if matched_versions <> 6 then
    raise exception 'This SQL is for production only. Expected six known production migration versions; found %.', matched_versions;
  end if;

  if to_regclass('public.sponsored_ads') is null
     or to_regclass('public.listings') is null
     or to_regclass('public.offices') is null
     or to_regclass('storage.buckets') is null then
    raise exception 'Required production tables are missing; refusing to continue.';
  end if;

  if to_regprocedure('public.is_admin()') is null
     or to_regprocedure('public.is_office_member(uuid)') is null
     or to_regprocedure('public.is_office_manager(uuid)') is null then
    raise exception 'Required authorization helpers are missing; refusing to continue.';
  end if;
end
$guard$;

-- 1) sponsored_ads_activation_requires_creative
-- Block activation without final creative material.
do $creative$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sponsored_ads_active_requires_final_creative'
      and conrelid = 'public.sponsored_ads'::regclass
  ) then
    alter table public.sponsored_ads
      add constraint sponsored_ads_active_requires_final_creative
      check (
        status <> 'active'
        or (
          (creative_type = 'text'
            and content_text is not null
            and char_length(btrim(content_text)) >= 3)
          or
          (creative_type in ('image', 'video')
            and (creative_storage_path is not null or creative_url is not null))
        )
      );
  end if;
end
$creative$;

-- 2) private_draft_image_bucket
-- Keep published images public; draft images use a separate private bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'property-images-draft',
  'property-images-draft',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "draft images owner or admin read" on storage.objects;
create policy "draft images owner or admin read"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'property-images-draft'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
  )
);

drop policy if exists "draft images owner upload" on storage.objects;
create policy "draft images owner upload"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'property-images-draft'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "draft images owner or admin delete" on storage.objects;
create policy "draft images owner or admin delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'property-images-draft'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
  )
);

-- 3) lock_listing_publication_to_admin
-- Non-admin users may return an edited listing to pending, but cannot publish/reject it.
create or replace function public.guard_listing_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if public.is_admin() then
    return new;
  end if;

  if new.status is distinct from old.status and new.status <> 'pending' then
    raise exception 'Only a platform admin can publish or reject listings';
  end if;

  if old.office_id is not null then
    new.whatsapp := null;
  end if;

  if new.owner_id is distinct from old.owner_id
     or new.office_id is distinct from old.office_id
     or new.assigned_to is distinct from old.assigned_to then
    raise exception 'Only trusted server operations can change listing ownership or assignment';
  end if;

  if old.office_id is null and old.owner_id = (select auth.uid()) then
    return new;
  end if;

  if old.office_id is not null
     and (old.assigned_to = (select auth.uid()) or public.is_office_manager(old.office_id)) then
    return new;
  end if;

  raise exception 'Not allowed to change this listing';
end;
$function$;

drop policy if exists rls_boundary_listings_update on public.listings;
create policy rls_boundary_listings_update
on public.listings
as restrictive
for update
to authenticated
using (
  public.is_admin()
  or (office_id is null and owner_id = (select auth.uid()))
  or (office_id is not null and assigned_to = (select auth.uid()) and public.is_office_member(office_id))
  or (office_id is not null and public.is_office_manager(office_id))
)
with check (
  public.is_admin()
  or status = 'pending'
);

-- Record the three versions so future Supabase CLI pushes do not replay them.
insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261203233537', 'sponsored_ads_activation_requires_creative'),
  ('20261204032321', 'private_draft_image_bucket'),
  ('20261204032654', 'lock_listing_publication_to_admin')
on conflict (version) do nothing;

-- Verify the complete release gate before committing any changes.
do $verify$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sponsored_ads_active_requires_final_creative'
      and conrelid = 'public.sponsored_ads'::regclass
  ) then
    raise exception 'Sponsored creative activation constraint was not created.';
  end if;

  if not exists (
    select 1 from storage.buckets
    where id = 'property-images-draft'
      and public = false
      and file_size_limit = 5242880
  ) then
    raise exception 'Private draft image bucket is not configured as expected.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'draft images owner or admin read'
  ) then
    raise exception 'Draft image read policy is missing.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'listings'
      and policyname = 'rls_boundary_listings_update'
  ) then
    raise exception 'Listing update boundary policy is missing.';
  end if;

  if (
    select count(*) from supabase_migrations.schema_migrations
    where version in ('20261203233537','20261204032321','20261204032654')
  ) <> 3 then
    raise exception 'Migration ledger entries were not recorded.';
  end if;
end
$verify$;

commit;

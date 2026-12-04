-- Shared private draft-image bucket name for QA and production.
-- Apply in each Supabase project before deploying code that references this bucket.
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

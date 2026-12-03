begin;
alter table public.sponsored_ads
  add column if not exists requested_by uuid references auth.users(id) on delete set null;
create index if not exists sponsored_ads_requested_by_idx
  on public.sponsored_ads(requested_by);
commit;

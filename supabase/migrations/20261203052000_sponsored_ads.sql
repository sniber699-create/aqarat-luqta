begin;

create table if not exists public.sponsored_ads (
  id uuid primary key default gen_random_uuid(),
  advertiser_name text not null check (char_length(btrim(advertiser_name)) between 2 and 120),
  advertiser_email text,
  contact_phone text not null check (char_length(regexp_replace(contact_phone,'[^0-9+]','','g')) between 6 and 40),
  whatsapp text,
  category text not null default 'other' check (category in ('real_estate','clothing','perfumes','services','other')),
  creative_type text not null check (creative_type in ('image','video','text')),
  title text not null check (char_length(btrim(title)) between 2 and 140),
  content_text text,
  creative_storage_path text,
  creative_url text,
  target_url text,
  needs_design boolean not null default false,
  requested_placement text,
  placement text check (placement in ('home_top','home_middle','home_bottom')),
  requested_duration_days integer check (requested_duration_days is null or requested_duration_days between 1 and 365),
  duration_days integer check (duration_days is null or duration_days between 1 and 365),
  price numeric(12,2) check (price is null or price >= 0),
  currency text not null default 'ل.س' check (currency in ('ل.س','$','€')),
  status text not null default 'pending_review' check (status in ('pending_review','approved','active','paused','rejected','expired')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid')),
  starts_at timestamptz,
  ends_at timestamptz,
  admin_notes text,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sponsored_ads_active_requires_payment check (
    status <> 'active' or (
      payment_status = 'paid' and price is not null and price > 0 and placement is not null
      and starts_at is not null and ends_at is not null and ends_at > starts_at
    )
  ),
  constraint sponsored_ads_creative_present check (
    (creative_type = 'text' and content_text is not null and char_length(btrim(content_text)) >= 3) or (creative_type <> 'text' and (needs_design = true or creative_storage_path is not null or creative_url is not null))
  )
);

create index if not exists sponsored_ads_status_dates_idx
  on public.sponsored_ads(status, starts_at, ends_at);
create index if not exists sponsored_ads_created_at_idx
  on public.sponsored_ads(created_at desc);

alter table public.sponsored_ads enable row level security;
revoke all on table public.sponsored_ads from anon, authenticated;
grant all on table public.sponsored_ads to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sponsored-ads',
  'sponsored-ads',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','video/mp4','video/webm']
)
on conflict (id) do update set
  public=false,
  file_size_limit=10485760,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','video/mp4','video/webm'];

commit;

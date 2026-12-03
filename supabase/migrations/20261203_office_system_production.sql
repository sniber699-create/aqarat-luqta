-- Aqarat Luqta production transfer migration
-- Schema and security only: no test users, listings, offices, or visit rows are copied.
-- Reviewed from the tested environment; preserve production rows.
begin;

-- Source migration: reviewed9_office_system
-- عقارات لقطة | إضافة نظام المكاتب العقارية
begin;
create extension if not exists pgcrypto;
create table if not exists public.offices (
 id uuid primary key default gen_random_uuid(),
 name text not null check(char_length(name) between 2 and 120),
 slug text not null unique check(slug ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
 description text not null default '', logo_url text, cover_url text, contact_phone text, whatsapp text,
 is_public boolean not null default true,
 status text not null default 'active' check(status in ('active','suspended','closed')),
 plan_code text not null default 'free_forever' check(plan_code ~ '^[a-z0-9_]{2,40}$'),
 subscription_status text not null default 'active' check(subscription_status in ('active','trialing','past_due','canceled','expired','free')),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.offices drop constraint if exists offices_plan_code_check;
alter table public.offices add constraint offices_plan_code_check check(plan_code ~ '^[a-z0-9_]{2,40}$');
alter table public.offices drop constraint if exists offices_subscription_status_check;
alter table public.offices add constraint offices_subscription_status_check check(subscription_status in ('active','trialing','past_due','canceled','expired','free'));
create index if not exists offices_status_public_idx on public.offices(status,is_public);
create index if not exists offices_created_at_idx on public.offices(created_at desc);
create table if not exists public.office_members (
 id uuid primary key default gen_random_uuid(),
 office_id uuid not null references public.offices(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 member_role text not null check(member_role in ('manager','employee')),
 status text not null default 'invited' check(status in ('invited','active','suspended','removed')),
 invited_email text, invited_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), accepted_at timestamptz, updated_at timestamptz not null default now(),
 unique(office_id,user_id)
);
create unique index if not exists office_members_one_current_office_per_user on public.office_members(user_id) where status in ('invited','active','suspended');
create unique index if not exists office_members_one_manager_per_office on public.office_members(office_id) where member_role='manager' and status in ('invited','active','suspended');
create index if not exists office_members_office_status_idx on public.office_members(office_id,status);
create index if not exists office_members_user_status_idx on public.office_members(user_id,status);
alter table public.listings add column if not exists office_id uuid references public.offices(id) on delete set null;
alter table public.listings add column if not exists assigned_to uuid references auth.users(id) on delete set null;
alter table public.listings add column if not exists floor text;
alter table public.listings add column if not exists ownership_type text;
alter table public.listings add column if not exists salon_count integer;
alter table public.listings add column if not exists balcony text;
create index if not exists listings_office_status_created_idx on public.listings(office_id,status,created_at desc);
create index if not exists listings_assigned_to_idx on public.listings(assigned_to,created_at desc);
create table if not exists public.office_listing_private_contacts (
 listing_id uuid primary key references public.listings(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete restrict,
 whatsapp text not null, created_at timestamptz not null default now()
);
alter table public.office_listing_private_contacts enable row level security;
revoke all on public.office_listing_private_contacts from public,anon,authenticated;
grant all on public.office_listing_private_contacts to service_role;
create or replace function public.store_office_listing_private_contact()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.office_id is not null and nullif(btrim(coalesce(new.whatsapp,'')),'') is not null then
  insert into public.office_listing_private_contacts(listing_id,owner_id,whatsapp)
  values(new.id,new.owner_id,new.whatsapp)
  on conflict(listing_id) do update set owner_id=excluded.owner_id,whatsapp=excluded.whatsapp;
  update public.listings set whatsapp=null where id=new.id;
 end if;
 return new;
end; $$;
revoke all on function public.store_office_listing_private_contact() from public,anon,authenticated;
drop trigger if exists store_office_listing_private_contact_trigger on public.listings;
create trigger store_office_listing_private_contact_trigger after insert on public.listings for each row execute function public.store_office_listing_private_contact();
create or replace function public.cleanup_office_listing_private_contact()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.office_id is not null and new.office_id is null then
  delete from public.office_listing_private_contacts where listing_id=old.id;
 end if;
 return new;
end; $$;
revoke all on function public.cleanup_office_listing_private_contact() from public,anon,authenticated;
drop trigger if exists cleanup_office_listing_private_contact_trigger on public.listings;
create trigger cleanup_office_listing_private_contact_trigger after update on public.listings for each row execute function public.cleanup_office_listing_private_contact();
create or replace function public.current_active_office_id()
returns uuid language sql stable security definer set search_path='' as $$
 select om.office_id from public.office_members om join public.offices o on o.id=om.office_id
 where om.user_id=(select auth.uid()) and om.status='active' and o.status='active'
 order by om.created_at desc limit 1;
$$;
create or replace function public.is_office_member(p_office_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.office_members om join public.offices o on o.id=om.office_id
 where om.office_id=p_office_id and om.user_id=(select auth.uid()) and om.member_role in ('manager','employee')
 and om.status='active' and o.status='active');
$$;
create or replace function public.is_office_manager(p_office_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.office_members om join public.offices o on o.id=om.office_id
 where om.office_id=p_office_id and om.user_id=(select auth.uid()) and om.member_role='manager'
 and om.status='active' and o.status='active');
$$;
create or replace function public.is_public_office(p_office_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.offices o where o.id=p_office_id and o.status='active' and o.is_public=true);
$$;
revoke all on function public.current_active_office_id() from public;
revoke all on function public.is_office_member(uuid) from public;
revoke all on function public.is_office_manager(uuid) from public;
revoke all on function public.is_public_office(uuid) from public;
grant execute on function public.current_active_office_id() to authenticated;
grant execute on function public.is_office_member(uuid) to anon,authenticated;
grant execute on function public.is_office_manager(uuid) to anon,authenticated;
grant execute on function public.is_public_office(uuid) to anon,authenticated;
create table if not exists public.office_listing_delete_requests (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid references public.listings(id) on delete set null,
 office_id uuid not null references public.offices(id) on delete restrict,
 requested_by uuid not null references auth.users(id) on delete restrict,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reason text not null default '', requested_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id) on delete set null, reviewed_at timestamptz, review_note text
);
create index if not exists office_delete_requests_office_status_idx on public.office_listing_delete_requests(office_id,status,requested_at desc);
create unique index if not exists office_one_pending_delete_request_per_listing on public.office_listing_delete_requests(listing_id) where status='pending' and listing_id is not null;
grant select,update,delete on table public.listings to service_role;
grant select,insert,update,delete on table public.offices to service_role;
grant select,insert,update on table public.office_members to service_role;
grant select,insert,update on table public.office_listing_delete_requests to service_role;
alter table public.office_listing_delete_requests enable row level security;
revoke all on public.office_listing_delete_requests from anon,authenticated;
grant all on public.office_listing_delete_requests to service_role;
grant select on public.office_listing_delete_requests to authenticated;
drop policy if exists "office managers read delete requests" on public.office_listing_delete_requests;
create policy "office managers read delete requests" on public.office_listing_delete_requests for select to authenticated using(public.is_office_manager(office_id));
drop policy if exists "employees create own delete requests" on public.office_listing_delete_requests;
create policy "employees create own delete requests" on public.office_listing_delete_requests for insert to authenticated
with check(requested_by=(select auth.uid()) and status='pending' and exists(
 select 1 from public.listings l where l.id=listing_id and l.office_id=office_listing_delete_requests.office_id
 and l.assigned_to=(select auth.uid()) and public.is_office_member(l.office_id)));
create or replace function public.review_office_listing_delete_request(
 p_request_id uuid,p_office_id uuid,p_reviewer_id uuid,p_decision text,p_note text default ''
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_request public.office_listing_delete_requests%rowtype; v_deleted integer:=0;
begin
 if p_decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
 select * into v_request from public.office_listing_delete_requests where id=p_request_id and office_id=p_office_id and status='pending' for update;
 if not found then raise exception 'طلب الحذف غير موجود أو تمت معالجته مسبقاً'; end if;
 if p_decision='approved' then
  if v_request.listing_id is null then raise exception 'الإعلان لم يعد موجوداً'; end if;
  delete from public.listings where id=v_request.listing_id and office_id=p_office_id;
  get diagnostics v_deleted=row_count;
  if v_deleted=0 then raise exception 'تعذر العثور على الإعلان ضمن المكتب'; end if;
 end if;
 update public.office_listing_delete_requests set status=p_decision,reviewed_by=p_reviewer_id,reviewed_at=now(),review_note=left(coalesce(p_note,''),500) where id=p_request_id;
 return jsonb_build_object('ok',true,'status',p_decision);
end; $$;
revoke all on function public.review_office_listing_delete_request(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_office_listing_delete_request(uuid,uuid,uuid,text,text) to service_role;
create or replace function public.attach_office_to_new_listing()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_office_id uuid;
begin
 if coalesce(auth.role(),'')='service_role' then return new; end if;
 if (select auth.uid()) is null then new.office_id:=null; new.assigned_to:=null; return new; end if;
 select om.office_id into v_office_id from public.office_members om join public.offices o on o.id=om.office_id
 where om.user_id=(select auth.uid()) and om.status='active' and o.status='active' limit 1;
 if v_office_id is not null then new.office_id:=v_office_id; new.assigned_to:=(select auth.uid());
 else new.office_id:=null; new.assigned_to:=null; end if;
 return new;
end; $$;
drop trigger if exists attach_office_to_new_listing_trigger on public.listings;
create trigger attach_office_to_new_listing_trigger before insert on public.listings for each row execute function public.attach_office_to_new_listing();
create or replace function public.guard_listing_status()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'')='service_role' then return new; end if;
 if public.is_admin() then return new; end if;
 if new.status is distinct from old.status then raise exception 'Only a platform admin can change listing status'; end if;
 if old.office_id is not null then new.whatsapp:=null; end if;
 if new.owner_id is distinct from old.owner_id or new.office_id is distinct from old.office_id or new.assigned_to is distinct from old.assigned_to then
  raise exception 'Only trusted server operations can change listing ownership or assignment';
 end if;
 if old.office_id is null and old.owner_id=(select auth.uid()) then return new; end if;
 if old.office_id is not null and (old.assigned_to=(select auth.uid()) or public.is_office_manager(old.office_id)) then return new; end if;
 raise exception 'Not allowed to change this listing';
end; $$;
drop trigger if exists guard_listing_status_trigger on public.listings;
create trigger guard_listing_status_trigger before update on public.listings for each row execute function public.guard_listing_status();
alter table public.offices enable row level security;
alter table public.office_members enable row level security;
drop policy if exists "public office profiles are readable" on public.offices;
create policy "public office profiles are readable" on public.offices for select to anon,authenticated
using((status='active' and is_public=true) or public.is_admin() or public.is_office_manager(id));
drop policy if exists "members read own office membership" on public.office_members;
create policy "members read own office membership" on public.office_members for select to authenticated
using(user_id=(select auth.uid()) or public.is_admin() or public.is_office_manager(office_id));
revoke all on public.offices from anon,authenticated;
revoke all on public.office_members from anon,authenticated;
grant select(id,name,slug,description,logo_url,cover_url,contact_phone,whatsapp) on public.offices to anon,authenticated;
grant select(id,office_id,user_id,member_role,status,invited_email,invited_by,created_at,accepted_at,updated_at) on public.office_members to authenticated;
drop policy if exists "published listings are public" on public.listings;
drop policy if exists "owners update own listings" on public.listings;
drop policy if exists "owners or admins delete listings" on public.listings;
drop policy if exists "members create own pending listings" on public.listings;
drop policy if exists "owners and office managers update listings" on public.listings;
drop policy if exists "owners and office managers delete listings" on public.listings;
create policy "published listings are public" on public.listings for select to anon,authenticated using(
 (status='published' and (office_id is null or public.is_public_office(office_id))) or public.is_admin()
 or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)));
create policy "members create own pending listings" on public.listings for insert to authenticated with check(
 owner_id=(select auth.uid()) and status='pending' and
 ((office_id is null and assigned_to is null) or (office_id=public.current_active_office_id() and assigned_to=(select auth.uid()))));
create policy "owners and office managers update listings" on public.listings for update to authenticated
using(public.is_admin() or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)))
with check(public.is_admin() or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)));
create policy "owners and office managers delete listings" on public.listings for delete to authenticated
using(public.is_admin() or (office_id is null and owner_id=(select auth.uid())) or (office_id is not null and public.is_office_manager(office_id)));
revoke select on public.listings from anon;
revoke select(owner_id) on table public.listings from anon;
revoke truncate,trigger on table public.listings from anon,authenticated;
grant select(id,title,governorate,area,property_type,deal_type,price,currency,area_m2,rooms,whatsapp,description,images,status,created_at,updated_at,office_id,floor,ownership_type,salon_count,balcony) on public.listings to anon;
create or replace function public.get_public_offices()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'slug',o.slug,'logo_url',o.logo_url,'cover_url',o.cover_url,'contact_phone',o.contact_phone,'whatsapp',o.whatsapp) order by o.created_at desc),'[]'::jsonb)
 from public.offices o where o.status='active' and o.is_public=true;
$$;
create or replace function public.get_public_office_by_slug(p_slug text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_office public.offices%rowtype; v_listings jsonb;
begin
 select * into v_office from public.offices where slug=lower(trim(p_slug)) and status='active' and is_public=true;
 if not found then return null; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',l.id,'title',l.title,'governorate',l.governorate,'area',l.area,'property_type',l.property_type,'deal_type',l.deal_type,
 'price',l.price,'currency',l.currency,'area_m2',l.area_m2,'rooms',l.rooms,'floor',l.floor,'ownership_type',l.ownership_type,
 'salon_count',l.salon_count,'balcony',l.balcony,'whatsapp',v_office.whatsapp,'description',l.description,'images',l.images,'created_at',l.created_at
 ) order by l.created_at desc),'[]'::jsonb) into v_listings
 from public.listings l where l.office_id=v_office.id and l.status='published';
 return jsonb_build_object('office',jsonb_build_object('id',v_office.id,'name',v_office.name,'slug',v_office.slug,
 'description',v_office.description,'logo_url',v_office.logo_url,'cover_url',v_office.cover_url,'contact_phone',v_office.contact_phone,'whatsapp',v_office.whatsapp),'listings',v_listings);
end; $$;
revoke all on function public.get_public_offices() from public;
revoke all on function public.get_public_office_by_slug(text) from public;
grant execute on function public.get_public_offices() to anon,authenticated;
grant execute on function public.get_public_office_by_slug(text) to anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('office-assets','office-assets',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists "public read office assets" on storage.objects;
create policy "public read office assets" on storage.objects for select to anon,authenticated using(bucket_id='office-assets');
drop policy if exists "office managers upload office assets" on storage.objects;
create policy "office managers upload office assets" on storage.objects for insert to authenticated with check(
 bucket_id='office-assets' and case when (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end);
drop policy if exists "office managers update office assets" on storage.objects;
create policy "office managers update office assets" on storage.objects for update to authenticated
using(bucket_id='office-assets' and case when (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end)
with check(bucket_id='office-assets' and case when (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end);
drop policy if exists "office managers delete office assets" on storage.objects;
create policy "office managers delete office assets" on storage.objects for delete to authenticated
using(bucket_id='office-assets' and case when (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end);

-- Source migration: reviewed9_concurrency_fix_441
create or replace function public.manager_set_member_status_safe(p_office_id uuid,p_member_id uuid,p_next_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.office_members%rowtype; v_count bigint;
begin
 if p_next_status not in ('active','suspended','removed') then return jsonb_build_object('ok',false,'status',400,'error','طلب تغيير حالة العضوية غير صحيح.'); end if;
 select * into v_member from public.office_members where id=p_member_id and office_id=p_office_id for update;
 if not found then return jsonb_build_object('ok',false,'status',404,'error','لم يتم العثور على الموظف في مكتبك.'); end if;
 if v_member.member_role<>'employee' then return jsonb_build_object('ok',false,'status',403,'error','لا يمكن تغيير عضوية مدير المكتب من هذه الشاشة.'); end if;
 if p_next_status='active' and v_member.status<>'suspended' then return jsonb_build_object('ok',false,'status',409,'error','لا يمكن تفعيل هذه العضوية بهذه الطريقة. الدعوة الجديدة يجب أن يقبلها الموظف بنفسه.'); end if;
 if p_next_status='suspended' and v_member.status<>'active' then return jsonb_build_object('ok',false,'status',409,'error','يمكن إيقاف الموظف بعد قبول الدعوة وتفعيل عضويته فقط.'); end if;
 if p_next_status='removed' and v_member.status<>'removed' then
  select count(*) into v_count from public.listings where office_id=p_office_id and assigned_to=v_member.user_id;
  if v_count>0 then return jsonb_build_object('ok',false,'status',409,'error',format('لا يمكن إزالة الموظف قبل نقل أو إعادة %s إعلاناً مسنداً إليه.',v_count)); end if;
 end if;
 update public.office_members set status=p_next_status,updated_at=now() where id=p_member_id and office_id=p_office_id;
 return jsonb_build_object('ok',true,'message','تم تحديث حالة عضوية الموظف.');
end; $$;
create or replace function public.manager_reassign_listing_safe(p_office_id uuid,p_listing_id uuid,p_target_user_id uuid default null,p_return_to_owner boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.office_members%rowtype; v_listing public.listings%rowtype; v_whatsapp text;
begin
 if p_listing_id is null or (not p_return_to_owner and p_target_user_id is null) then return jsonb_build_object('ok',false,'status',400,'error','اختر إعلاناً وموظفاً جديداً أو اختر إعادته إلى صاحبه.'); end if;
 if p_return_to_owner then
  perform 1 from public.office_members where office_id=p_office_id and member_role='employee' order by user_id for update;
 else
  select * into v_member from public.office_members where office_id=p_office_id and user_id=p_target_user_id and member_role='employee' for update;
  if not found or v_member.status<>'active' then return jsonb_build_object('ok',false,'status',409,'error','الموظف الجديد ليس عضواً فعّالاً في مكتبك.'); end if;
 end if;
 select * into v_listing from public.listings where id=p_listing_id and office_id=p_office_id for update;
 if not found then return jsonb_build_object('ok',false,'status',404,'error','الإعلان غير موجود ضمن إعلانات مكتبك.'); end if;
 if p_return_to_owner then
  select whatsapp into v_whatsapp from public.office_listing_private_contacts where listing_id=p_listing_id;
  update public.listings set office_id=null,assigned_to=null,whatsapp=v_whatsapp,updated_at=now() where id=p_listing_id and office_id=p_office_id;
  return jsonb_build_object('ok',true,'message','أُعيد الإعلان إلى حساب صاحبه كإعلان شخصي مع استعادة رقم التواصل الأصلي.');
 end if;
 update public.listings set assigned_to=p_target_user_id,updated_at=now() where id=p_listing_id and office_id=p_office_id;
 return jsonb_build_object('ok',true,'message','تم إسناد الإعلان إلى الموظف الجديد.');
end; $$;
revoke all on function public.manager_set_member_status_safe(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.manager_reassign_listing_safe(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.manager_set_member_status_safe(uuid,uuid,text) to service_role;
grant execute on function public.manager_reassign_listing_safe(uuid,uuid,uuid,boolean) to service_role;

-- Source migration: reviewed9_concurrency_fix_442
create or replace function public.attach_office_to_new_listing()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_office_id uuid;
begin
 if coalesce(auth.role(),'')='service_role' then return new; end if;
 if (select auth.uid()) is null then new.office_id:=null; new.assigned_to:=null; return new; end if;
 select om.office_id into v_office_id from public.office_members om join public.offices o on o.id=om.office_id
 where om.user_id=(select auth.uid()) and om.status='active' and o.status='active'
 order by om.created_at desc limit 1 for share of om;
 if v_office_id is not null then new.office_id:=v_office_id; new.assigned_to:=(select auth.uid());
 else new.office_id:=null; new.assigned_to:=null; end if;
 return new;
end; $$;
revoke all on function public.attach_office_to_new_listing() from public,anon,authenticated;

-- Source migration: reviewed9_security_hardening_443
revoke all on table public.listings from public,anon;
revoke select(owner_id) on table public.listings from public,anon;
revoke truncate,trigger on table public.listings from public,anon,authenticated;
revoke all on table public.offices from public,anon,authenticated;
revoke all on table public.office_members from public,anon,authenticated;
revoke all on table public.office_listing_delete_requests from public,anon,authenticated;
revoke all on table public.office_listing_private_contacts from public,anon,authenticated;
do $$ declare r record; begin
 for r in select table_schema,table_name,column_name from information_schema.columns
 where (table_schema,table_name) in (('public','listings'),('public','offices'),('public','office_members'),('public','office_listing_delete_requests'),('public','office_listing_private_contacts'))
 loop
  if r.table_name='listings' then
   execute format('REVOKE ALL PRIVILEGES (%I) ON TABLE %I.%I FROM PUBLIC, anon',r.column_name,r.table_schema,r.table_name);
  else
   execute format('REVOKE ALL PRIVILEGES (%I) ON TABLE %I.%I FROM PUBLIC, anon, authenticated',r.column_name,r.table_schema,r.table_name);
  end if;
 end loop;
end $$;
grant select(id,title,governorate,area,property_type,deal_type,price,currency,area_m2,rooms,whatsapp,description,images,status,created_at,updated_at,office_id,floor,ownership_type,salon_count,balcony) on table public.listings to anon;
grant select(id,name,slug,description,logo_url,cover_url,contact_phone,whatsapp) on table public.offices to anon,authenticated;
grant select(id,office_id,user_id,member_role,status,invited_email,invited_by,created_at,accepted_at,updated_at) on table public.office_members to authenticated;
grant select on table public.office_listing_delete_requests to authenticated;
grant all on table public.office_listing_private_contacts to service_role;
alter table public.listings enable row level security;
alter table public.offices enable row level security;
alter table public.office_members enable row level security;
alter table public.office_listing_delete_requests enable row level security;
alter table public.office_listing_private_contacts enable row level security;
drop policy if exists "rls_boundary_listings_select" on public.listings;
create policy "rls_boundary_listings_select" on public.listings as restrictive for select to anon,authenticated using(
 (status='published' and (office_id is null or public.is_public_office(office_id))) or public.is_admin()
 or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)));
drop policy if exists "rls_boundary_listings_insert" on public.listings;
create policy "rls_boundary_listings_insert" on public.listings as restrictive for insert to authenticated with check(
 owner_id=(select auth.uid()) and status='pending'
 and ((office_id is null and assigned_to is null) or (office_id=public.current_active_office_id() and assigned_to=(select auth.uid()))));
drop policy if exists "rls_boundary_listings_update" on public.listings;
create policy "rls_boundary_listings_update" on public.listings as restrictive for update to authenticated
using(public.is_admin() or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)))
with check(public.is_admin() or (office_id is null and owner_id=(select auth.uid()))
 or (office_id is not null and assigned_to=(select auth.uid()) and public.is_office_member(office_id))
 or (office_id is not null and public.is_office_manager(office_id)));
drop policy if exists "rls_boundary_listings_delete" on public.listings;
create policy "rls_boundary_listings_delete" on public.listings as restrictive for delete to authenticated
using(public.is_admin() or (office_id is null and owner_id=(select auth.uid())) or (office_id is not null and public.is_office_manager(office_id)));
drop policy if exists "rls_boundary_offices_select" on public.offices;
create policy "rls_boundary_offices_select" on public.offices as restrictive for select to anon,authenticated
using((status='active' and is_public=true) or public.is_admin() or public.is_office_manager(id));
drop policy if exists "rls_boundary_office_members_select" on public.office_members;
create policy "rls_boundary_office_members_select" on public.office_members as restrictive for select to authenticated
using(user_id=(select auth.uid()) or public.is_admin() or public.is_office_manager(office_id));
drop policy if exists "rls_boundary_delete_requests_select" on public.office_listing_delete_requests;
create policy "rls_boundary_delete_requests_select" on public.office_listing_delete_requests as restrictive for select to authenticated
using(public.is_office_manager(office_id));
drop policy if exists "office_assets_boundary_insert" on storage.objects;
create policy "office_assets_boundary_insert" on storage.objects as restrictive for insert to public with check(
 bucket_id<>'office-assets' or (auth.uid() is not null and case
 when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end));
drop policy if exists "office_assets_boundary_update" on storage.objects;
create policy "office_assets_boundary_update" on storage.objects as restrictive for update to public
using(bucket_id<>'office-assets' or (auth.uid() is not null and case
 when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end))
with check(bucket_id<>'office-assets' or (auth.uid() is not null and case
 when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end));
drop policy if exists "office_assets_boundary_delete" on storage.objects;
create policy "office_assets_boundary_delete" on storage.objects as restrictive for delete to public
using(bucket_id<>'office-assets' or (auth.uid() is not null and case
 when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end));

-- Source migration: reviewed9_security_hardening_444
revoke references,trigger,truncate on table public.listings from public,anon,authenticated;
revoke references,trigger,truncate on table public.profiles from public,anon,authenticated;
revoke references,trigger,truncate on table public.site_visits from public,anon,authenticated;
do $$ declare t record; c record; grantee_name text; begin
 for t in select table_schema,table_name from information_schema.tables
 where table_schema='public' and table_name in ('listings','profiles','site_visits') and table_type='BASE TABLE'
 loop
  for c in select column_name from information_schema.columns where table_schema=t.table_schema and table_name=t.table_name
  loop
   foreach grantee_name in array array['PUBLIC','anon','authenticated']
   loop
    execute format('REVOKE REFERENCES (%I) ON TABLE %I.%I FROM %s',c.column_name,t.table_schema,t.table_name,grantee_name);
   end loop;
  end loop;
 end loop;
end $$;
revoke all on function public.guard_listing_status() from public,anon,authenticated;
revoke all on function public.handle_new_user() from public,anon,authenticated;
do $$ begin
 if to_regprocedure('public.rls_auto_enable()') is not null then
  execute 'revoke all on function public.rls_auto_enable() from public,anon,authenticated';
 end if;
end $$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon,authenticated;
revoke all on function public.admin_visitor_stats() from public,anon;
grant execute on function public.admin_visitor_stats() to authenticated;

-- Source migration: reviewed9_restore_top_listing_stats_secure
-- Production-safe visitor statistics function\ncreate or replace function public.admin_visitor_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح';
  end if;

  select jsonb_build_object(
    'today', count(*) filter (where event_type = 'page' and created_at >= date_trunc('day', now())),
    'last_7_days', count(*) filter (where event_type = 'page' and created_at >= now() - interval '7 days'),
    'last_30_days', count(*) filter (where event_type = 'page' and created_at >= now() - interval '30 days'),
    'total', count(*) filter (where event_type = 'page'),
    'unique_today', count(distinct visitor_id) filter (where event_type = 'page' and created_at >= date_trunc('day', now())),
    'unique_7_days', count(distinct visitor_id) filter (where event_type = 'page' and created_at >= now() - interval '7 days'),
    'unique_30_days', count(distinct visitor_id) filter (where event_type = 'page' and created_at >= now() - interval '30 days'),
    'unique_total', count(distinct visitor_id) filter (where event_type = 'page'),
    'top_listings', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'title', coalesce(l.title, 'إعلان محذوف'),
          'views', v.views
        ) order by v.views desc
      )
      from (
        select listing_id, count(*) as views
        from public.site_visits
        where event_type = 'listing'
          and listing_id is not null
          and created_at >= now() - interval '30 days'
        group by listing_id
        order by count(*) desc
        limit 5
      ) v
      left join public.listings l on l.id = v.listing_id
    ), '[]'::jsonb)
  ) into result
  from public.site_visits;

  return result;
end;
$function$;

revoke all on function public.admin_visitor_stats() from public, anon;
grant execute on function public.admin_visitor_stats() to authenticated;

-- Source migration: reviewed9_security_hardening_site_visits_445
revoke select, update, delete on table public.site_visits from anon, authenticated;
grant insert on table public.site_visits to anon, authenticated;

-- Source migration: reviewed9_test_property_images_bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'property-images',
  'property-images',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public read property images" on storage.objects;
create policy "public read property images"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'property-images');

drop policy if exists "users upload own property images" on storage.objects;
create policy "users upload own property images"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'property-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Source migration: reviewed9_cleanup_private_contact_on_return
-- Restore original private WhatsApp contact when a listing returns to its owner\ncreate or replace function public.manager_reassign_listing_safe(
  p_office_id uuid,
  p_listing_id uuid,
  p_target_user_id uuid default null,
  p_return_to_owner boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_member public.office_members%rowtype;
  v_listing public.listings%rowtype;
  v_whatsapp text;
begin
  if p_listing_id is null or (not p_return_to_owner and p_target_user_id is null) then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'اختر إعلاناً وموظفاً جديداً أو اختر إعادته إلى صاحبه.');
  end if;

  if p_return_to_owner then
    perform 1
    from public.office_members
    where office_id = p_office_id and member_role = 'employee'
    order by user_id
    for update;
  else
    select * into v_member
    from public.office_members
    where office_id = p_office_id
      and user_id = p_target_user_id
      and member_role = 'employee'
    for update;

    if not found or v_member.status <> 'active' then
      return jsonb_build_object('ok', false, 'status', 409, 'error', 'الموظف الجديد ليس عضواً فعّالاً في مكتبك.');
    end if;
  end if;

  select * into v_listing
  from public.listings
  where id = p_listing_id and office_id = p_office_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'الإعلان غير موجود ضمن إعلانات مكتبك.');
  end if;

  if p_return_to_owner then
    select whatsapp into v_whatsapp
    from public.office_listing_private_contacts
    where listing_id = p_listing_id;

    update public.listings
    set office_id = null,
        assigned_to = null,
        whatsapp = v_whatsapp,
        updated_at = now()
    where id = p_listing_id and office_id = p_office_id;

    delete from public.office_listing_private_contacts
    where listing_id = p_listing_id;

    return jsonb_build_object('ok', true,
      'message', 'أُعيد الإعلان إلى حساب صاحبه كإعلان شخصي مع استعادة رقم التواصل الأصلي.');
  end if;

  update public.listings
  set assigned_to = p_target_user_id,
      updated_at = now()
  where id = p_listing_id and office_id = p_office_id;

  return jsonb_build_object('ok', true, 'message', 'تم إسناد الإعلان إلى الموظف الجديد.');
end;
$function$;

revoke all on function public.manager_reassign_listing_safe(uuid, uuid, uuid, boolean)
from public, anon, authenticated;
grant execute on function public.manager_reassign_listing_safe(uuid, uuid, uuid, boolean)
to service_role;

-- Source migration: tighten_profiles_table_privileges
revoke all privileges on table public.profiles from anon;
revoke all privileges on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;

-- Source migration: harden_listing_column_write_privileges

begin;

revoke insert, update on table public.listings from authenticated;

grant insert (
  owner_id, title, governorate, area, property_type, deal_type,
  price, currency, area_m2, rooms, whatsapp, description, images,
  status, floor, ownership_type, salon_count, balcony
) on table public.listings to authenticated;

grant update (
  title, governorate, area, property_type, deal_type, price, currency,
  area_m2, rooms, whatsapp, description, images, floor, ownership_type,
  salon_count, balcony, updated_at
) on table public.listings to authenticated;

-- Source migration: restore_listing_client_generated_id_insert
grant insert (id) on table public.listings to authenticated;

-- Recreate the final restrictive office-assets boundaries exactly once.
drop policy if exists office_assets_boundary_insert on storage.objects;
drop policy if exists office_assets_boundary_update on storage.objects;
drop policy if exists office_assets_boundary_delete on storage.objects;
create policy office_assets_boundary_insert
on storage.objects as restrictive for insert to public
with check (
 bucket_id <> 'office-assets'
 or (auth.uid() is not null and case
  when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end)
);
create policy office_assets_boundary_update
on storage.objects as restrictive for update to public
using (
 bucket_id <> 'office-assets'
 or (auth.uid() is not null and case
  when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end)
)
with check (
 bucket_id <> 'office-assets'
 or (auth.uid() is not null and case
  when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end)
);
create policy office_assets_boundary_delete
on storage.objects as restrictive for delete to public
using (
 bucket_id <> 'office-assets'
 or (auth.uid() is not null and case
  when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_office_manager(((storage.foldername(name))[1])::uuid) else false end)
);
commit;

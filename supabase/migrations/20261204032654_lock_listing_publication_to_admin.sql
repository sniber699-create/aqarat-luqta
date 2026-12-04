-- عقارات لقطة: منع أي حساب غير مدير المنصة من نشر الإعلانات أو رفضها مباشرة.
-- يسمح لصاحب الإعلان أو مدير/موظف المكتب بإرجاع الإعلان إلى pending عند تعديله.
-- طبّق هذا الترحيل على بيئة الاختبار أولاً، ولا تنفذه على الإنتاج دون مراجعة وموافقة مستقلة.

begin;

create or replace function public.guard_listing_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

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

commit;

begin;

-- Keep anonymous public reads limited to published listings and public active offices.
-- Authenticated users retain owner, office-member, office-manager, and admin visibility.
drop policy if exists "published listings are public" on public.listings;
drop policy if exists "rls_boundary_listings_select" on public.listings;

create policy "anon read published listings"
on public.listings for select to anon
using (
  status = 'published'
  and (office_id is null or public.is_public_office(office_id))
);

create policy "authenticated read listings and own records"
on public.listings for select to authenticated
using (
  (status = 'published' and (office_id is null or public.is_public_office(office_id)))
  or public.is_admin()
  or (office_id is null and owner_id = (select auth.uid()))
  or (office_id is not null and assigned_to = (select auth.uid()) and public.is_office_member(office_id))
  or (office_id is not null and public.is_office_manager(office_id))
);

drop policy if exists "public office profiles are readable" on public.offices;
drop policy if exists "rls_boundary_offices_select" on public.offices;

create policy "anon read public active offices"
on public.offices for select to anon
using (status = 'active' and is_public = true);

create policy "authenticated read public offices and own office"
on public.offices for select to authenticated
using (
  (status = 'active' and is_public = true)
  or public.is_admin()
  or public.is_office_manager(id)
);

commit;

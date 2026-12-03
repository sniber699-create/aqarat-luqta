begin;

-- Keep the office-membership and admin helper functions unavailable to anonymous visitors.
-- Authenticated users still need these helpers for their row-level security policies.
revoke execute on function public.is_admin() from anon;
grant execute on function public.is_admin() to authenticated;

revoke execute on function public.is_office_member(uuid) from anon;
grant execute on function public.is_office_member(uuid) to authenticated;

revoke execute on function public.is_office_manager(uuid) from anon;
grant execute on function public.is_office_manager(uuid) to authenticated;

-- Public office lookup remains intentionally callable by anon.
grant execute on function public.is_public_office(uuid) to anon, authenticated;
grant execute on function public.get_public_offices() to anon, authenticated;
grant execute on function public.get_public_office_by_slug(text) to anon, authenticated;

-- Cover the foreign keys identified by the production performance advisor.
create index if not exists office_listing_delete_requests_requested_by_idx
  on public.office_listing_delete_requests(requested_by);
create index if not exists office_listing_delete_requests_reviewed_by_idx
  on public.office_listing_delete_requests(reviewed_by);
create index if not exists office_listing_private_contacts_owner_id_idx
  on public.office_listing_private_contacts(owner_id);
create index if not exists office_members_invited_by_idx
  on public.office_members(invited_by);
create index if not exists offices_created_by_idx
  on public.offices(created_by);

commit;

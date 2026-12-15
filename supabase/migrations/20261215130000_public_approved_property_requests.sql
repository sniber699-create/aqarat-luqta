-- Public visitors may browse only approved, open customer requests.
-- Request creation and all moderation remain authenticated/admin-only.
drop policy if exists "anonymous read approved open property requests" on public.property_requests;
create policy "anonymous read approved open property requests"
on public.property_requests
for select
to anon
using (status = 'open' and moderation_status = 'approved');

-- Allow authenticated admins to update only the moderation decision column.
-- Row-level security and the moderation guard trigger still enforce admin-only approval.
grant update (moderation_status) on table public.property_requests to authenticated;

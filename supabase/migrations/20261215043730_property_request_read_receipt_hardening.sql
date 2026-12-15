-- Prevent a participant from resetting a read receipt back to unread.
begin;
drop policy if exists "participants mark incoming request messages read" on public.property_request_messages;
create policy "participants mark incoming request messages read"
  on public.property_request_messages
  for update to authenticated
  using (
    read_at is null
    and sender_id <> (select auth.uid())
    and (
      public.is_admin()
      or exists (
        select 1 from public.property_request_threads t
        where t.id = property_request_messages.thread_id
          and (t.requester_id = (select auth.uid()) or t.responder_id = (select auth.uid()))
      )
    )
  )
  with check (
    read_at is not null
    and sender_id <> (select auth.uid())
    and (
      public.is_admin()
      or exists (
        select 1 from public.property_request_threads t
        where t.id = property_request_messages.thread_id
          and (t.requester_id = (select auth.uid()) or t.responder_id = (select auth.uid()))
      )
    )
  );
commit;

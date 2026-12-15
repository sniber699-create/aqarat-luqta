-- Test-only read receipts for customer-request conversations.
begin;
alter table public.property_request_messages
  add column if not exists read_at timestamptz;
create index if not exists property_request_messages_unread_thread_idx
  on public.property_request_messages (thread_id, created_at)
  where read_at is null;
drop policy if exists "participants mark incoming request messages read" on public.property_request_messages;
create policy "participants mark incoming request messages read"
  on public.property_request_messages
  for update to authenticated
  using (
    sender_id <> (select auth.uid())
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
    sender_id <> (select auth.uid())
    and (
      public.is_admin()
      or exists (
        select 1 from public.property_request_threads t
        where t.id = property_request_messages.thread_id
          and (t.requester_id = (select auth.uid()) or t.responder_id = (select auth.uid()))
      )
    )
  );
grant update (read_at) on public.property_request_messages to authenticated;
commit;

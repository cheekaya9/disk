-- Step 3: role-based RLS (replaces allow_all_*). Rollback: step3_rollback.sql
begin;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.users u where u.auth_id = auth.uid() and coalesce(u.approved,false) limit 1 $$;

create or replace function public.my_names() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_remove(array[u.username, u.phone, u.email], null), '{}')
  from public.users u where u.auth_id = auth.uid() and coalesce(u.approved,false) limit 1 $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','manager','supervisor','user'), false) $$;

create or replace function public.my_user_id() returns text
language sql stable security definer set search_path = public as $$
  select u.id::text from public.users u where u.auth_id = auth.uid() limit 1 $$;

revoke all on function public.my_role(), public.my_names(), public.is_staff(), public.my_user_id() from public, anon;
grant execute on function public.my_role(), public.my_names(), public.is_staff(), public.my_user_id() to authenticated;

-- drop allow_all
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname='public' and policyname like 'allow_all_%' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop; end $$;

-- no anon access at all; no direct writes to users
revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.users from authenticated;
revoke execute on function public.get_daily_summary(), public.get_archive_summary(),
  public.get_archive_daily_summary(), public.get_archive_rep_summary() from anon, public;
revoke execute on function public.fn_sync_auth_user_to_public(), public.fn_log_invoice_audit() from anon, public, authenticated;
-- login_email / restore_account_lookup stay callable by anon (needed before login)

-- invoices
create policy inv_staff_all on public.invoices for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy inv_follower_read on public.invoices for select to authenticated
  using (public.my_role() = 'follower');
create policy inv_sender_read on public.invoices for select to authenticated
  using (public.my_role() = 'sender' and "الراسل" = any(public.my_names()));
create policy inv_rep_read on public.invoices for select to authenticated
  using (public.my_role() = 'rep' and "المندوب" = any(public.my_names()));
create policy inv_rep_update on public.invoices for update to authenticated
  using (public.my_role() = 'rep' and "المندوب" = any(public.my_names()))
  with check (public.my_role() = 'rep' and "المندوب" = any(public.my_names()));

-- users (reads only; writes go through Edge Functions with service role)
create policy users_self_read on public.users for select to authenticated
  using (auth_id = auth.uid());
create policy users_admin_read on public.users for select to authenticated
  using (public.my_role() in ('admin','manager'));
create policy users_reps_read on public.users for select to authenticated
  using (public.my_role() in ('supervisor','user','follower') and role = 'rep');

-- rep_locations
create policy loc_staff_read on public.rep_locations for select to authenticated
  using (public.is_staff() or public.my_role() = 'follower');
create policy loc_rep_read on public.rep_locations for select to authenticated
  using (public.my_role() = 'rep' and rep_name = any(public.my_names()));
create policy loc_rep_insert on public.rep_locations for insert to authenticated
  with check (public.my_role() = 'rep' and rep_name = any(public.my_names()));

-- rep_call_logs
create policy call_staff_read on public.rep_call_logs for select to authenticated
  using (public.is_staff() or public.my_role() = 'follower');
create policy call_rep_read on public.rep_call_logs for select to authenticated
  using (public.my_role() = 'rep' and rep_name = any(public.my_names()));
create policy call_sender_read on public.rep_call_logs for select to authenticated
  using (public.my_role() = 'sender' and sender_name = any(public.my_names()));
create policy call_rep_insert on public.rep_call_logs for insert to authenticated
  with check (public.my_role() = 'rep' and rep_name = any(public.my_names()));
create policy call_rep_update on public.rep_call_logs for update to authenticated
  using (public.my_role() = 'rep' and rep_name = any(public.my_names()))
  with check (public.my_role() = 'rep' and rep_name = any(public.my_names()));

-- push_subscriptions (own only)
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = public.my_user_id()) with check (user_id = public.my_user_id());

-- shipment_audit_logs
create policy audit_staff_read on public.shipment_audit_logs for select to authenticated
  using (public.is_staff() or public.my_role() = 'follower');
create policy audit_rep_read on public.shipment_audit_logs for select to authenticated
  using (public.my_role() = 'rep' and rep_name = any(public.my_names()));
create policy audit_insert on public.shipment_audit_logs for insert to authenticated
  with check (public.my_role() is not null);

-- cell_colors
create policy cc_staff_all on public.cell_colors for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

commit;

-- Step 3b (applied separately): self phone update RPC + clear legacy password hashes
-- create function public.update_my_phone(p_phone text) ... ; update public.users set password='' ;

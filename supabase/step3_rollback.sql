-- Rolls Step 3 back: restores open allow_all policies and anon access.
begin;
do $$ declare r record; begin
  for r in select tablename, policyname from pg_policies where schemaname='public'
           and policyname ~ '^(inv_|users_|loc_|call_|push_|audit_|cc_)' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop; end $$;
do $$ declare t text; begin
  foreach t in array array['cell_colors','invoices','push_subscriptions','rep_call_logs','rep_locations','shipment_audit_logs','users'] loop
    execute format('create policy %I on public.%I for all to anon, authenticated using (true) with check (true)', 'allow_all_'||t, t);
  end loop; end $$;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant execute on function public.get_daily_summary(), public.get_archive_summary(),
  public.get_archive_daily_summary(), public.get_archive_rep_summary() to anon, authenticated;
commit;

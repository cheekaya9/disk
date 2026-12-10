-- يمنح المدير (admin) والمدير العام (manager) فقط صلاحية حذف سجلات المكالمات من صفحة «سجل المكالمات».
-- شغّله مرة واحدة في Supabase → SQL Editor. للتراجع: drop policy call_admin_delete on public.rep_call_logs;
begin;
grant delete on public.rep_call_logs to authenticated;
drop policy if exists call_admin_delete on public.rep_call_logs;
create policy call_admin_delete on public.rep_call_logs for delete to authenticated
  using (public.my_role() in ('admin','manager'));
commit;

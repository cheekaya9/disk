// Edge Function: self-register (public)
// تسجيل ذاتي لمندوب جديد: ينشئ حساباً غير مفعّل بدور rep فقط (لا يمكن طلب دور أعلى من العميل). يحتاج موافقة المدير للدخول.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const EMAIL_DOMAIN = "qqq.app";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PHONE_RE = /^[0-9+]{6,20}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "طلب غير صالح" }, 400); }

  const name = String(body.name ?? "").trim();
  const phone = String(body.phone ?? "").trim().replace(/\s+/g, "");
  const password = String(body.password ?? "");
  if (name.length < 2 || name.length > 60) return json({ error: "الاسم غير صالح" }, 400);
  if (!PHONE_RE.test(phone)) return json({ error: "رقم الموبايل غير صالح" }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "كلمة المرور يجب ألا تقل عن 8 أحرف" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: dups } = await admin.from("users").select("id, phone, username").or(`phone.eq.${phone},username.eq.${name}`);
  for (const u of dups ?? []) {
    if (u.phone === phone) return json({ error: "رقم الموبايل مسجل بالفعل" }, 409);
    if (String(u.username ?? "").trim().toLowerCase() === name.toLowerCase()) return json({ error: "اسم المستخدم مسجل بالفعل" }, 409);
  }

  const email = `${phone}@${EMAIL_DOMAIN}`;
  const { data: created, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { role: "rep", approved: false },   // خادمية فقط — لا يتحكم بها المستخدم
    user_metadata: { username: name, phone },
  });
  if (error || !created?.user) {
    const d = /already|registered|exists/i.test(error?.message ?? "");
    return json({ error: d ? "رقم الموبايل مسجل بالفعل" : "فشل إنشاء الحساب" }, d ? 409 : 400);
  }
  const { error: upErr } = await admin.from("users")
    .update({ username: name, phone, email, role: "rep", approved: false, password: "", tracking_enabled: true })
    .eq("auth_id", created.user.id);
  if (upErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    await admin.from("users").delete().eq("auth_id", created.user.id);
    return json({ error: "فشل حفظ بيانات الحساب" }, 500);
  }
  return json({ ok: true });
});

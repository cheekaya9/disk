// Edge Function: admin-users  (disk × QQQ — جدول public.users + Supabase Auth)
// إنشاء / تعديل / حذف / تفعيل الحسابات وتشغيل GPS للمناديب من داخل التطبيق، مع فحص الصلاحيات على الخادم:
//   admin (المدير العام) و manager (المدير): كل الأنواع ما عدا admin
//   supervisor (المشرف): المناديب فقط
// مفتاح service-role يبقى على الخادم (يُحقن تلقائياً من Supabase).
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL_MANAGEABLE = ["manager", "supervisor", "user", "rep", "follower", "sender"]; // never "admin"
const SUPERVISOR_MANAGEABLE = ["rep"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // 1) من المتصل؟ (جلسة Supabase Auth حقيقية)
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "غير مصرح" }, 401);
  const { data: caller, error: callerErr } = await admin.auth.getUser(token);
  if (callerErr || !caller?.user) return json({ error: "غير مصرح" }, 401);

  // 2) يجب أن يكون موظفاً مفعّلاً (admin / manager / supervisor)
  const { data: me } = await admin.from("users").select("id, role, approved").eq("auth_id", caller.user.id).maybeSingle();
  if (!me || !me.approved || !["admin", "manager", "supervisor"].includes(me.role)) return json({ error: "غير مصرح لك بهذه العملية" }, 403);
  const callerRole = me.role as string;
  const canManage = (r: string) => (callerRole === "supervisor" ? SUPERVISOR_MANAGEABLE : ALL_MANAGEABLE).includes(r);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "طلب غير صالح" }, 400); }

  const action = String(body.action ?? "");
  const username = String(body.username ?? "").trim();
  const phone = String(body.phone ?? "").trim().replace(/\s+/g, "");
  const password = body.password ? String(body.password) : "";
  const role = String(body.role ?? "user");
  const approved = body.approved === true;
  const id = body.id ? String(body.id) : "";

  // يجلب صف الهدف من users (بالمعرّف) ويتحقق من الصلاحية عليه
  async function getTarget() {
    if (!UUID_RE.test(id)) return { err: json({ error: "معرّف غير صالح" }, 400) };
    const { data: target } = await admin.from("users").select("id, auth_id, role, username").eq("id", id).maybeSingle();
    if (!target) return { err: json({ error: "الحساب غير موجود" }, 404) };
    if (target.role === "admin") return { err: json({ error: "لا يمكن تعديل حساب المدير العام من هنا" }, 403) };
    if (target.id === me!.id) return { err: json({ error: "لا يمكنك تعديل حسابك من هنا" }, 403) };
    if (!canManage(target.role)) return { err: json({ error: "لا تملك صلاحية على هذا الحساب" }, 403) };
    return { target };
  }
  async function dupCheck(exceptId: string | null) {
    const { data } = await admin.from("users").select("id, phone, username").or(`phone.eq.${phone},username.eq.${username}`);
    for (const u of data ?? []) {
      if (exceptId && u.id === exceptId) continue;
      if (u.phone === phone) return "رقم الموبايل مسجل بالفعل";
      if (String(u.username ?? "").trim().toLowerCase() === username.toLowerCase()) return "اسم المستخدم مستخدم لحساب آخر";
    }
    return null;
  }

  if (action === "create") {
    if (!username) return json({ error: "الرجاء إدخال اسم المستخدم" }, 400);
    if (!PHONE_RE.test(phone)) return json({ error: "رقم الموبايل غير صالح" }, 400);
    if (password.length < 8) return json({ error: "كلمة المرور يجب ألا تقل عن 8 أحرف" }, 400);
    if (!ALL_MANAGEABLE.includes(role)) return json({ error: "نوع الحساب غير صالح" }, 400);
    if (!canManage(role)) return json({ error: "لا تملك صلاحية إنشاء هذا النوع من الحسابات" }, 403);
    const dup = await dupCheck(null);
    if (dup) return json({ error: dup }, 409);

    const { data: created, error } = await admin.auth.admin.createUser({
      email: `${phone}@${EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: { username, phone, role, approved },
    });
    if (error || !created?.user) {
      const d = /already|registered|exists/i.test(error?.message ?? "");
      return json({ error: d ? "رقم الموبايل مسجل بالفعل" : "فشل إضافة الحساب" }, d ? 409 : 400);
    }
    // الـ trigger أنشأ صف users بنفس المعرّف؛ نضبط البيانات (بلا كلمة مرور: الدخول عبر Auth فقط)
    const { error: upErr } = await admin.from("users")
      .update({ username, phone, role, approved, email: `${phone}@${EMAIL_DOMAIN}`, password: "", tracking_enabled: true })
      .eq("auth_id", created.user.id);
    if (upErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      await admin.from("users").delete().eq("auth_id", created.user.id);
      return json({ error: "فشل حفظ بيانات الحساب" }, 500);
    }
    return json({ ok: true, id: created.user.id });
  }

  if (action === "update") {
    const t = await getTarget(); if (t.err) return t.err;
    const target = t.target!;
    if (!username) return json({ error: "الرجاء إدخال اسم المستخدم" }, 400);
    // تغيير اسم الحساب للمدير العام والمدير فقط (المشرف يعدّل بقية البيانات دون الاسم)
    if (callerRole === "supervisor" && username !== String(target.username ?? "").trim()) {
      return json({ error: "تغيير اسم الحساب متاح للمدير فقط" }, 403);
    }
    if (!PHONE_RE.test(phone)) return json({ error: "رقم الموبايل غير صالح" }, 400);
    if (!ALL_MANAGEABLE.includes(role)) return json({ error: "نوع الحساب غير صالح" }, 400);
    if (!canManage(role)) return json({ error: "لا تملك صلاحية تحويل الحساب إلى هذا النوع" }, 403);
    if (password && password.length < 8) return json({ error: "كلمة المرور يجب ألا تقل عن 8 أحرف" }, 400);
    const dup = await dupCheck(target.id);
    if (dup) return json({ error: dup }, 409);

    const email = `${phone}@${EMAIL_DOMAIN}`;
    if (target.auth_id) {
      const patch: Record<string, unknown> = { email, email_confirm: true, user_metadata: { username, phone, role, approved } };
      if (password) patch.password = password;
      const { error } = await admin.auth.admin.updateUserById(target.auth_id, patch);
      if (error) {
        const d = /already|registered|exists/i.test(error.message);
        return json({ error: d ? "رقم الموبايل مسجل بالفعل" : "فشل تحديث الحساب" }, d ? 409 : 400);
      }
    }
    const upd: Record<string, unknown> = { username, phone, role, approved, email };
    if (password) upd.password = ""; // تغيير كلمة المرور يلغي أي كلمة مرور قديمة محفوظة في الجدول
    const { error: upErr } = await admin.from("users").update(upd).eq("id", target.id);
    if (upErr) return json({ error: "فشل حفظ بيانات الحساب" }, 500);
    return json({ ok: true });
  }

  if (action === "approve") {
    if (typeof body.approved !== "boolean") return json({ error: "طلب غير صالح" }, 400);
    const t = await getTarget(); if (t.err) return t.err;
    const { error } = await admin.from("users").update({ approved: body.approved }).eq("id", t.target!.id);
    if (error) return json({ error: "فشل تحديث الحساب" }, 500);
    return json({ ok: true });
  }

  if (action === "gps") {
    if (typeof body.enabled !== "boolean") return json({ error: "طلب غير صالح" }, 400);
    if (!UUID_RE.test(id)) return json({ error: "معرّف غير صالح" }, 400);
    const { data: target } = await admin.from("users").select("id, role").eq("id", id).maybeSingle();
    if (!target) return json({ error: "الحساب غير موجود" }, 404);
    if (target.role !== "rep") return json({ error: "GPS للمناديب فقط" }, 400);
    if (!canManage(target.role)) return json({ error: "لا تملك صلاحية على هذا الحساب" }, 403);
    const { error } = await admin.from("users").update({ tracking_enabled: body.enabled }).eq("id", id);
    if (error) return json({ error: "فشل تحديث GPS" }, 500);
    return json({ ok: true });
  }

  if (action === "delete") {
    const t = await getTarget(); if (t.err) return t.err;
    const target = t.target!;
    if (target.auth_id) {
      const { error } = await admin.auth.admin.deleteUser(target.auth_id);
      if (error) return json({ error: "فشل حذف الحساب" }, 400);
    }
    const { error: delErr } = await admin.from("users").delete().eq("id", target.id);
    if (delErr) return json({ error: "فشل حذف الحساب" }, 500);
    return json({ ok: true });
  }

  return json({ error: "إجراء غير معروف" }, 400);
});

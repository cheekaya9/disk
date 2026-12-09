-- ================================================================
-- disk × QQQ: إضافات آمنة (additive) لمشروع Supabase الخاص بـ QQQ
-- لا يحذف ولا يعدّل بيانات ولا أعمدة موجودة، ويمكن تشغيله أكثر من مرة.
-- التشغيل: Supabase Dashboard -> SQL Editor -> الصق الملف -> Run
-- ================================================================

-- 1) أعمدة يرسلها تبويب التسكين مع كل شحنة 
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS "التاريخ" TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS "حدث" TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS "الموظف" TEXT;

-- 2) رفع الشحنات يعتمد upsert على "كود الشحنة" => يحتاج فهرساً فريداً
--    (يُنشأ فقط إذا لم توجد أكواد مكررة، وإلا يظهر تنبيه ولا يتغير شيء)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.invoices WHERE "كود الشحنة" IS NOT NULL
             GROUP BY "كود الشحنة" HAVING COUNT(*) > 1) THEN
    RAISE NOTICE 'تم تخطي الفهرس الفريد: توجد أكواد شحنات مكررة في invoices. نظّفها ثم أعد التشغيل.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS invoices_shipment_code_uniq ON public.invoices ("كود الشحنة");
  END IF;
END $$;

-- 3) ألوان الخطوط/الخلايا في جدول التسكين (جدول جديد، لا يمسّ جداول QQQ)
CREATE TABLE IF NOT EXISTS public.cell_colors (
  code TEXT NOT NULL,
  col  TEXT NOT NULL,
  f TEXT,
  b TEXT,
  w BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (code, col),
  CONSTRAINT cell_colors_f_chk CHECK (f IS NULL OR f ~ '^#[0-9a-fA-F]{6}$'),
  CONSTRAINT cell_colors_b_chk CHECK (b IS NULL OR b ~ '^#[0-9a-fA-F]{6}$')
);
ALTER TABLE public.cell_colors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_cell_colors" ON public.cell_colors;
CREATE POLICY "allow_all_cell_colors" ON public.cell_colors
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON public.cell_colors TO anon, authenticated;

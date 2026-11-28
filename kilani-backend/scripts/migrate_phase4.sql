-- المرحلة 4: الأصناف (ظهور) + المناطق + الراجع + السواق + تصليح حسابات الربح.
-- شغّله مرة واحدة على قاعدة Neon الموجودة (Neon > SQL Editor). كله إضافات: مفيش حاجة بتتمسح أو بتتغيّر في اللي موجود.
-- ممكن تشغّله أكتر من مرة من غير ضرر (IF NOT EXISTS / ON CONFLICT).

-- 1) ظهور الأصناف: لمين يظهر الصنف (الأصناف الحالية بتفضل ظاهرة للكل)
ALTER TABLE products ADD COLUMN IF NOT EXISTS visible_sales BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS visible_buy   BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS visible_reps  BOOLEAN NOT NULL DEFAULT TRUE;

-- 2) المناطق (مندوب واحد لكل منطقة) وأسعار بيع الأصناف فيها
CREATE TABLE IF NOT EXISTS regions (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    rep_id INTEGER UNIQUE REFERENCES users(id),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS region_products (
    region_id  INTEGER NOT NULL REFERENCES regions(id)  ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    price_c BIGINT NOT NULL CHECK (price_c >= 0),
    PRIMARY KEY (region_id, product_id)
);

-- 3) الراجع (المندوب يسلّم المتبقي للمخزن)
CREATE TABLE IF NOT EXISTS rep_returns (
    id SERIAL PRIMARY KEY,
    rep_id INTEGER NOT NULL REFERENCES users(id),
    day DATE NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    journal_entry_id INTEGER
);
CREATE INDEX IF NOT EXISTS ix_rep_returns_rep ON rep_returns(rep_id);
CREATE INDEX IF NOT EXISTS ix_rep_returns_day ON rep_returns(day);
CREATE TABLE IF NOT EXISTS rep_return_lines (
    id SERIAL PRIMARY KEY,
    return_id INTEGER NOT NULL REFERENCES rep_returns(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL CHECK (qty > 0),
    condition VARCHAR(8) NOT NULL,
    cost_c BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_rep_return_lines_ret ON rep_return_lines(return_id);
ALTER TABLE rep_day_close_lines ADD COLUMN IF NOT EXISTS returned INTEGER NOT NULL DEFAULT 0;

-- 4) السواق: تكاليف العربية مربوطة بالسواق
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS driver_id INTEGER REFERENCES users(id);
CREATE INDEX IF NOT EXISTS ix_expenses_driver ON expenses(driver_id);

-- 5) ترحيل الموجود: لكل مندوب شغّال منطقة باسمه، وفيها كل الأصناف بالسعر العام الحالي
--    (عشان المناديب يكمّلوا شغل من غير ما حاجة تقف. بعدها عدّل المناطق والأسعار من تطبيق الإدارة.)
INSERT INTO regions (name, rep_id)
SELECT 'منطقة ' || u.name, u.id FROM users u
WHERE u.role = 'rep' AND u.active
  AND NOT EXISTS (SELECT 1 FROM regions r WHERE r.rep_id = u.id);

INSERT INTO region_products (region_id, product_id, price_c)
SELECT r.id, p.id, p.price_c FROM regions r CROSS JOIN products p
WHERE r.active AND r.rep_id IS NOT NULL AND p.active
ON CONFLICT DO NOTHING;

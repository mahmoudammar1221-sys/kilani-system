-- المرحلة 5: المندوب الإضافي في المنطقة (مع زرار ON/OFF).
-- شغّله على Neon (SQL Editor) قبل ما ترفع الكود الجديد. إضافة عمودين بس، ومفيش حاجة بتتمسح أو بتتغيّر.
-- ممكن تشغّله أكتر من مرة من غير ضرر.
ALTER TABLE regions ADD COLUMN IF NOT EXISTS extra_rep_id INTEGER UNIQUE REFERENCES users(id);
ALTER TABLE regions ADD COLUMN IF NOT EXISTS extra_rep_on BOOLEAN NOT NULL DEFAULT FALSE;

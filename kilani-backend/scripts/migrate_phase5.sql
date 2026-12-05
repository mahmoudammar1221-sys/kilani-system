-- مرحلة 5 (شغّله مرة واحدة في Neon SQL Editor):
-- 1) مندوب إضافي على المنطقة (ON/OFF)
ALTER TABLE regions ADD COLUMN IF NOT EXISTS extra_rep_id INTEGER REFERENCES users(id);
ALTER TABLE regions ADD COLUMN IF NOT EXISTS extra_on BOOLEAN NOT NULL DEFAULT FALSE;
-- 2) إعدادات حماية كارت الربح (باسورد + أدوار)
CREATE TABLE IF NOT EXISTS app_secrets (key VARCHAR(40) PRIMARY KEY, value TEXT NOT NULL DEFAULT '');

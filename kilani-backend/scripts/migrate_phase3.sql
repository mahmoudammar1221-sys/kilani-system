-- للقواعد الموجودة قبل المرحلة 3 (القواعد الجديدة بتتعمل تلقائي من init_db):
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS scope VARCHAR(8) NOT NULL DEFAULT 'regular';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_id INTEGER REFERENCES invoices(id);
CREATE INDEX IF NOT EXISTS ix_expenses_scope ON expenses(scope);

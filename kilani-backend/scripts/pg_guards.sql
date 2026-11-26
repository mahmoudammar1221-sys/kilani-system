-- حماية على مستوى PostgreSQL نفسه (مش بس الكود): بتتطبّق مرة بعد إنشاء الجداول.
CREATE OR REPLACE FUNCTION kl_deny() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '%', TG_ARGV[0]; END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_immutable ON audit_log;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION kl_deny('سجل المراقبة لا يُعدّل ولا يُحذف');

DROP TRIGGER IF EXISTS jl_immutable ON journal_lines;
CREATE TRIGGER jl_immutable BEFORE UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION kl_deny('القيود لا تُعدّل ولا تُحذف — اعمل قيد عكسي');
DROP TRIGGER IF EXISTS je_immutable_del ON journal_entries;
CREATE TRIGGER je_immutable_del BEFORE DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION kl_deny('القيود لا تُحذف — اعمل قيد عكسي');

-- فاتورة مقفولة: ممنوع تعديلها أو حذفها أو تعديل أسطرها
CREATE OR REPLACE FUNCTION kl_invoice_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.locked THEN RAISE EXCEPTION 'الفاتورة مقفولة'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.locked AND NEW.locked THEN RAISE EXCEPTION 'الفاتورة مقفولة'; END IF;
  RETURN COALESCE(NEW, OLD);
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS invoice_lock ON invoices;
CREATE TRIGGER invoice_lock BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION kl_invoice_lock();

CREATE OR REPLACE FUNCTION kl_line_lock() RETURNS trigger AS $$
DECLARE iid int; lk boolean;
BEGIN
  iid := COALESCE(NEW.invoice_id, OLD.invoice_id);
  SELECT locked INTO lk FROM invoices WHERE id = iid;
  IF lk THEN RAISE EXCEPTION 'الفاتورة مقفولة'; END IF;
  RETURN COALESCE(NEW, OLD);
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS line_lock ON invoice_lines;
CREATE TRIGGER line_lock BEFORE INSERT OR UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION kl_line_lock();

-- أي قيد لازم يكون متزن عند الـCOMMIT (مدين = دائن)
CREATE OR REPLACE FUNCTION kl_check_balance() RETURNS trigger AS $$
DECLARE d bigint; c bigint;
BEGIN
  SELECT COALESCE(SUM(debit_c),0), COALESCE(SUM(credit_c),0) INTO d, c FROM journal_lines WHERE entry_id = NEW.entry_id;
  IF d <> c THEN RAISE EXCEPTION 'القيد % غير متزن (مدين % ≠ دائن %)', NEW.entry_id, d, c; END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS jl_balance ON journal_lines;
CREATE CONSTRAINT TRIGGER jl_balance AFTER INSERT ON journal_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION kl_check_balance();

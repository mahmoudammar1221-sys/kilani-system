# إدارة مؤسسة الكيلاني — الباك إند (المرحلة 1)

FastAPI + PostgreSQL + SQLAlchemy 2. كل المبالغ بالقروش (int). كل عملية Transaction واحدة (ACID).

## الهيكل
- `app/models` الجداول — `app/schemas` شكل الطلبات والردود — `app/services` المنطق — `app/routes` الـAPI
- `app/services/invoice_calc.py` حساب الفاتورة (الأرقام التلاتة، الكاش، الدين المرحّل، الربح COGS)
- `app/services/accounting_rules.py` القيد المزدوج التلقائي لكل عملية
- `app/services/reconciliation.py` مطابقة قفل اليوم — `anomaly_rules.py` كشف التلاعب
- `scripts/init_db.py` + `scripts/pg_guards.sql` إنشاء الجداول وحماية PostgreSQL (Triggers)

## التشغيل على جهازك (Python 3.11+)
```
cd kilani-backend
python -m venv .venv && source .venv/bin/activate      # ويندوز: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env     # عبّي JWT_SECRET و ADMIN_PASSWORD. للتجربة المحلية سيب DATABASE_URL على sqlite وخلّي DEV_MODE=true
python -m scripts.init_db --demo
uvicorn app.main:app --reload
```
افتح http://localhost:8000/docs (شغّال بس لما DEV_MODE=true). مستخدمين التجربة: admin (كلمة السر من .env)، و rep1 rep2 sales1 buy1 acc1 بكلمة سر Demo1234.

## الاختبار
```
pytest -q tests/test_logic.py   # منطق الفواتير والقيود والمطابقة والشذوذ (من غير قاعدة بيانات)
pytest -q                       # كل شيء + تكامل الـAPI على SQLite
```
على PostgreSQL: حط DATABASE_URL بتاع Neon وشغّل `python -m scripts.init_db` (بيطبّق pg_guards.sql).
مهم: ثبّت fastapi==0.115.6 زي requirements (الـCommit بيتم قبل إرسال الرد).

## الرفع (بعد ما ترفعه GitHub)
- Neon: انسخ connection string في DATABASE_URL.
- Koyeb: Dockerfile أو Procfile. المتغيرات من لوحة التحكم (مش من الكود): DATABASE_URL, JWT_SECRET, CORS_ORIGINS, ADMIN_PASSWORD, DEV_MODE=false. شغّل `python -m scripts.init_db` مرة واحدة.
- Cloudflare Pages: للواجهة (المرحلتين 2 و3).

## حالة التحقق (بصراحة)
- اتجرّب فعلاً: منطق الحساب والقيود (fuzz على 3000 فاتورة كلها متزنة)، المطابقة، الشذوذ، المحاكاة المحاسبية.
- متكتب ومراجَع لكن لسه ماتشغّلش: طبقة SQLAlchemy/FastAPI/PostgreSQL (البيئة اللي اشتغلت فيها مفيهاش الحزم دي). شغّل `pytest -q` عندك وابعتلي أي خطأ يظهر.

## تحديثات المرحلة 3
- الفاتورة الخاصة: بيع (`POST /invoices` kind=special من المبيعات) + شراء (`POST /purchases` kind=special) + تكاليف خاصة (`POST /expenses` scope=special مع invoice_id).
- لوحة الإدارة: `GET /reports/dashboard?scope=all|regular|special`، و`GET /reports/special` (4 كروت + جدول بصافي ربح كل فاتورة)، و`GET /reports/gifts`.
- جداول جديدة: `GET /purchases`، `GET /expenses`، `GET /handovers`، `GET /reps`.
- لو عندك قاعدة قديمة: شغّل `scripts/migrate_phase3.sql` على Neon.

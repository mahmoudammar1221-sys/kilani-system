import logging, re
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from .config import settings, require_secret
from .routes import hr, agent, auth_admin, control, fixed, fleet, ops, profit, regions, trade

require_secret()
app = FastAPI(title="إدارة مؤسسة الكيلاني — API", version="1.0.0",
              docs_url="/docs" if settings.dev_mode else None, redoc_url=None, openapi_url="/openapi.json" if settings.dev_mode else None)
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_origin_regex=settings.cors_origin_regex or None, allow_credentials=False,
                   allow_methods=["*"], allow_headers=["*"])
def _origin_ok(o: str) -> bool:
    return o in settings.cors_origins or bool(settings.cors_origin_regex and re.fullmatch(settings.cors_origin_regex, o))


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    """الخطأ 500 بيعدّي برّه الـCORS، فنضيف الهيدر بإيدينا عشان المتصفح يعرض الرسالة بدل «مفيش اتصال»."""
    logging.getLogger("kilani").exception("unhandled error on %s", request.url.path)
    o = request.headers.get("origin")
    return JSONResponse({"detail": "خطأ داخلي في السيرفر — غالباً قاعدة البيانات مش متهيّأة (شغّل init_db على Neon) أو DATABASE_URL غلط"},
                        status_code=500, headers={"Access-Control-Allow-Origin": o} if o and _origin_ok(o) else {})


for r in (auth_admin.router, trade.router, control.router, regions.router, fleet.router, fixed.router, profit.router, ops.router, agent.router, hr.router):
    app.include_router(r, prefix="/api")


@app.get("/health")
def health():
    return {"ok": True, "org": settings.org_admin_label}

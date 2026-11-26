from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .config import settings, require_secret
from .routes import auth_admin, control, trade

require_secret()
app = FastAPI(title="إدارة مؤسسة الكيلاني — API", version="1.0.0",
              docs_url="/docs" if settings.dev_mode else None, redoc_url=None, openapi_url="/openapi.json" if settings.dev_mode else None)
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_credentials=False,
                   allow_methods=["*"], allow_headers=["*"])
for r in (auth_admin.router, trade.router, control.router):
    app.include_router(r, prefix="/api")


@app.get("/health")
def health():
    return {"ok": True, "org": settings.org_admin_label}

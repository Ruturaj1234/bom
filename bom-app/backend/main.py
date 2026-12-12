"""
FastAPI application entry point.

Startup sequence:
1. Load settings.
2. Initialize Firebase Admin SDK.
3. Load ML embedding model.
4. Register routers.
5. Configure CORS and rate limiting.
"""
import logging
import sys

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import get_settings
from firebase_init import initialize_firebase

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)

settings = get_settings()

# ─── Application ─────────────────────────────────────────────────────────────

app = FastAPI(
    title="Electrical Panel BOM Generator API",
    description=(
        "AI and ML-powered Electrical Control Panel Configuration and "
        "Automatic Bill of Materials Generation System. "
        "Built for Wilo and VIT Pune."
    ),
    version="1.0.0",
    docs_url="/docs" if settings.is_development else None,
    redoc_url="/redoc" if settings.is_development else None,
)

# ─── CORS ─────────────────────────────────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Rate limiting ────────────────────────────────────────────────────────────

try:
    from slowapi import Limiter, _rate_limit_exceeded_handler
    from slowapi.util import get_remote_address
    from slowapi.errors import RateLimitExceeded

    limiter = Limiter(key_func=get_remote_address)
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    logger.info("Rate limiting enabled.")
except ImportError:
    logger.warning("slowapi not installed — rate limiting disabled.")

# ─── Startup / Shutdown ───────────────────────────────────────────────────────

@app.on_event("startup")
async def startup():
    logger.info("Starting BOM Generator API...")

    # Firebase
    try:
        initialize_firebase()
        logger.info("Firebase initialized.")
    except Exception as exc:
        logger.error("Firebase initialization failed: %s", exc)

    # ML model
    try:
        from ml.embeddings import load_model
        load_model(settings.embedding_model)
    except Exception as exc:
        logger.error("ML model loading failed: %s. Recommendation will degrade gracefully.", exc)

    logger.info("Startup complete.")


@app.on_event("shutdown")
async def shutdown():
    logger.info("Shutting down BOM Generator API.")


# ─── Global exception handler ─────────────────────────────────────────────────

@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception: %s", exc, exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"success": False, "detail": "An internal error occurred."},
    )


# ─── Routers ─────────────────────────────────────────────────────────────────

from routers import auth, bom, products, rules, analytics, export

app.include_router(auth.router,       prefix="/api/v1")
app.include_router(bom.router,        prefix="/api/v1")
app.include_router(products.router,   prefix="/api/v1")
app.include_router(rules.router,      prefix="/api/v1")
app.include_router(analytics.router,  prefix="/api/v1")
app.include_router(export.router,     prefix="/api/v1")


# ─── Health check ─────────────────────────────────────────────────────────────

@app.get("/health", tags=["Health"])
async def health():
    from ml.embeddings import model_version
    return {
        "status": "ok",
        "environment": settings.environment,
        "ml_model": model_version(),
        "firebase_project": settings.firebase_project_id or "not set",
    }

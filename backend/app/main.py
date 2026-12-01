
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import OperationalError, ProgrammingError

from .config import load_settings
from .health import router
from .api import router as v1

import logging

settings = load_settings()

app = FastAPI(
    title="BNS Legal Assistant",
    version="0.2.0"
)

# CORS Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(v1)


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {"loc": e["loc"], "msg": e["msg"]}
                for e in exc.errors()
            ]
        }
    )


@app.exception_handler(OperationalError)
@app.exception_handler(ProgrammingError)
async def unavailable_database(request: Request, exc: Exception):
    logging.getLogger(__name__).warning(
        "Database request failed (%s)",
        type(exc).__name__
    )
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Database unavailable or migration required"
        }
    )


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    logging.getLogger(__name__).exception(
        "Unexpected server error"
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"}
    )

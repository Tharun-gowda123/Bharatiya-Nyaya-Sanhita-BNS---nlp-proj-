from fastapi import APIRouter

router = APIRouter()


@router.get("/health", tags=["System"])
def health() -> dict[str, str]:
    """Report that the API process can serve requests."""
    return {"status": "ok"}

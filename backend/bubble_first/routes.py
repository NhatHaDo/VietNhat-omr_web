from __future__ import annotations

from fastapi import APIRouter, Body, HTTPException

from .detector import detect

router = APIRouter(prefix="/bubble-first", tags=["bubble-first"])


@router.post("/detect")
def detect_bubble_first(payload: dict = Body(...)):
    try:
        return detect(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


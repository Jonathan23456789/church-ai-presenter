from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from database import get_connection
from intent_classifier import classify_utterance_local
from providers import extract_hymn_from_url
from universal_search import (
    import_result_to_sqlite,
    list_missing_hymn_requests,
    run_universal_search,
    submit_missing_hymn_request,
)

app = FastAPI(title="Church AI Presenter Python Companion", version="2.0.0")


class AnalyzePayload(BaseModel):
    transcript: str


class UniversalSearchPayload(BaseModel):
    query: str
    language: str = "all"
    allowOnline: bool = True


class ExtractUrlPayload(BaseModel):
    url: str
    providerId: str = ""


class ImportHymnPayload(BaseModel):
    item: dict[str, Any]


class MissingHymnPayload(BaseModel):
    query: str
    language: str = "ar"
    notes: str = ""
    requesterUrl: str = ""


@app.get("/health")
def health():
    conn = get_connection()
    books = conn.execute("SELECT COUNT(*) FROM books").fetchone()[0]
    verses = conn.execute("SELECT COUNT(*) FROM verses").fetchone()[0]
    hymns = conn.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
    conn.close()
    return {"ok": True, "books": books, "verses": verses, "hymns": hymns}


@app.post("/analyze")
def analyze(payload: AnalyzePayload):
    if not payload.transcript.strip():
        raise HTTPException(status_code=400, detail="Transcript required")
    res = classify_utterance_local(payload.transcript)
    return {
        "transcript": payload.transcript,
        "intent": res.intent,
        "command": res.command,
        "confidence": res.confidence,
        "reason": res.reason,
    }


@app.post("/api/universal-search")
async def universal_search(payload: UniversalSearchPayload):
    if not payload.query.strip():
        raise HTTPException(status_code=400, detail="Search query is required")
    resp = await run_universal_search(
        query=payload.query,
        language=payload.language,
        allow_online=payload.allowOnline,
    )
    return asdict(resp)


@app.post("/api/universal-search/retrieve")
@app.post("/api/universal-search/extract-url")
async def extract_url(payload: ExtractUrlPayload):
    if not payload.url.strip():
        raise HTTPException(status_code=400, detail="URL is required")
    try:
        result = await extract_hymn_from_url(payload.url, payload.providerId)
        return asdict(result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/universal-search/import")
def import_hymn(payload: ImportHymnPayload):
    try:
        return import_result_to_sqlite(payload.item)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/universal-search/missing-requests")
def get_missing_requests():
    return list_missing_hymn_requests(30)


@app.post("/api/universal-search/missing-requests")
def create_missing_request(payload: MissingHymnPayload):
    if not payload.query.strip():
        raise HTTPException(status_code=400, detail="Query is required")
    return submit_missing_hymn_request(
        query=payload.query,
        language=payload.language,
        notes=payload.notes,
        requester_url=payload.requesterUrl,
    )


@app.websocket("/ws/hymn-search")
async def ws_hymn_search(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()
            query = str(data.get("query") or "").strip()
            if not query:
                await websocket.send_json({"type": "error", "message": "query is required"})
                continue

            async def _on_progress(status):
                await websocket.send_json({"type": "search:status", "provider": asdict(status)})

            resp = await run_universal_search(
                query=query,
                language=str(data.get("language") or "all"),
                allow_online=bool(data.get("allowOnline", True)),
                on_progress=_on_progress,
            )
            await websocket.send_json({"type": "search:complete", "response": asdict(resp)})
    except WebSocketDisconnect:
        return

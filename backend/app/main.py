"""
СинтексПруф — Sandbox API (FastAPI).

Раннер реальных инструментов анализа для Next.js-приложения:
  GET  /health                — живость, доступность Docker и образа песочницы;
  POST /api/sandbox/analyze   — анализ набора файлов в изолированном контейнере;
  POST /api/sandbox/upload    — то же для .zip-архива (multipart/form-data).

Нейросети здесь не вызываются: смысловое ревью делает Next.js (src/lib/ai).
Запуск:  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import hmac
import io
import logging
import os
import shutil
import zipfile
from pathlib import PurePosixPath
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import __version__
from .analyzers import SOURCE_EXT, analyze_workspace, detect_language
from .sandbox import SandboxUnavailable, docker_status, materialize, run_in_container

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sinteksproof.api")

MAX_FILES = 25
MAX_FILE_CHARS = 200_000
MAX_TOTAL_CHARS = 400_000
MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
SKIP_DIRS = {"node_modules", ".git", "__pycache__", "build", "dist", "venv", ".venv", "__MACOSX"}

app = FastAPI(
    title="СинтексПруф Sandbox API",
    version=__version__,
    description="Изолированный запуск gcc/g++, cppcheck, ruff и radon для C, C++ и Python.",
)

_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
if _origins:
    app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST"], allow_headers=["*"])


# ─────────────────────────────── модели ───────────────────────────────

class SourceFile(BaseModel):
    path: str = Field(min_length=1, max_length=400)
    language: str = Field(default="plaintext", max_length=24)
    content: str = Field(max_length=MAX_FILE_CHARS)


class AnalyzeRequest(BaseModel):
    files: list[SourceFile] = Field(max_length=MAX_FILES)


# ────────────────────────────── авторизация ──────────────────────────────

def verify_token(authorization: Annotated[str | None, Header()] = None) -> None:
    """Если задан SANDBOX_API_TOKEN, требуется заголовок Authorization: Bearer <токен>."""
    expected = os.getenv("SANDBOX_API_TOKEN", "").strip()
    if not expected:
        return
    given = authorization or ""
    if not hmac.compare_digest(given.encode(), f"Bearer {expected}".encode()):
        raise HTTPException(status_code=401, detail="Недействительный токен")


# ─────────────────────────────── помощники ───────────────────────────────

def _clean_path(raw: str) -> str | None:
    parts = [p for p in PurePosixPath(raw.replace("\\", "/")).parts if p not in {"", ".", "..", "/"}]
    if not parts or any(p in SKIP_DIRS for p in parts):
        return None
    return "/".join(parts)[:300]


def _validate(files: list[SourceFile]) -> list[dict[str, Any]]:
    """Оставляем только C/C++/Python с безопасными путями."""
    if not files:
        raise HTTPException(status_code=400, detail="Список файлов пуст")
    total = sum(len(f.content) for f in files)
    if total > MAX_TOTAL_CHARS:
        raise HTTPException(status_code=413, detail=f"Превышен лимит объёма: {total} символов")
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for f in files:
        path = _clean_path(f.path)
        if not path or path in seen or PurePosixPath(path).suffix.lower() not in SOURCE_EXT:
            continue
        seen.add(path)
        out.append({"path": path, "language": detect_language(path), "content": f.content})
    return out


def _empty_report(reason: str) -> dict[str, Any]:
    return {
        "engine": "sinteksproof-sandbox/2.0",
        "toolchain": [],
        "metrics": {
            "files": 0, "totalLines": 0, "codeLines": 0, "commentLines": 0, "commentRatio": 0.0,
            "avgFunctionLength": 0, "maxNestingDepth": 0, "cyclomaticComplexity": 0,
            "longestFunction": None, "duplicateBlocks": 0,
        },
        "complexity": {"estimate": "O(1)", "hotspots": []},
        "findings": [],
        "log": [f"[sandbox] {reason}"],
    }


def _analyze(files: list[dict[str, Any]]) -> dict[str, Any]:
    if not files:
        return _empty_report("нет файлов C, C++ или Python — инструменты песочницы не запускались")
    workspace = materialize(files)
    try:
        try:
            return run_in_container(workspace)
        except SandboxUnavailable as exc:
            logger.warning("Песочница недоступна: %s", exc)
            # Компиляторы вне контейнера не запускаем: недоверенный код не должен
            # исполняться рядом с секретами API.
            report = analyze_workspace(workspace, run_tools=False)
            report["log"].insert(0, f"[warn] {exc}")
            return report
    finally:
        shutil.rmtree(workspace, ignore_errors=True)


# ──────────────────────────────── роуты ────────────────────────────────
# Обработчики синхронные: FastAPI выполняет их в пуле потоков, и долгий
# запуск контейнера не блокирует цикл событий.

@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "version": __version__, **docker_status()}


@app.post("/api/sandbox/analyze", dependencies=[Depends(verify_token)])
def sandbox_analyze(payload: AnalyzeRequest) -> dict[str, Any]:
    """Контракт ответа совпадает с TS-типом SandboxReport (src/lib/types.ts)."""
    return _analyze(_validate(payload.files))


@app.post("/api/sandbox/upload", dependencies=[Depends(verify_token)])
def sandbox_upload(archive: Annotated[UploadFile, File()]) -> dict[str, Any]:
    if not (archive.filename or "").lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Ожидается .zip-архив")
    raw = archive.file.read(MAX_ARCHIVE_BYTES + 1)
    if len(raw) > MAX_ARCHIVE_BYTES:
        raise HTTPException(status_code=413, detail="Архив больше 8 МБ")

    files: list[SourceFile] = []
    unpacked = 0
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            for info in zf.infolist():
                if info.is_dir() or info.file_size > MAX_FILE_CHARS * 4:
                    continue
                # Символические ссылки в zip (атрибут S_IFLNK) пропускаем.
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    continue
                if PurePosixPath(info.filename).suffix.lower() not in SOURCE_EXT:
                    continue
                unpacked += info.file_size
                if unpacked > MAX_TOTAL_CHARS * 4:  # защита от zip-бомбы
                    break
                content = zf.read(info).decode("utf-8", errors="replace")[:MAX_FILE_CHARS]
                files.append(SourceFile(path=info.filename[:400], content=content))
                if len(files) >= MAX_FILES:
                    break
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="Повреждённый архив") from exc

    return _analyze(_validate(files))

"""
СинтексПруф — анализ каталога с исходниками.

Модуль исполняется ВНУТРИ контейнера-песочницы (run_analysis.py). Он запускает
реальные инструменты (gcc/g++, cppcheck, ruff, radon), собирает метрики и
возвращает JSON того же вида, что TypeScript-тип SandboxReport.

В API-процессе (если Docker недоступен) модуль вызывается с run_tools=False:
выполнять компилятор на недоверенном коде вне изоляции нельзя — например,
`#include "/proc/self/environ"` вывел бы переменные окружения в отчёт.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

ENGINE = "sinteksproof-sandbox/2.0"

C_EXT = {".c", ".h"}
CPP_EXT = {".cpp", ".cc", ".cxx", ".hpp", ".hh", ".hxx"}
PY_EXT = {".py"}
SOURCE_EXT = C_EXT | CPP_EXT | PY_EXT

TOOL_TIMEOUT = 20  # секунд на один запуск инструмента
MAX_TOOL_FINDINGS = 40


def detect_language(path: str) -> str:
    suffix = Path(path).suffix.lower()
    if suffix in C_EXT:
        return "c"
    if suffix in CPP_EXT:
        return "cpp"
    if suffix in PY_EXT:
        return "python"
    return "plaintext"


def _run(cmd: list[str], cwd: Path) -> tuple[str, str | None]:
    """Запуск без shell и с таймаутом. Возвращает (вывод, ошибка запуска)."""
    if shutil.which(cmd[0]) is None:
        return "", "не установлен"
    try:
        proc = subprocess.run(  # noqa: S603 — список аргументов, shell не используется
            cmd, cwd=cwd, capture_output=True, text=True, timeout=TOOL_TIMEOUT, check=False
        )
        return (proc.stdout or "") + (proc.stderr or ""), None
    except subprocess.TimeoutExpired:
        return "", f"превышен таймаут {TOOL_TIMEOUT} с"


def _rel(path: str, workspace: Path) -> str:
    """Путь из вывода инструмента → путь относительно workspace."""
    p = Path(path.strip())
    if not p.is_absolute():
        return p.as_posix().removeprefix("./")
    try:
        return p.resolve().relative_to(workspace.resolve()).as_posix()
    except ValueError:
        return p.name


def _finding(path: str, line: int, severity: str, category: str, title: str,
             message: str, suggestion: str | None = None) -> dict[str, Any]:
    return {
        "filePath": path,
        "line": max(1, line),
        "endLine": None,
        "severity": severity,
        "category": category,
        "title": title[:200],
        "message": message[:2000],
        "suggestion": suggestion,
        "origin": "sandbox",
    }


# ─────────────────────────── gcc / g++ ───────────────────────────

GCC_LINE = re.compile(r"^(?P<file>[^:\n]+):(?P<line>\d+):(?:\d+:)?\s+(?P<kind>fatal error|error|warning):\s+(?P<msg>.+)$")
MINOR_WARNINGS = ("-Wunused", "-Wsign-compare", "-Wpedantic", "-Wparentheses", "-Wmissing-field-initializers")


def run_compiler(workspace: Path, files: list[dict[str, Any]], log: list[str], used: set[str]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    for item in files:
        language = item["language"]
        if language not in {"c", "cpp"} or Path(item["path"]).suffix.lower() in {".h", ".hpp", ".hh", ".hxx"}:
            continue
        compiler = "gcc" if language == "c" else "g++"
        std = "-std=c17" if language == "c" else "-std=c++20"
        output, err = _run(
            [compiler, std, "-fsyntax-only", "-fmax-errors=20", "-Wall", "-Wextra", "-Wpedantic", "-I", ".", item["path"]],
            workspace,
        )
        if err:
            log.append(f"[{compiler}] {item['path']}: {err}")
            continue
        used.add(f"{compiler} {std} -Wall -Wextra -Wpedantic")
        count = 0
        for raw in output.splitlines():
            m = GCC_LINE.match(raw.strip())
            if not m:
                continue
            count += 1
            kind, msg = m.group("kind"), m.group("msg")
            if kind != "warning":
                severity = "critical"
            elif any(flag in msg for flag in MINOR_WARNINGS):
                severity = "minor"
            else:
                severity = "major"
            category = "memory" if re.search(r"free|alloc|leak|dangling", msg) else "security" if "format" in msg else "correctness"
            findings.append(_finding(
                _rel(m.group("file"), workspace), int(m.group("line")), severity, category,
                f"{compiler}: {msg}"[:180], f"Диагностика компилятора {compiler}: {msg}",
                "Исправьте предупреждение: сборка с -Werror должна проходить чисто.",
            ))
        log.append(f"[{compiler}] {item['path']}: {'диагностик: ' + str(count) if count else 'без ошибок и предупреждений'}")
    return findings[:MAX_TOOL_FINDINGS]


# ─────────────────────────── cppcheck ───────────────────────────

CPPCHECK_LINE = re.compile(r"^(?P<file>[^:\n]+):(?P<line>\d+):(?P<sev>\w+):(?P<id>[\w\-]+):(?P<msg>.+)$")
CPPCHECK_SEVERITY = {"error": "critical", "warning": "major", "performance": "minor", "portability": "minor", "style": "minor", "information": "info"}
CPPCHECK_CATEGORY = {
    "memleak": "memory", "memleakOnRealloc": "memory", "doubleFree": "memory", "deallocuse": "memory", "resourceLeak": "memory",
    "nullPointer": "pointers", "nullPointerRedundantCheck": "pointers", "danglingLifetime": "pointers",
    "uninitvar": "correctness", "arrayIndexOutOfBounds": "security", "bufferAccessOutOfBounds": "security",
}


def run_cppcheck(workspace: Path, log: list[str], used: set[str]) -> list[dict[str, Any]]:
    output, err = _run(
        [
            "cppcheck", "--enable=warning,style,performance,portability", "--inconclusive", "--quiet",
            "--suppress=missingIncludeSystem", "--suppress=checkersReport", "--suppress=unmatchedSuppression",
            "--template={file}:{line}:{severity}:{id}:{message}", ".",
        ],
        workspace,
    )
    if err:
        log.append(f"[cppcheck] {err}")
        return []
    used.add("cppcheck")
    findings: list[dict[str, Any]] = []
    for raw in output.splitlines():
        m = CPPCHECK_LINE.match(raw.strip())
        if not m:
            continue
        rule = m.group("id")
        findings.append(_finding(
            _rel(m.group("file"), workspace), int(m.group("line")),
            CPPCHECK_SEVERITY.get(m.group("sev"), "minor"), CPPCHECK_CATEGORY.get(rule, "correctness"),
            f"cppcheck {rule}: {m.group('msg')}"[:180], m.group("msg"),
            f"Описание правила: https://cppcheck.sourceforge.io/ (id: {rule})",
        ))
    log.append(f"[cppcheck] диагностик: {len(findings)}")
    return findings[:MAX_TOOL_FINDINGS]


# ─────────────────────────── ruff / radon ───────────────────────────

RUFF_SEVERITY = {"E": "minor", "W": "info", "F": "major", "B": "major"}


def run_ruff(workspace: Path, log: list[str], used: set[str]) -> list[dict[str, Any]]:
    output, err = _run(
        ["ruff", "check", "--no-cache", "--exit-zero", "--output-format", "json", "--select", "E,W,F,B", "."],
        workspace,
    )
    if err:
        log.append(f"[ruff] {err}")
        return []
    used.add("ruff (E, W, F, B)")
    findings: list[dict[str, Any]] = []
    try:
        for item in json.loads(output or "[]"):
            code = str(item.get("code") or "E000")
            fix = item.get("fix") or {}
            findings.append(_finding(
                _rel(str(item.get("filename", "")), workspace), int((item.get("location") or {}).get("row", 1)),
                RUFF_SEVERITY.get(code[0], "minor"), "style" if code[0] in "EW" else "correctness",
                f"ruff {code}: {item.get('message', '')}"[:180], str(item.get("message", "")),
                fix.get("message") if isinstance(fix, dict) else None,
            ))
    except (json.JSONDecodeError, TypeError, AttributeError, ValueError):
        log.append("[ruff] вывод не разобран")
        return []
    log.append(f"[ruff] диагностик: {len(findings)}")
    return findings[:MAX_TOOL_FINDINGS]


def run_radon(workspace: Path, used: set[str]) -> int | None:
    output, err = _run(["radon", "cc", "-s", "-j", "."], workspace)
    if err:
        return None
    try:
        data = json.loads(output or "{}")
        used.add("radon cc")
        return sum(b.get("complexity", 0) for blocks in data.values() if isinstance(blocks, list) for b in blocks)
    except (json.JSONDecodeError, AttributeError):
        return None


# ─────────────────────────── метрики ───────────────────────────

C_FUNC = re.compile(r"^[A-Za-z_][\w:<>,\s*&\[\]]*\s+\**([A-Za-z_~]\w*)\s*\([^;]*\)\s*(?:const\s*)?\{?\s*$")
PY_FUNC = re.compile(r"^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(")
NOT_FUNC = re.compile(r"^(if|for|while|switch|return|else|catch|do|sizeof)\b")
STRINGS = re.compile(r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'')


def _strip_c(content: str) -> list[str]:
    """Код C/C++ без строк и комментариев (построчно)."""
    no_block = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), content, flags=re.S)
    return [re.sub(r"//.*$", "", STRINGS.sub('""', line)) for line in no_block.split("\n")]


def _functions(item: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if item["language"] == "python":
        lines = item["content"].split("\n")
        for i, raw in enumerate(lines):
            m = PY_FUNC.match(raw)
            if not m:
                continue
            base = len(m.group(1).expandtabs(4))
            end, depth = i, 0
            for j in range(i + 1, len(lines)):
                if not lines[j].strip():
                    continue
                ind = len(lines[j]) - len(lines[j].lstrip())
                if ind <= base:
                    break
                end = j
                depth = max(depth, (ind - base) // 4 - 1)
            out.append({"name": m.group(2), "lines": end - i + 1, "depth": depth})
        return out

    code = _strip_c(item["content"])
    i = 0
    while i < len(code):
        t = code[i].strip()
        m = C_FUNC.match(t)
        if not m or NOT_FUNC.match(t):
            i += 1
            continue
        depth = peak = 0
        started = False
        j = i
        while j < len(code):
            for ch in code[j]:
                if ch == "{":
                    depth += 1
                    started = True
                    peak = max(peak, depth)
                elif ch == "}":
                    depth -= 1
            if started and depth <= 0:
                break
            if not started and j > i + 2:
                break
            j += 1
        if started:
            out.append({"name": m.group(1), "lines": j - i + 1, "depth": max(0, peak - 1)})
            i = j + 1
        else:
            i += 1
    return out


def collect_metrics(files: list[dict[str, Any]], cyclomatic: int | None) -> dict[str, Any]:
    total = comments = code_lines = 0
    functions: list[dict[str, Any]] = []
    windows: set[str] = set()
    duplicates = 0
    for item in files:
        lines = item["content"].split("\n")
        total += len(lines)
        marker = ("#",) if item["language"] == "python" else ("//", "/*", "*")
        for raw in lines:
            s = raw.strip()
            if not s:
                continue
            if s.startswith(marker):
                comments += 1
            else:
                code_lines += 1
        for fn in _functions(item):
            functions.append({**fn, "file": item["path"]})
        significant = [ln.strip() for ln in lines if len(ln.strip()) > 12 and not ln.strip().startswith(marker)]
        k = 0
        while k + 5 < len(significant):
            key = "\n".join(significant[k:k + 6])
            if key in windows:
                duplicates += 1
                k += 6
            else:
                windows.add(key)
                k += 1

    longest = max(functions, key=lambda f: f["lines"], default=None)
    return {
        "files": len(files),
        "totalLines": total,
        "codeLines": code_lines,
        "commentLines": comments,
        "commentRatio": round(comments / total, 4) if total else 0.0,
        "avgFunctionLength": round(sum(f["lines"] for f in functions) / len(functions), 1) if functions else 0,
        "maxNestingDepth": max((f["depth"] for f in functions), default=0),
        "cyclomaticComplexity": cyclomatic if cyclomatic is not None else len(functions),
        "longestFunction": {"name": longest["name"], "lines": longest["lines"], "file": longest["file"]} if longest else None,
        "duplicateBlocks": duplicates,
    }


def estimate_complexity(files: list[dict[str, Any]]) -> dict[str, Any]:
    """Грубая оценка по вложенности циклов (подробную даёт встроенный TS-движок)."""
    order = ["O(1)", "O(N)", "O(N log N)", "O(N^2)", "O(N^3)"]
    worst = 0
    hotspots: list[dict[str, Any]] = []
    for item in files:
        lines = item["content"].split("\n") if item["language"] == "python" else _strip_c(item["content"])
        stack: list[int] = []
        for idx, raw in enumerate(lines, start=1):
            code = re.sub(r"#.*$", "", raw) if item["language"] == "python" else raw
            if not code.strip():
                continue
            indent = len(code) - len(code.lstrip())
            while stack and stack[-1] >= indent:
                stack.pop()
            if re.search(r"\b(for|while)\b\s*[(\w]", code):
                stack.append(indent)
                if len(stack) >= 2:
                    estimate = "O(N^2)" if len(stack) == 2 else "O(N^3)"
                    worst = max(worst, order.index(estimate))
                    hotspots.append({"file": item["path"], "line": idx, "estimate": estimate,
                                     "reason": f"Вложенность циклов: {len(stack)}"})
                else:
                    worst = max(worst, 1)
            if re.search(r"\b(sorted|std::sort|qsort)\s*\(|\.sort\s*\(", code):
                worst = max(worst, 2)
    return {"estimate": order[worst], "hotspots": hotspots[:12]}


# ─────────────────────────── точка входа ───────────────────────────

def read_workspace(workspace: Path) -> list[dict[str, Any]]:
    files: list[dict[str, Any]] = []
    for path in sorted(workspace.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        language = detect_language(path.name)
        if language == "plaintext":
            continue
        files.append({
            "path": path.relative_to(workspace).as_posix(),
            "language": language,
            "content": path.read_text(encoding="utf-8", errors="replace"),
        })
    return files


def analyze_workspace(workspace: Path, run_tools: bool = True) -> dict[str, Any]:
    """Прогон по каталогу. Возвращает SandboxReport."""
    files = read_workspace(workspace)
    log: list[str] = []
    used: set[str] = set()
    findings: list[dict[str, Any]] = []
    cyclomatic: int | None = None
    langs = {f["language"] for f in files}

    if run_tools:
        log.append(f"[sandbox] {ENGINE}: изолированный контейнер, файлов: {len(files)}")
        if langs & {"c", "cpp"}:
            findings += run_compiler(workspace, files, log, used)
            findings += run_cppcheck(workspace, log, used)
        if "python" in langs:
            findings += run_ruff(workspace, log, used)
            cyclomatic = run_radon(workspace, used)
    else:
        log.append("[sandbox] Docker недоступен: компиляторы не запускались, собраны только метрики")

    return {
        "engine": ENGINE if run_tools else f"{ENGINE} (без инструментов)",
        "toolchain": sorted(used),
        "metrics": collect_metrics(files, cyclomatic),
        "complexity": estimate_complexity(files),
        "findings": findings[:120],
        "log": log,
    }

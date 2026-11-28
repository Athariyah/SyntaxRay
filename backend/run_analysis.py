#!/usr/bin/env python3
"""
Точка входа ВНУТРИ контейнера-песочницы.

    python3 /opt/sinteksproof/run_analysis.py /workspace

Печатает один JSON-объект (SandboxReport) в stdout. Сеть в контейнере отключена.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.analyzers import analyze_workspace  # noqa: E402


def main() -> int:
    workspace = Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace")
    if not workspace.is_dir():
        print(json.dumps({"error": f"каталог {workspace} не найден"}, ensure_ascii=False))
        return 1
    print(json.dumps(analyze_workspace(workspace, run_tools=True), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

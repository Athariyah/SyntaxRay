"""
СинтексПруф — запуск анализа в одноразовом Docker-контейнере.

Ограничения контейнера:
  • network_mode="none"            — без сети;
  • read_only=True + tmpfs /tmp    — неизменяемая корневая ФС, /tmp с noexec;
  • cap_drop=["ALL"], no-new-privileges, user 1000:1000;
  • mem_limit, nano_cpus=1 CPU, pids_limit=64;
  • SANDBOX_TIMEOUT                — по истечении контейнер убивается.

API запускает контейнеры через docker.sock хоста (Docker-out-of-Docker), поэтому
каталог с исходниками должен существовать по ОДИНАКОВОМУ пути и в API-контейнере,
и на хосте: SANDBOX_WORKDIR монтируется в compose как /tmp/sinteksproof:/tmp/sinteksproof.
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
from pathlib import Path
from typing import Any

logger = logging.getLogger("sinteksproof.sandbox")

SANDBOX_IMAGE = os.getenv("SANDBOX_IMAGE", "sinteksproof/sandbox:latest")
SANDBOX_TIMEOUT = int(os.getenv("SANDBOX_TIMEOUT", "60"))
MEM_LIMIT = os.getenv("SANDBOX_MEM_LIMIT", "512m")
WORKDIR = Path(os.getenv("SANDBOX_WORKDIR", tempfile.gettempdir()))


class SandboxUnavailable(RuntimeError):
    """Docker или образ песочницы недоступны — нужен запасной путь."""


def safe_join(root: Path, relative: str) -> Path:
    """Путь внутри root; `../` и абсолютные пути отклоняются."""
    target = (root / relative).resolve()
    if not target.is_relative_to(root.resolve()):
        raise ValueError(f"Недопустимый путь: {relative}")
    return target


def materialize(files: list[dict[str, Any]]) -> Path:
    """Раскладывает файлы во временный каталог, читаемый пользователем песочницы (uid 1000)."""
    WORKDIR.mkdir(parents=True, exist_ok=True)
    # resolve(): симлинки и короткие имена (/tmp → /private/tmp, 8.3 в Windows).
    workspace = Path(tempfile.mkdtemp(prefix="sp-", dir=WORKDIR)).resolve()
    workspace.chmod(0o755)
    for item in files:
        target = safe_join(workspace, item["path"])
        target.parent.mkdir(parents=True, exist_ok=True)
        for parent in target.relative_to(workspace).parents:
            (workspace / parent).chmod(0o755)
        target.write_text(item["content"], encoding="utf-8", errors="replace")
        target.chmod(0o644)
    return workspace


def docker_status() -> dict[str, bool]:
    """Для /health: доступен ли Docker и собран ли образ песочницы."""
    try:
        import docker
        from docker.errors import DockerException, ImageNotFound
    except ImportError:
        return {"docker": False, "image": False}
    try:
        client = docker.from_env()
        client.ping()
        try:
            client.images.get(SANDBOX_IMAGE)
            return {"docker": True, "image": True}
        except ImageNotFound:
            return {"docker": True, "image": False}
    except (DockerException, OSError):
        return {"docker": False, "image": False}


def _parse_report(stdout: str) -> dict[str, Any]:
    for line in reversed(stdout.strip().splitlines()):
        line = line.strip()
        if line.startswith("{"):
            data = json.loads(line)
            if "error" in data:
                raise SandboxUnavailable(f"песочница: {data['error']}")
            return data
    raise SandboxUnavailable("песочница не вернула JSON-отчёт")


def run_in_container(workspace: Path) -> dict[str, Any]:
    """Анализ в одноразовом контейнере. Каталог workspace не удаляет — это делает вызывающий."""
    try:
        import docker
        from docker.errors import DockerException, ImageNotFound
    except ImportError as exc:
        raise SandboxUnavailable("пакет docker не установлен") from exc

    try:
        client = docker.from_env()
        client.ping()
    except (DockerException, OSError) as exc:
        raise SandboxUnavailable(f"Docker недоступен: {exc}") from exc

    container = None
    try:
        container = client.containers.run(
            image=SANDBOX_IMAGE,
            entrypoint=["python3", "/opt/sinteksproof/run_analysis.py"],
            command=["/workspace"],
            volumes={str(workspace): {"bind": "/workspace", "mode": "ro"}},
            working_dir="/workspace",
            network_mode="none",
            mem_limit=MEM_LIMIT,
            nano_cpus=1_000_000_000,
            pids_limit=64,
            read_only=True,
            tmpfs={"/tmp": "rw,noexec,nosuid,size=64m"},
            cap_drop=["ALL"],
            security_opt=["no-new-privileges"],
            user="1000:1000",
            detach=True,
        )
        try:
            result = container.wait(timeout=SANDBOX_TIMEOUT)
        except Exception as exc:  # requests.ReadTimeout / ConnectionError
            container.kill()
            raise SandboxUnavailable(f"анализ не уложился в {SANDBOX_TIMEOUT} с") from exc
        stdout = container.logs(stdout=True, stderr=False).decode("utf-8", errors="replace")
        if result.get("StatusCode", 1) != 0:
            stderr = container.logs(stdout=False, stderr=True).decode("utf-8", errors="replace")
            logger.warning("Песочница завершилась с кодом %s: %s", result.get("StatusCode"), stderr[-500:])
        return _parse_report(stdout)
    except ImageNotFound as exc:
        raise SandboxUnavailable(
            f"образ {SANDBOX_IMAGE} не найден — соберите: "
            f"docker build -t {SANDBOX_IMAGE} -f backend/sandbox.Dockerfile backend"
        ) from exc
    except DockerException as exc:
        raise SandboxUnavailable(f"ошибка Docker: {exc}") from exc
    finally:
        if container is not None:
            try:
                container.remove(force=True)
            except DockerException:
                pass

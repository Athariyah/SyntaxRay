# ─────────────────────────────────────────────────────────────
# Образ ПЕСОЧНИЦЫ: компиляторы и статические анализаторы.
# Запускается одноразово, без сети, от непривилегированного пользователя.
#   docker build -t sinteksproof/sandbox:latest -f backend/sandbox.Dockerfile backend
# ─────────────────────────────────────────────────────────────
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update && apt-get install -y --no-install-recommends gcc g++ libc6-dev cppcheck \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir ruff==0.9.2 radon==6.0.1

# Только анализатор — без FastAPI и Docker SDK.
WORKDIR /opt/sinteksproof
COPY app/__init__.py ./app/__init__.py
COPY app/analyzers.py ./app/analyzers.py
COPY run_analysis.py ./run_analysis.py

RUN useradd -u 1000 -m runner && chown -R root:root /opt/sinteksproof && chmod -R a+rX /opt/sinteksproof
USER runner

WORKDIR /workspace
ENTRYPOINT ["python3", "/opt/sinteksproof/run_analysis.py"]
CMD ["/workspace"]

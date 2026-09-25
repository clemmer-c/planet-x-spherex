# One image for the whole site: builds the React frontend, then runs the FastAPI backend, which
# serves the API under /api and the built website at /.
#
#   docker build -t spherex-star-gazing .
#   docker run -p 10000:10000 spherex-star-gazing      # then open http://localhost:10000

# ---- 1. Build the frontend ----
FROM node:22-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. Backend + built site ----
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    STATIC_DIR=/app/static \
    CACHE_DIR=/tmp/spherex-cache \
    FLAGS_SQLITE_PATH=/tmp/spherex-data/flags.sqlite3
WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install -r requirements.txt

COPY backend/app ./app
COPY --from=frontend /frontend/dist ./static

# Don't run as root.
RUN useradd --create-home --uid 10001 app
USER app

# Render tells the app which port to use through $PORT (10000 by default).
EXPOSE 10000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers --forwarded-allow-ips='*'"]

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS dependencies
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev


FROM python:3.12-slim
WORKDIR /app/backend

ENV PATH="/app/backend/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

# data/ holds the database when DATABASE_PATH is not set.
RUN addgroup --system app \
    && adduser --system --ingroup app app \
    && mkdir data \
    && chown app:app data

COPY --from=dependencies /app/backend/.venv .venv
COPY backend/app app
COPY frontend /app/frontend

USER app
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port $PORT"]

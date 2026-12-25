FROM node:22-slim AS page
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tools tools
COPY frontend frontend
RUN npm run build


FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS dependencies
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev


FROM python:3.12-slim
WORKDIR /app/backend

ENV PATH="/app/backend/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    MALLOC_ARENA_MAX=1 \
    HOST=0.0.0.0 \
    PORT=8080

# data/ holds the database when DATABASE_PATH is not set.
RUN addgroup --system app \
    && adduser --system --ingroup app app \
    && mkdir data \
    && chown app:app data

COPY --from=dependencies /app/backend/.venv .venv
COPY backend/app app
COPY --from=page /app/frontend/dist /app/frontend/dist

# -OO leaves out docstrings. Compiled here, once: compiling at every start takes time, and memory
# that is never given back. A file that cannot be compiled is compiled when it is loaded, as ever.
RUN python -OO -m compileall -q /usr/local/lib/python3.12 .venv app || true
ENV PYTHONDONTWRITEBYTECODE=1

USER app
EXPOSE 8080
CMD ["sh", "-c", "exec python -OO -m app"]

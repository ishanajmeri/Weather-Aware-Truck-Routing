FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DJANGO_DEBUG=0 FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --uid 10001 --no-create-home milecast
COPY backend/ ./
COPY --from=frontend /app/frontend/dist /app/frontend/dist
USER milecast
EXPOSE 8000
CMD ["gunicorn", "milecast.wsgi:application", "--bind", "0.0.0.0:8000", "--threads", "4", "--timeout", "90"]

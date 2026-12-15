FROM node:22-slim AS frontend

WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
COPY --from=frontend /src/dist ./frontend/dist

CMD gunicorn --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 30 app:app

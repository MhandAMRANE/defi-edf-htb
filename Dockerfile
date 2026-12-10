FROM node:24-bookworm-slim AS interface
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ENV VITE_API_URL=""
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./backend
COPY commun ./commun
COPY ingestion ./ingestion
COPY scripts ./scripts
COPY docker ./docker
COPY config ./config
COPY demo ./demo
COPY --from=interface /build/frontend/dist ./frontend/dist
# Les permissions locales (ex. fichiers 0600) ne doivent pas empêcher
# l’utilisateur non privilégié de lire le code copié dans l’image.
RUN useradd --create-home htb && chmod -R a+rX /app
USER htb
EXPOSE 8000
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]

# Image du backend. Le contexte de construction est la racine du dépôt (voir docker-compose.yml),
# car le backend s'appuie aussi sur rag/ (moteur de recherche), data_latex/ (corpus) et docs/.
# Dans le conteneur, le dépôt est reproduit sous /repo : les chemins relatifs du code restent valables.
FROM python:3.12-slim

# uv vient de PyPI : le registre ghcr.io est souvent lent ou inaccessible depuis certains réseaux.
RUN pip install --no-cache-dir --retries 10 --timeout 60 uv

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_HTTP_TIMEOUT=120

# Bibliothèques système d'OpenCV (PaddleOCR) et d'OpenMP (PyTorch, Paddle).
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /repo/backend

# Dépendances du lockfile (base + groupe « video »), sans les outils de test.
# PyTorch est installé en version CPU : on écarte torch et les paquets CUDA (nvidia-*, triton) de la liste.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv export --frozen --no-dev --group video --no-hashes --no-emit-project -o /tmp/req.txt \
    && grep -v -E "^(torch|nvidia-|triton)" /tmp/req.txt > /tmp/req-cpu.txt \
    && uv pip install --system --index-url https://download.pytorch.org/whl/cpu "$(grep -E '^torch==' /tmp/req.txt | cut -d';' -f1 | tr -d ' ')" \
    && uv pip install --system -r /tmp/req-cpu.txt

COPY backend/app ./app

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

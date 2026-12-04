# ResearchMind AI

**English** · [Français](README.md)

**Multimodal scientific intelligence platform**: import research sources (PDFs, videos, YouTube, web pages, images, notes), ask them questions and get answers **that cite the exact passage**, structure your project (Research Twin) and build a human-validated knowledge graph with five specialised agents.

Integrated project **5DS2, ESPRIM**, team **DeepMinds**.

![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Neo4j](https://img.shields.io/badge/Neo4j-5-4581C3?logo=neo4j&logoColor=white)
![Ollama](https://img.shields.io/badge/LLM-qwen2.5%3A3b%20(local)-000000)
![Tests](https://img.shields.io/badge/backend%20tests-293%20passed-brightgreen)

> **Core principle: an answer must never be made up.**
> Every answer quotes a real sentence from the source (the page of a PDF, the second of a video). When the source does not contain the answer, the platform says so, and it does not even call the LLM when the closest passage is not relevant enough.

---

## Table of contents

1. [Features](#1-features)
2. [Architecture](#2-architecture)
3. [Tech stack](#3-tech-stack)
4. [Repository layout](#4-repository-layout)
5. [Prerequisites](#5-prerequisites)
6. [Quick start with Docker (recommended)](#6-quick-start-with-docker-recommended)
7. [Local development setup](#7-local-development-setup)
8. [Configuration: environment variables](#8-configuration-environment-variables)
9. [External services and data](#9-external-services-and-data)
10. [Functional test guide (acceptance testing)](#10-functional-test-guide-acceptance-testing)
11. [Automated tests and quality](#11-automated-tests-and-quality)
12. [API reference](#12-api-reference)
13. [Security](#13-security)
14. [Troubleshooting](#14-troubleshooting)
15. [Known limitations](#15-known-limitations)
16. [Further documentation](#16-further-documentation)

---

## 1. Features

| Module | What the user does | Technical highlights |
|---|---|---|
| **Authentication** | Sign up and sign in with email and password, Google, GitHub or LinkedIn | Supabase Auth; the backend never sees passwords and verifies the JWT signature |
| **Projects** | Create a research project (title, problem statement, question, status) | Per-project roles: owner, editor, reader |
| **Multimodal sources** | Import a PDF, an image, a document (`.docx`, `.md`, `.txt`), a web page, a YouTube video or a video file | Background processing with live status updates; PaddleOCR; faster-whisper transcription; YouTube subtitles without downloading the video |
| **Research assistant** | Ask a question about a source or about the arXiv corpus | Hybrid search (BM25 + mE5-base, RRF fusion, reranker); **extractive** answer with an exact, timestamped quote; explicit refusal when off-topic |
| **Library** | Browse 139 open-access arXiv papers (6 fields), search, filter, read the PDF | `data_latex/` corpus, opens at the cited passage |
| **Research Twin** | Keep a living model of the project (question, objectives, hypotheses, methods, datasets, results, limitations, next steps) and receive AI suggestions | Every suggestion carries the exact source sentence, checked by code; nothing is added without validation; full timeline |
| **Knowledge Graph** | Extract methods, datasets, results and concepts, validate them, explore the graph, query it, have it reviewed | **5-agent** system (see below); Neo4j; human validation required |
| **Collaboration** | Invite members by email, manage roles, follow project activity | Invitations (optional SMTP), activity log, notifications |
| **History** | Find questions, sources, projects and actions; pin, rename, hide | Unified timeline, filters by type and period |
| **Dashboard** | Track your activity by day, week or year | Aggregated in the browser's time zone |
| **Subscriptions** | Upgrade to the Researcher or Lab plan (monthly or yearly), manage the subscription, view invoices | Stripe Checkout and Customer Portal; the plan is changed **only** by the signed webhook |

### The five Knowledge Graph agents

| Agent | Role | File |
|---|---|---|
| **Document Agent** | Reads an imported document or a corpus paper, splits it into passages and runs the extraction as a background job | `backend/app/services/knowledge_jobs.py` |
| **Knowledge Agent** | The local LLM proposes typed entities (Method, Dataset, Result, Concept) with the sentence that mentions them | `backend/app/services/extraction.py` |
| **Verification Agent** | **Deterministic check, no LLM**: `VERIFIED` (sentence found word for word), `NEEDS_REVIEW` (close sentence), `REJECTED` (never proposed) | `backend/app/services/extraction.py` (`verifier`) |
| **Reasoning Agent** | Answers questions about the validated graph with traceable traversals (neighbours, paths, most frequent entities, gaps, similar documents) | `backend/app/services/reasoning.py` |
| **Critic Agent** | Flags duplicates, type conflicts, diverging results and weak evidence; changes nothing without the user's decision | `backend/app/services/critic.py` |

---

## 2. Architecture

```mermaid
flowchart LR
    U["Browser"] --> FE["Next.js frontend<br/>:3000"]
    FE -- "sign-in" --> SB[("Supabase Auth")]
    FE -- "REST + Bearer JWT" --> BE["FastAPI backend<br/>:8000"]
    BE -- "verifies the signature<br/>(HS256 or JWKS)" --> SB
    BE --> DB[("PostgreSQL 16<br/>or SQLite locally")]
    BE --> N4J[("Neo4j 5<br/>graph")]
    BE --> OL["Ollama<br/>qwen2.5:3b :11434"]
    BE --> ML["Local models<br/>faster-whisper, mE5-base,<br/>reranker, PaddleOCR"]
    BE --> RAG["rag/ + data_latex/<br/>arXiv corpus"]
    BE --> ST["Stripe<br/>Checkout + webhooks"]
    BE --> SMTP["SMTP<br/>(optional)"]
```

**Design choices**

- **Modular monolith**: a single FastAPI backend, organised into `api/routes/` (HTTP), `services/` (business logic) and `models/` (SQLAlchemy).
- **Local AI**: the LLM (Ollama) and every model run on the machine. No document is sent to an external AI service.
- **Background jobs**: FastAPI `BackgroundTasks`; the frontend polls the API every 3 seconds while a job runs.
- **Database schema**: `init_db()` creates missing tables at startup (`Base.metadata.create_all`), without a migration tool.

### Anti-hallucination answer pipeline

```mermaid
flowchart TD
    Q["Question"] --> S["Hybrid search<br/>BM25 + mE5-base, RRF fusion, reranker"]
    S --> P{"Best reranker score<br/>above the floor?"}
    P -- no --> HS["Off-topic<br/>(the LLM is not called)"]
    P -- yes --> V["The LLM points to the evidence sentence<br/>(enforced JSON, temperature 0)"]
    V --> C{"Does the sentence exist<br/>in the passage?<br/>(checked by code)"}
    C -- no --> F["Low confidence or off-topic"]
    C -- yes --> CIT["Quote = exact source sentence,<br/>chosen by code, timestamped"]
    CIT --> R["Optional rephrasing,<br/>rejected if it adds a word or flips a negation"]
```

The LLM only **points to** a sentence: the text shown as the quote is always a real excerpt of the source (`backend/app/services/video/qa.py`).

---

## 3. Tech stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS v4, `@supabase/ssr` |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Pydantic v2, uv (dependency management) |
| Data | PostgreSQL 16 (Docker) or SQLite (local), Neo4j 5 Community |
| AI | Ollama `qwen2.5:3b`, faster-whisper `small`, `intfloat/multilingual-e5-base`, `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`, PaddleOCR |
| Ingestion | `pypdf`, `python-docx`, `trafilatura`, `youtube-transcript-api` |
| Services | Supabase Auth, Stripe, SMTP |
| Containers | Docker Compose (`db`, `neo4j`, `backend`, `frontend`) |

---

## 4. Repository layout

```
ResearchMindAI/
├── frontend/                    Next.js application
│   └── src/
│       ├── app/(auth)/          Sign-in and sign-up
│       ├── app/(app)/           Signed-in pages (dashboard, projects, sources, assistant,
│       │                        papers, research-twin, knowledge-graph, historique, team,
│       │                        invitations, billing, profile)
│       ├── components/          Shared components and landing page
│       ├── lib/                 Typed API clients, Supabase client
│       └── middleware.ts        Page protection (redirect to /signin)
├── backend/                     FastAPI API
│   ├── app/
│   │   ├── api/routes/          HTTP routes (one file per module)
│   │   ├── services/            Business logic, agents, video pipeline (services/video/)
│   │   ├── models/              SQLAlchemy models
│   │   ├── schemas/             Pydantic schemas
│   │   └── core/                Settings, authentication, playback tokens
│   ├── tests/                   pytest tests (293)
│   └── storage/                 Imported files and Whisper model (not versioned)
├── rag/                         Hybrid search engine and evaluations (see rag/README.md)
├── data_latex/                  Corpus: 139 arXiv papers (.tex sources and PDFs)
├── docs/                        Guides, RAG API contract, model validation
└── docker-compose.yml           PostgreSQL, Neo4j, backend, frontend
```

> The code comments and the `docs/` folder are written in French.

---

## 5. Prerequisites

| Tool | Version | Used for | Check |
|---|---|---|---|
| Git | recent | cloning the repository | `git --version` |
| Docker Desktop | recent, Compose v2 | PostgreSQL, Neo4j (and the whole app in Docker mode) | `docker compose version` |
| Ollama | recent | local LLM | `ollama --version` |
| Python | 3.12 | local backend | `python --version` |
| uv | recent | backend Python environment | `uv --version` |
| Node.js + npm | 20 or later (22 in the Docker image) | local frontend | `node --version` |
| Supabase account | free | authentication | [supabase.com](https://supabase.com) |
| Stripe account | test mode, optional | subscriptions | [dashboard.stripe.com](https://dashboard.stripe.com) |
| Stripe CLI | optional | webhooks in local development | `stripe --version` |

**Recommended hardware**: 16 GB of RAM and 15 GB of free disk space (Docker images and models). An NVIDIA GPU is **optional**: it speeds up transcription and embeddings (development was done on a 4 GB GTX 1650).

**Ports**

| Port | Service |
|---|---|
| 3000 | Frontend |
| 8000 | Backend (interactive docs at `/docs`) |
| 5432 | PostgreSQL |
| 7474 / 7687 | Neo4j (web interface / Bolt protocol) |
| 11434 | Ollama |

---

## 6. Quick start with Docker (recommended)

This mode runs PostgreSQL, Neo4j, the backend and the frontend in containers. Only **Ollama** runs on the host machine. Video transcription runs on the CPU inside the container.

### 6.1 Clone the repository

```bash
git clone https://github.com/kawtharjguirim/ResearchMindAI.git
cd ResearchMindAI
```

### 6.2 Set up Supabase

Follow [section 9.1](#91-supabase-required) (once), then copy the project URL, the `anon` key and, for an older project, the JWT secret.

### 6.3 Create the environment files

```bash
cp .env.example .env                  # frontend variables, read when the image is built
cp backend/.env.example backend/.env  # backend variables
```

- In `.env` (repository root): fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- In `backend/.env`: fill in `SUPABASE_URL` (and `SUPABASE_JWT_SECRET` for an HS256 project). **Clear** `WHISPER_MODEL_DIR` and `CUDA_DLL_DIR`, which hold example paths specific to the development machine.

The database, Neo4j, Ollama and Whisper are already configured for Docker in `docker-compose.yml`: nothing else needs to be filled in.

### 6.4 Prepare the local LLM

```bash
ollama pull qwen2.5:3b
```

Ollama must keep running on the host (desktop app or `ollama serve`). The container reaches it through `host.docker.internal:11434`.

### 6.5 Start the platform

```bash
docker compose up -d --build
```

The first build takes several minutes (CPU PyTorch, PaddleOCR). Then check:

```bash
docker compose ps
curl http://localhost:8000/api/v1/health
```

### 6.6 Prepare the data (once)

```bash
# faster-whisper "small" transcription model (about 480 MB), into backend/storage/models/whisper
docker compose exec backend python -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small', local_dir='/repo/backend/storage/models/whisper')"

# arXiv corpus passages for the assistant (a few seconds; expected: 3867 chunks)
docker compose exec backend python -I /repo/rag/chunking.py
```

The paper library also needs the index `data_latex/data/index/documents.jsonl`, which is not versioned: see [section 9.5](#95-arxiv-corpus).

### 6.7 Open the application

| URL | Content |
|---|---|
| http://localhost:3000 | Application (landing page, then **Sign in**) |
| http://localhost:8000/docs | Interactive API documentation (Swagger) |
| http://localhost:7474 | Neo4j interface (user `neo4j`, password `researchmind-neo4j`, the development values from `docker-compose.yml`) |

**Useful commands**

| Action | Command |
|---|---|
| Follow the backend logs | `docker compose logs -f backend` |
| Apply a backend code change (the code is mounted as a volume) | `docker compose restart backend` |
| Rebuild the frontend after changing `.env` (`NEXT_PUBLIC_*` values are baked in at build time) | `docker compose up -d --build frontend` |
| Stop | `docker compose down` |
| Reset everything, **data included** (database, graph, model caches) | `docker compose down -v` |

---

## 7. Local development setup

This mode runs the backend and the frontend directly on the machine (hot reload, optional GPU). PostgreSQL and Neo4j stay in Docker.

### 7.1 Data services

```bash
docker compose up -d db neo4j
```

Without PostgreSQL, the backend uses SQLite (`backend/researchmind.db`). Neo4j is required for the Knowledge Graph.

### 7.2 Backend

```bash
cd backend
uv sync --group video           # Python 3.12 + locked dependencies ("video" AI group + test tools)
cp .env.example .env
```

Complete `backend/.env` (see [section 8.1](#81-backend-backendenv)), at least:

```dotenv
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_JWT_SECRET=                    # only for an HS256 project
DATABASE_URL=postgresql+psycopg://researchmind:researchmind@localhost:5432/researchmind
WHISPER_MODEL_DIR=                      # empty: backend/storage/models/whisper
CUDA_DLL_DIR=                           # empty except on Windows + NVIDIA GPU
WHISPER_DEVICE=cpu                      # "cuda" with an NVIDIA GPU
WHISPER_COMPUTE_TYPE=int8               # "int8_float16" on GPU
```

Download the Whisper model and prepare the corpus:

```bash
uv run --no-sync python -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small', local_dir='storage/models/whisper')"
uv run --no-sync python -I ../rag/chunking.py
```

Start the API:

```bash
uv run --no-sync uvicorn app.main:app --reload --port 8000
```

> `--no-sync` stops uv from reinstalling dependencies on every run, which would replace a GPU PyTorch build with the CPU version from the lockfile.

**NVIDIA GPU (optional)**

- *Embeddings and reranker*: after `uv sync`, install the CUDA build of the same PyTorch version as the lockfile, following the selector on [pytorch.org](https://pytorch.org/get-started/locally/) (`uv pip install torch==<version> --index-url https://download.pytorch.org/whl/<cuXXX> --reinstall-package torch`). Check with `uv run --no-sync python -c "import torch; print(torch.cuda.is_available())"`.
- *Transcription*: faster-whisper needs cuBLAS 12 and cuDNN 9. On Windows, set their folder in `CUDA_DLL_DIR`, then `WHISPER_DEVICE=cuda` and `WHISPER_COMPUTE_TYPE=int8_float16`.

### 7.3 Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
```

Fill in `frontend/.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon or publishable key>
NEXT_PUBLIC_API_URL=http://localhost:8000
```

```bash
npm run dev
```

Open http://localhost:3000.

### 7.4 Summary: processes to run

| Terminal | Command | Folder |
|---|---|---|
| 1 | `docker compose up -d db neo4j` | repository root |
| 2 | `ollama serve` (not needed if the Ollama app is already running) | — |
| 3 | `uv run --no-sync uvicorn app.main:app --reload --port 8000` | `backend/` |
| 4 | `npm run dev` | `frontend/` |
| 5 (optional) | `stripe listen --forward-to localhost:8000/api/v1/billing/webhook` | — |

---

## 8. Configuration: environment variables

`.env` files are ignored by Git. **Never commit a secret.**

### 8.1 Backend: `backend/.env`

| Variable | Default | Required | Purpose |
|---|---|---|---|
| `SUPABASE_URL` | — | **yes** | Supabase project URL; also used to fetch the public keys (JWKS) |
| `SUPABASE_JWT_SECRET` | empty | if HS256 | Legacy JWT secret; leave empty for projects with asymmetric keys (ES256/RS256) |
| `SUPABASE_JWT_AUDIENCE` | `authenticated` | no | Audience expected in the token |
| `MEDIA_TOKEN_SECRET` | empty | recommended | Signs the 10-minute video playback links; falls back to the JWT secret, then to a development value |
| `DATABASE_URL` | `sqlite:///./researchmind.db` | no | e.g. `postgresql+psycopg://researchmind:researchmind@localhost:5432/researchmind` |
| `CORS_ORIGINS` | `http://localhost:3000` | no | Allowed origins, comma-separated |
| `NEO4J_URI` | `bolt://localhost:7687` | no | `bolt://neo4j:7687` in Docker (already set) |
| `NEO4J_USER` / `NEO4J_PASSWORD` | `neo4j` / `researchmind-neo4j` | no | Neo4j credentials |
| `OLLAMA_URL` | `http://localhost:11434` | no | Ollama server; the `qwen2.5:3b` model must be installed there |
| `WHISPER_MODEL_DIR` | `backend/storage/models/whisper` | no | faster-whisper model folder (`config.json`, `model.bin`…) |
| `WHISPER_DEVICE` | `cuda` | no | `cpu` without an NVIDIA GPU (forced to `cpu` in Docker) |
| `WHISPER_COMPUTE_TYPE` | `int8_float16` | no | `int8` on CPU |
| `CUDA_DLL_DIR` | empty | no | Windows + GPU: folder of the cuBLAS 12 / cuDNN 9 DLLs |
| `VIDEO_STORAGE_DIR` | `backend/storage` | no | Storage for imported files |
| `VIDEO_MAX_BYTES` | `2147483648` (2 GB) | no | Maximum video size |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | empty, `587` | no | Sends invitations by email; without `SMTP_HOST`, the invitation is created without an email |
| `SMTP_STARTTLS` / `SMTP_SSL` | `true` / `false` | no | Port 587: STARTTLS; port 465: `SMTP_STARTTLS=false`, `SMTP_SSL=true` |
| `APP_PUBLIC_URL` | `http://localhost:3000` | no | Address used in email links |
| `STRIPE_SECRET_KEY` | empty | for billing | **Test** secret key (`sk_test_…`); without it, payment routes answer 503 |
| `STRIPE_WEBHOOK_SECRET` | empty | for billing | `whsec_…` from `stripe listen` or the Dashboard |
| `STRIPE_PRICE_RESEARCHER_MONTHLY`, `STRIPE_PRICE_RESEARCHER_YEARLY`, `STRIPE_PRICE_LAB_MONTHLY`, `STRIPE_PRICE_LAB_YEARLY` | empty | for billing | `price_…` IDs of the four prices |

### 8.2 Frontend: `frontend/.env.local` (local) or `.env` at the root (Docker)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public `anon` (or *publishable*) key |
| `NEXT_PUBLIC_API_URL` | Backend address **as seen from the browser** (`http://localhost:8000`) |

---

## 9. External services and data

### 9.1 Supabase (required)

1. Create a project on [supabase.com](https://supabase.com).
2. **Authentication → URL Configuration**: *Site URL* `http://localhost:3000`, and add `http://localhost:3000/auth/callback` to the *Redirect URLs*.
3. **Project Settings → API**: copy the project URL and the `anon` key.
4. **JWT Keys**: a recent project (asymmetric keys) needs no secret, as the backend reads the public keys. An older HS256 project needs `SUPABASE_JWT_SECRET`.
5. *(Optional)* **Authentication → Providers**: enable Google, GitHub or LinkedIn (OIDC) for the social sign-in buttons.

> For quick testing, you can turn off email confirmation (**Authentication → Providers → Email → Confirm email**). Otherwise, open the confirmation link **in the same browser** you signed up with (PKCE flow).

### 9.2 Ollama (required for answers and agents)

```bash
ollama pull qwen2.5:3b     # about 1.9 GB, once
ollama list                # qwen2.5:3b must be listed
```

Used for: pointing to the evidence sentence, Research Twin suggestions, entity extraction and the Reasoning Agent fallback. Fixed settings: temperature 0, seed 42, JSON output enforced by a schema.

### 9.3 Models downloaded automatically

On first use, the backend downloads from Hugging Face: `intfloat/multilingual-e5-base` (embeddings, about 1.1 GB), the `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` reranker and the PaddleOCR models. In Docker, they are kept in the `hfcache` and `paddlecache` volumes.

> The **first** question about the corpus computes the embeddings of the 3,867 passages (about 12 min on a GTX 1650, much longer on CPU), then caches them in `rag/data/cache/`. Later runs are fast.

### 9.4 Transcription model (videos)

The faster-whisper model is not downloaded automatically: see the commands in sections 6.6 and 7.2 (`Systran/faster-whisper-small`, placed in `backend/storage/models/whisper`). YouTube videos do not need it, because their subtitles are read directly.

### 9.5 arXiv corpus

| Item | Versioned | Used by | How to get it |
|---|---|---|---|
| `data_latex/data/tex/` and `data_latex/data/pdf/` (139 papers, 6 fields) | yes | citation graph, corpus extraction, PDFs | included in the repository |
| `rag/data/chunks.jsonl` (3,867 passages) | no | Research assistant on the corpus | `python -I rag/chunking.py` (sections 6.6 and 7.2) |
| `data_latex/data/index/documents.jsonl` (metadata) | no | **Library** page | ask the team for it, or rebuild it with `data_latex/scripts/build_index.py` (needs the `data/raw/*/manifest.csv` manifests and the arXiv metadata snapshot) |

Without `chunks.jsonl`, the source list shows a few **simulated demo papers** instead of the corpus, so the interface stays usable. Without `documents.jsonl`, the library is empty, but the assistant still works.

### 9.6 Neo4j

Started by Docker Compose. The corpus citation graph is built with `POST /api/v1/knowledge-graph/build` (from Swagger). Each user's or project's research graph fills up as entities are validated in the interface.

### 9.7 Stripe (optional, test mode)

1. In the Stripe Dashboard, in **test mode**, create two products, *Researcher* and *Lab*, each with a recurring monthly price and a recurring yearly price. The landing page shows €15/month or €144/year (Researcher) and €40/month or €384/year (Lab).
2. Copy the `sk_test_…` key and the four `price_…` IDs into `backend/.env`.
3. Forward webhooks to the local backend, then copy the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET` (it changes on every run):

   ```bash
   stripe listen --forward-to localhost:8000/api/v1/billing/webhook
   ```

4. Restart the backend.

Handled events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

### 9.8 SMTP (optional)

With Gmail: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER` and `SMTP_FROM` = the account address, `SMTP_PASSWORD` = an **app password** (not the account password). Without SMTP, invitations are still visible in the app to the invited person.

---

## 10. Functional test guide (acceptance testing)

This walkthrough covers the whole platform. Each case gives the **expected result**. For collaboration, use **two accounts** (for example a normal browser window and a private window).

### 10.0 Test data shipped with the repository

| Type | File or link |
|---|---|
| PDF | `data_latex/data/pdf/informatique/2112.00578.pdf` (*Systematic Generalization with Edge Transformers*) |
| Image (OCR) | `data_latex/data/tex/biologie/2204.13048/img/arch_overview.png` |
| Personal document | `docs/GUIDE_UTILISATION.md` |
| Web page | `https://en.wikipedia.org/wiki/Retrieval-augmented_generation` |
| YouTube | any public video **with subtitles** (a talk of a few minutes) |
| Video file | a short spoken `.mp4` (1 to 3 min); transcription is slower on CPU |

### 10.1 Access and authentication

| # | Steps | Expected result |
|---|---|---|
| A1 | Open http://localhost:3000 | Landing page with a **Sign in** button in the header |
| A2 | **Sign up**: create an account, confirm the email if asked | Redirected to **My projects** |
| A3 | Sign out, then open http://localhost:3000/dashboard | Redirected to `/signin` |
| A4 | Sign in with a wrong password | "Incorrect email or password.", no sign-in |
| A5 | *(If a social provider is enabled in Supabase)* **Continue with Google**, **GitHub** or **LinkedIn** | Back in the app, signed in, on **My projects** |
| A6 | **Profile & settings**: change the display name and the theme (light, dark, system) | Name updated in the interface, theme applied and remembered |

### 10.2 Projects

| # | Steps | Expected result |
|---|---|---|
| B1 | **My projects → New project**: title, problem statement, research question, objectives and hypotheses (one per line) | The project appears with its counters |
| B2 | Filter projects by status (*All*, *In progress*, *Literature review*, *Writing*) | Only projects with the chosen status remain |
| B3 | From **History**, rename then delete a test project | Title updated, then the project is deleted along with everything attached to it (owner only) |

### 10.3 Sources

Import each file from **Sources** (drag and drop or **Upload a file**) and the links through **Paste a URL**, attaching them to the project you created.

| # | Steps | Expected result |
|---|---|---|
| C1 | Import the test PDF | Successive statuses up to **Ready**; the source page shows the text page by page |
| C2 | Import the test image | **Ready**; the OCR text is displayed |
| C3 | Import `docs/GUIDE_UTILISATION.md` | **Ready**; readable content |
| C4 | Paste the Wikipedia link | **Ready**; main text of the page, without menus |
| C5 | Paste a YouTube link with subtitles | **Ready** without downloading the video; player and transcript in sync |
| C6 | Import the `.mp4`, choosing its **Spoken language** (French, English, Spanish or German; French by default) | Transcription, then **Ready**; clicking a sentence jumps playback to the right second |
| C7 | Import a `.zip` file | Rejected: "Unsupported format. Accepted: PDF, PNG, JPG, DOCX, MD, TXT." |
| C8 | Paste `http://127.0.0.1:8000` | Rejected: "Non-public address: this link cannot be imported." (SSRF protection) |
| C9 | Delete a source from **Sources**; rename another one from **History** | Deleted after confirmation; new title shown everywhere |

Import limits: video 2 GB, PDFs and documents 50 MB, image 15 MB, web page 2 MB.

### 10.4 Research assistant

| # | Steps | Expected result |
|---|---|---|
| D1 | Pick the test PDF and ask what the paper proposes | An answer made of an **exact quote** in quotation marks, with the source passages |
| D2 | On a video, ask a question whose answer is said in the video | **Timestamped** quote; a click opens the video at the right moment |
| D3 | Ask an unrelated question ("What is the capital of Australia?") | "The source does not contain the answer to this question…": no made-up answer |
| D4 | Pick the arXiv corpus and ask « Comment TERMinator représente-t-il les acides aminés ? » (the corpus evaluation questions are in French) | An answer citing `arXiv:…` passages, with a link to the paper (requires `chunks.jsonl`) |
| D5 | Under an answer, **Add to Research Twin**: **New item** (section and title) or evidence attached to an existing item, then **Attach** | The answer appears in the Twin with the quote as its source (the backend checks that it is in the source) |

### 10.5 Library (requires `documents.jsonl`)

| # | Steps | Expected result |
|---|---|---|
| E1 | Open **Library** | 139 papers, field filters, search and sorting |
| E2 | Open a paper | Metadata and embedded PDF |

### 10.6 Research Twin

| # | Steps | Expected result |
|---|---|---|
| F1 | Open **Research Twin**, pick the project, edit the research question | Change saved and shown in the timeline |
| F2 | Add an item by hand (for example a hypothesis) | The item appears in its section |
| F3 | **Generate suggestions from sources** | AI suggestions, each with the exact source sentence that supports it |
| F4 | Accept one suggestion and reject another | The accepted suggestion becomes a Twin item; both decisions are recorded |

### 10.7 Knowledge Graph and agents

| # | Steps | Expected result |
|---|---|---|
| G1 | **Extract knowledge**, pick a ready source (the test PDF) | Job tracked with its progress (several minutes on CPU) |
| G2 | Review the proposals | **Verified** (sentence found in the passage) and **Needs review** statuses; rejected sentences are never proposed |
| G3 | **Approve all verified**, then approve or reject a proposal that needs review | Approved entities appear in the **Graph explorer** |
| G4 | Reasoning Agent: click a question under **Try one of these** or type one | Traceable answer: entities, paths and source sentences, with "How the agent reasoned" |
| G5 | Critic Agent: review the flagged issues | Duplicates, type conflicts, diverging results, uncertain sentences; "No issue found in your validated graph." if there are none |
| G6 | Make a Critic decision (**Merge**, **Keep both**, **Mark as reviewed**) | The graph changes only after the decision; the decision appears in the history |
| G7 | Stop Neo4j (`docker compose stop neo4j`) and reload the page | "The graph database is unavailable" message, no crash; restart with `docker compose start neo4j` |

### 10.8 Collaboration (two accounts)

| # | Steps | Expected result |
|---|---|---|
| H1 | Account A: **Team**, invite account B's email as **reader** | Invitation created (email sent if SMTP is configured) |
| H2 | Account B: "Invitation to « … »" notification in the bell; open **Invitations** and accept | The project appears under **Shared with you**; account A is notified that B joined |
| H3 | Account B (reader): view the sources, ask a question | Allowed |
| H4 | Account B (reader): try to add or delete a project source | Refused (editor role required) |
| H5 | Account A: make B an **editor** | B can now add sources |
| H6 | Check **Recent activity** | Actions by A and B are listed with their author |
| H7 | Account B: open the URL of a source from a project B is not a member of | "Not found": the resource's existence is not revealed |

### 10.9 History and dashboard

| # | Steps | Expected result |
|---|---|---|
| I1 | Open **History** | Questions (with text and status), sources, projects and team actions, newest first |
| I2 | Pin an entry, filter by type and period, search | The pinned entry moves to the top; filters apply |
| I3 | Rename or hide a question | Personal title or hidden entry; the original question stays in the database |
| J1 | Open **Dashboard** and switch between the day, week and year views | Counters, activity map and breakdown match the actions performed |

### 10.10 Subscriptions (Stripe test mode)

| # | Steps | Expected result |
|---|---|---|
| K1 | **Plan & billing**: choose *Researcher*, monthly | Redirected to Stripe Checkout (test mode) |
| K2 | Pay with the Stripe test card `4242 4242 4242 4242`, any future date and any CVC | Back in the app; plan **Active** once the webhook is received |
| K3 | Cancel the payment on the Checkout page | "Payment cancelled. Nothing was charged." |
| K4 | **Manage in Stripe** | Stripe customer portal: change plan or cancel |
| K5 | Check **Payment history** | Stripe invoices with their receipts |

### 10.11 API (optional)

1. Get a Supabase access token for a test account:

   ```bash
   curl -X POST "https://<your-project>.supabase.co/auth/v1/token?grant_type=password" \
     -H "apikey: <anon key>" -H "Content-Type: application/json" \
     -d '{"email": "<test account email>", "password": "<password>"}'
   ```

2. In http://localhost:8000/docs, click **Authorize** and paste the `access_token` value.
3. Try `GET /api/v1/me`, then `POST /api/v1/knowledge-graph/build` to build the corpus citation graph.
4. Check in Neo4j (http://localhost:7474): `MATCH (p:Paper)-[:CITES]->(r) RETURN p, r LIMIT 25`.

---

## 11. Automated tests and quality

| Check | Command | Folder | Current result |
|---|---|---|---|
| Backend tests (pytest) | `uv run --no-sync python -m pytest -q` | `backend/` | **293 tests passed** (about 50 s) |
| TypeScript types (strict mode) | `npx tsc --noEmit` | `frontend/` | no errors |
| Production build | `npm run build` | `frontend/` | — |
| RAG engine parity with the evaluation notebook | `python -I parite.py` | `rag/` | see `rag/README.md` |
| Corpus search evaluation | `python -I evaluation_corpus.py` | `rag/` | results in `rag/results/` |

Tests run on SQLite with FastAPI's `TestClient`. Whisper, Ollama, the embedding models, Neo4j and Stripe are **mocked** in the tests: they need no GPU, no network and no external service. The frontend has no end-to-end tests.

---

## 12. API reference

Every route is prefixed with `/api/v1` and requires `Authorization: Bearer <Supabase token>`, except `GET /health`, `POST /billing/webhook` (Stripe signature) and `GET /sources/{id}/file` (signed playback token). The full interactive documentation is at http://localhost:8000/docs.

<details>
<summary><strong>Show the 73 routes</strong></summary>

| Method | Path | Description |
|---|---|---|
| **System** | | |
| GET | `/health` | API status (public) |
| GET | `/me` | Current user, read from the token |
| **Projects** | | |
| GET | `/projects` | Accessible projects |
| GET | `/projects/stats` | Projects page counters |
| POST | `/projects` | Create a project |
| GET | `/projects/{id}` | Read a project |
| PATCH | `/projects/{id}` | Update a project (editor) |
| DELETE | `/projects/{id}` | Delete a project (owner) |
| **Sources** | | |
| POST | `/sources/video` | Import a video (body = raw file) |
| POST | `/sources/url` | Import a YouTube link or a web page |
| POST | `/sources/file` | Import a PDF, an image, a `.docx`, `.md` or `.txt` |
| GET | `/sources` | List sources (`project_id` filter) |
| GET | `/sources/{id}` | Read a source |
| PATCH | `/sources/{id}` | Rename a source (editor) |
| DELETE | `/sources/{id}` | Delete a source and its file (editor) |
| GET | `/sources/{id}/transcript` | Timestamped segments |
| GET | `/sources/{id}/play-link` | Signed playback link (10 min) |
| GET | `/sources/{id}/file` | Source file (`?token=`) |
| **Questions and search** | | |
| POST | `/answer` | Extractive, cited answer on a source or the corpus |
| POST | `/search` | Hybrid passage search |
| **Library** | | |
| GET | `/papers` | Corpus papers |
| GET | `/papers/{doc_id}` | Paper (and cited passage with `?chunk=`) |
| GET | `/papers/{doc_id}/pdf` | Paper PDF |
| **Research Twin** (`/projects/{project_id}/twin`) | | |
| GET / PATCH | `/` | Read or update the Twin |
| POST | `/items` | Add an item |
| PATCH / DELETE | `/items/{item_id}` | Update or delete an item |
| POST | `/items/from-answer` | Add an assistant answer |
| POST | `/suggestions/generate` | Generate suggestions (background job) |
| GET | `/suggestions` | Pending suggestions |
| POST | `/suggestions/{id}/accept` | Accept a suggestion |
| POST | `/suggestions/{id}/reject` | Reject a suggestion |
| GET | `/history` | Twin timeline |
| **Knowledge Graph: proposals** (`/knowledge`) | | |
| POST | `/extract/source/{source_id}` | Start extracting a source |
| POST | `/extract/corpus?limit=N` | Start extracting N corpus papers |
| GET | `/jobs/{job_id}` | Job progress |
| GET | `/proposals?status=pending` | Proposals (`pending`, `approved`, `rejected`) |
| POST | `/proposals/{id}/approve` | Approve and write to Neo4j |
| POST | `/proposals/{id}/reject` | Reject |
| POST | `/proposals/approve-verified` | Approve every `VERIFIED` proposal |
| GET | `/history` | Proposals already decided |
| **Knowledge Graph: graph and agents** (`/knowledge-graph`) | | |
| POST | `/build` | Build the corpus citation graph |
| GET | `/` | Node and relationship counts |
| GET | `/view` | Validated graph of the scope, sources and links |
| POST | `/links` | Recompute content links between sources |
| POST | `/reason` | Reasoning Agent |
| GET | `/critic` | Critic Agent: issues to review |
| POST | `/critic/decide` | Merge, delete a relationship or dismiss |
| GET | `/critic/history` | Decisions taken |
| **Collaboration** | | |
| GET / POST | `/projects/{id}/members` | Members, invitation |
| PATCH / DELETE | `/projects/{id}/members/{membre_id}` | Change role, remove |
| GET | `/me/invitations` | Received invitations |
| POST | `/me/invitations/{id}/accept` | Accept |
| POST | `/me/invitations/{id}/decline` | Decline |
| GET | `/projects/{id}/activity` | Activity log |
| **Notifications** (`/me/notifications`) | | |
| GET | `/` | Notifications |
| POST | `/read-all` | Mark all as read |
| POST | `/{id}/read` | Mark as read |
| **History** (`/me/history`) | | |
| GET | `/` | Unified timeline |
| PUT / DELETE | `/pins/{entry_id}` | Pin, unpin |
| PATCH / DELETE | `/entries/{entry_id}` | Rename, remove |
| **Dashboard** | | |
| GET | `/me/dashboard?range=day\|week\|year` | Activity statistics |
| **Billing** (`/billing`) | | |
| GET | `/me` | Current plan |
| GET | `/overview` | Subscription, invoices, next payment |
| POST | `/checkout` | Stripe Checkout session |
| POST | `/portal` | Stripe customer portal |
| POST | `/webhook` | Stripe webhook (signature verified) |

</details>

---

## 13. Security

- **Authentication**: the backend verifies the signature of every Supabase JWT (HS256, or ES256/RS256 through JWKS) and reads the user from the `sub` claim (`backend/app/core/auth.py`).
- **Data isolation**: every query is filtered by user or by project role. An inaccessible resource answers **404** (its existence is not revealed); an insufficient role answers **403**.
- **Link import (SSRF)**: only public `http`/`https` addresses are accepted; every redirect (5 at most) and every resolved IP address is checked; 15 s timeout and 2 MB size limit (`backend/app/services/web.py`).
- **Media playback**: signed 10-minute token, bound to one source and one purpose (`backend/app/core/media_token.py`).
- **Payments**: the Stripe webhook signature is verified before any change; the plan is never changed by the browser.
- **Privacy**: the LLM and the models run locally; secrets live only in `.env` files, which Git ignores.

---

## 14. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| "Cannot reach the API" | Backend stopped or wrong `NEXT_PUBLIC_API_URL` | Check `curl http://localhost:8000/api/v1/health`; in Docker, rebuild the frontend after changing `.env` |
| Cannot sign in, or 401 on every route | Paused Supabase project, wrong `SUPABASE_URL` or JWT secret | Resume the project; check `SUPABASE_URL` and `SUPABASE_JWT_SECRET` (empty for asymmetric keys) |
| The email confirmation link fails | Opened in another browser (PKCE) | Open the link in the browser used to sign up, or turn off confirmation for testing |
| CORS error in the browser | Frontend origin not allowed | Add the origin to `CORS_ORIGINS` |
| Answers fail with a 503 error | Ollama stopped or model missing | `ollama list` must show `qwen2.5:3b`; in Docker, Ollama must listen on the host |
| A video stays in error | Whisper model missing or wrong device | Download the model (section 9.4); `WHISPER_DEVICE=cpu` and `WHISPER_COMPUTE_TYPE=int8` without a GPU |
| "The graph database is unavailable" | Neo4j stopped or wrong credentials | `docker compose up -d neo4j`; check `NEO4J_URI` and `NEO4J_PASSWORD` |
| The corpus shows demo papers | `rag/data/chunks.jsonl` missing | `python -I rag/chunking.py` (section 6.6 or 7.2) |
| Empty library | `documents.jsonl` missing | See section 9.5 |
| The first corpus question is very slow | Initial embedding computation | Expected once; the `rag/data/cache/` cache is used afterwards |
| Payment succeeded but the plan did not change | Webhook not received | Run `stripe listen`, update `STRIPE_WEBHOOK_SECRET`, then restart the backend |
| Payment routes answer 503 | `STRIPE_SECRET_KEY` empty | Fill in the Stripe settings (section 9.7) |
| `ModuleNotFoundError` at startup | Dependencies not installed | `uv sync --group video` in `backend/` |
| Windows: "An application control policy has blocked this file" | Smart App Control blocks a generated executable (`pytest.exe`, `uvicorn.exe`) | Go through Python: `uv run --no-sync python -m pytest`, `uv run --no-sync python -m uvicorn app.main:app --port 8000` |
| Port 8000 already in use | Another process | Run on `--port 8010` and set `NEXT_PUBLIC_API_URL=http://localhost:8010` |
| The GPU is no longer used after `uv sync` | CPU PyTorch reinstalled from the lockfile | Reinstall the CUDA build (section 7.2) and run with `--no-sync` |

---

## 15. Known limitations

- **No migrations**: `create_all` creates missing tables but does not add columns to an existing table. Production would need Alembic.
- **Non-persistent background jobs**: a restart during processing leaves the source in its intermediate state. A persistent queue (Celery, RQ) would be needed.
- **Decision thresholds** calibrated on little data (one video, one web page, a few PDFs): flagged as "to be validated" in `backend/app/services/video/config.py`.
- **Scanned PDFs**: without a text layer they are not read (no page-by-page OCR).
- **Refusal and low-confidence messages** are fixed English strings, whatever the language of the question.
- **Library index not versioned** (`documents.jsonl`, section 9.5).
- **Stripe** used in test mode only.
- **Frontend**: strict type checking, but no end-to-end tests.

---

## 16. Further documentation

The documents below are written in French.

| Document | Content |
|---|---|
| [`docs/GUIDE_UTILISATION.md`](docs/GUIDE_UTILISATION.md) | Detailed installation and user guide (as of 25/11/2026) |
| [`docs/contrat_api.md`](docs/contrat_api.md) | Contract of the `search` and `answer` functions of the `rag/` module |
| [`docs/validation_deep_learning.md`](docs/validation_deep_learning.md) | Choice and validation of the embedding models |
| [`docs/plan_integration_pipeline.md`](docs/plan_integration_pipeline.md) | Search pipeline integration plan |
| [`rag/README.md`](rag/README.md) | Hybrid search engine, evaluation, parity test |

---

<p align="center"><strong>ResearchMind AI</strong> · Integrated project 5DS2, ESPRIM · Team DeepMinds</p>

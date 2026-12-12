# Electrical Panel BOM Generator

AI and ML-powered Electrical Control Panel Configuration and Automatic Bill of Materials (BOM) Generation System.

**Wilo — VIT Pune Academic Project**

---

## Overview

This application allows electrical engineers to:

- Generate Quick BOMs from administrator-published engineering rules
- Generate Customized BOMs with personal rule profiles and AI-assisted requirements
- Get ML-powered product recommendations from the component catalogue
- Search products using natural language (semantic search)
- Export professional PDF and Excel BOM reports
- Manage BOM history with full revision tracking

Administrators can configure global engineering rules, manage the product catalogue, review BOMs, and view organization-wide analytics.

---

## Architecture

```
React Frontend (TypeScript + Vite)
        │
        │  Firebase Authentication (ID tokens)
        │  Axios API calls with Bearer token
        ▼
FastAPI Backend (Python)
        │
        ├── Engineering Rule Engine (deterministic)
        ├── ML Recommendation (Sentence Transformers)
        ├── AI Customization (OpenAI / Anthropic)
        └── Firebase Admin SDK
                │
                ▼
        Firebase Firestore (database)
        Firebase Authentication (user management)
```

---

## Prerequisites

Before starting, you need:

1. **Firebase project** — create one at https://console.firebase.google.com
2. **Service account key** — Project Settings → Service Accounts → Generate new private key
3. **Python 3.11+** — `python3 --version`
4. **Node.js 18+** — `node --version`
5. **Firebase CLI** (optional, for deploying rules) — `npm install -g firebase-tools`

---

## Firebase Setup (manual steps required)

Firebase requires project-owner authorization for initial setup. These steps cannot be automated:

1. Go to https://console.firebase.google.com
2. Create a new project (or use existing)
3. Enable **Authentication** → Sign-in method → **Email/Password**
4. Enable **Firestore Database** → Create database → Production mode
5. Download **Service Account JSON**: Project Settings → Service Accounts → Generate new private key
6. Note your **Web API Key**: Project Settings → General → Web API Key

---

## Backend Setup

```bash
cd bom-app/backend

# 1. Create virtual environment
python3 -m venv .venv
source .venv/bin/activate        # macOS/Linux
# .venv\Scripts\activate         # Windows

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env
# Edit .env — fill in Firebase credentials, admin email/password, LLM keys

# 4. Place Firebase service account
# Copy your downloaded service account JSON to:
cp ~/Downloads/your-project-firebase-adminsdk-xxx.json ./firebase-service-account.json

# 5. Run database seed & admin creation
python ../scripts/init_firebase.py

# 6. Start the backend
uvicorn main:app --reload --port 8000
```

The backend API will be available at http://localhost:8000  
Swagger docs: http://localhost:8000/docs

---

## Frontend Setup

```bash
cd bom-app/frontend

# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — fill in Firebase web config values from Firebase Console

# 3. Start development server
npm run dev
```

The frontend will be available at http://localhost:5173

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Description | Required |
|----------|-------------|----------|
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Path to service account JSON | Yes |
| `FIREBASE_PROJECT_ID` | Firebase project ID | Yes |
| `ADMIN_EMAIL` | First admin user email | Yes (setup) |
| `ADMIN_PASSWORD` | First admin user password | Yes (setup) |
| `LLM_PROVIDER` | `openai`, `anthropic`, or `none` | No |
| `OPENAI_API_KEY` | OpenAI API key | If using OpenAI |
| `EMBEDDING_MODEL` | HuggingFace model name | No (has default) |
| `USE_FIREBASE_EMULATOR` | `true` for local emulators | No |

### Frontend (`frontend/.env`)

| Variable | Description |
|----------|-------------|
| `VITE_FIREBASE_API_KEY` | Firebase web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | `your-project.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_API_URL` | Backend API URL (default: `http://localhost:8000/api/v1`) |

---

## Available Commands

### Backend
```bash
# Start development server
uvicorn main:app --reload

# Run all tests
pytest tests/ -v

# Run calculation tests only
pytest tests/test_calculations.py -v

# Seed database
python ../scripts/init_firebase.py
```

### Frontend
```bash
npm run dev          # Start dev server
npm run build        # Production build
npm run type-check   # TypeScript validation
npm run test         # Run Vitest tests
```

### Firebase CLI (optional)
```bash
# Deploy security rules
firebase deploy --only firestore:rules

# Deploy indexes
firebase deploy --only firestore:indexes

# Start emulators for local dev
firebase emulators:start
```

---

## First Login

After running `init_firebase.py`:

1. Open http://localhost:5173
2. Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from your `.env`
3. The admin dashboard opens automatically

To create engineer accounts: **Admin Dashboard → Users → Add User**

---

## Database Structure (Firestore Collections)

| Collection | Contents |
|------------|----------|
| `users` | User profiles with role, status |
| `manufacturers` | 14 seeded manufacturers |
| `categories` | 40 seeded component categories |
| `products` | 41 seeded products + additions |
| `globalRuleProfiles` | Admin-published engineering rule versions |
| `personalRuleProfiles` | Engineer-owned rule customizations |
| `boms` | BOM documents (with `revisions` subcollection) |
| `productRequests` | Engineer requests for new catalogue items |
| `auditLogs` | Security and action audit trail |
| `settings` | Application configuration |

---

## BOM Lifecycle

```
Draft → Under Review → Approved / Rejected → Archived
```

- Engineers create drafts and submit for review
- Only admins can approve or reject
- Approved BOMs are immutable — changes create new revisions
- All revisions store a snapshot of calculations and rule versions used

---

## ML Features

The ML system uses `sentence-transformers/all-MiniLM-L6-v2` (loaded at startup):

- **Product recommendation**: Semantic similarity + spec matching ranks catalogue products for each BOM requirement
- **Semantic search**: Natural language product queries ("find a 22kW VFD")
- **Score disclaimer**: All scores are ranking/similarity scores — not safety or compliance ratings

The model loads once at startup and embeddings are cached. No re-training happens automatically.

---

## AI Customization

When `LLM_PROVIDER=openai` (or `anthropic`) is set:

- Engineers can describe requirements in plain language in the Custom BOM form
- The backend parses these into structured configuration changes
- Changes are shown as proposals — engineers must confirm before they apply
- The LLM never directly modifies database documents or bypasses engineering rules

Without a configured LLM provider, manual BOM configuration still works fully.

---

## Engineering Limitations

This application generates **preliminary** BOMs for use as a starting point. The following require qualified engineer review before use in final designs or construction:

- Protection device sizing and coordination
- Short-circuit current ratings
- Cable and busbar sizing
- Motor starting suitability
- Thermal design
- Enclosure suitability for the environment
- Compliance with applicable standards (IEC, IS, NEC, etc.)

FLC calculations use an estimation formula with assumed efficiency and power factor. Use motor nameplate data for final designs.

---

## Project Structure

```
bom-app/
├── backend/
│   ├── ai/              LLM adapter (OpenAI / Anthropic)
│   ├── engine/          Electrical calculations + rule engine
│   ├── ml/              Embeddings + product recommender
│   ├── repositories/    Firestore data access layer
│   ├── routers/         FastAPI route handlers
│   ├── schemas/         Pydantic request/response models
│   ├── services/        Business logic (BOM, auth)
│   ├── tests/           Pytest test suites
│   ├── utils/           Text normalization helpers
│   ├── config.py        Settings from environment
│   ├── firebase_init.py Firebase Admin SDK setup
│   ├── main.py          FastAPI application entry point
│   └── requirements.txt Python dependencies
├── frontend/
│   └── src/
│       ├── components/  Reusable UI (Button, Card, Modal…)
│       ├── hooks/       Custom React hooks
│       ├── lib/         Firebase, Axios, utilities
│       ├── pages/       Engineer + Admin page components
│       ├── services/    API client functions
│       ├── store/       Zustand auth state
│       └── types/       TypeScript interfaces
├── fixtures/            Seed data (JSON)
├── scripts/             init_firebase.py seed script
├── firebase.json        Firebase CLI config
├── firestore.rules      Firestore security rules
└── firestore.indexes.json  Composite index definitions
```

---

## Test Results

```
backend/tests/test_calculations.py   30 passed
backend/tests/test_rule_engine.py    16 passed
Total: 46 passed, 0 failed
```

---

## Known Limitations

- **No historical training data**: ML uses content-based similarity, not learned user preferences. Accuracy improves as the product catalogue grows.
- **Firebase emulator**: Full end-to-end testing requires a configured Firebase project or emulator suite.
- **LLM optional**: AI customization degrades gracefully when no provider is configured.
- **Product specifications**: Seed data has partial specifications. Full spec verification requires manual data entry or verified supplier catalogues.
- **Pricing**: No pricing data is included. Cost estimation is not implemented.
- **Drawing generation**: Not in scope for this phase — architecture is prepared for future SVG/GA drawing modules.

# Consolidated Finance Report — PW Holding

Consolidates live Accounts Payable Closing Balances across every active Zoho Books organization, retrieved through an authenticated, server-based Zoho OAuth session.

## Project Structure

```text
consolidated-finance-report/
├── backend/    Node.js + Express + TypeScript API (Zoho OAuth, token renewal, report retrieval)
├── frontend/   React + TypeScript + Vite dashboard
├── .gitignore
├── README.md
└── folder_structure.txt
```

The frontend and backend are independent projects, each with its own `package.json`, lockfile, and dependencies. There is no root `package.json` and no monorepo tooling (no workspaces, Turborepo, or Nx).

## Development

Backend (`http://localhost:3001`):

```powershell
cd "D:\PW Holding\consolidated-finance-report\backend"
npm install
npm run dev
```

Frontend (`http://localhost:5199`):

```powershell
cd "D:\PW Holding\consolidated-finance-report\frontend"
npm install
npm run dev
```

Start the backend first. The frontend's Vite dev server proxies `/api` and `/oauthCallback` to `http://localhost:3001`, so the dashboard and the Zoho OAuth round trip both work through `http://localhost:5199` alone.

The backend has its own `.env.example` — copy it to `backend/.env` and fill in real values; `.env` is not committed. The frontend requires no environment file of its own: it holds no Zoho credentials and reads no `import.meta.env` variables.

## Validation

Frontend (from `frontend/`):

```powershell
npm run test
npm run typecheck   # tsc -b
npm run lint        # oxlint
npm run build
```

Backend (from `backend/`):

```powershell
npm run test
npm run typecheck
npm run build
```

Backend has no lint script configured.

## Authentication

Zoho Books authentication is Server-based OAuth 2.0: the backend holds the OAuth session, access token, and refresh token, with automatic renewal. The frontend never holds a Zoho Client ID, Client Secret, Access Token, or Refresh Token, and never calls Zoho Books directly — only through the backend's authenticated session.

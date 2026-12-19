<div align="center">

# Motor-Ledger

**Digital vehicle identity and consent-based history for Sri Lanka.**

Register vehicles, track ownership, insurance, service, inspection, and accident
history in one trusted ledger — and let the public view a vehicle's full history
only with the owner's consent, for a fixed 24 hours.

![Backend](https://img.shields.io/badge/backend-FastAPI-009688)
![Database](https://img.shields.io/badge/database-PostgreSQL%20(Supabase)-336791)
![Auth](https://img.shields.io/badge/auth-Supabase%20JWT-3ecf8e)
![Frontend](https://img.shields.io/badge/frontend-HTML%20%2F%20CSS%20%2F%20JS-e34c26)

</div>

---

## Overview

Motor-Ledger is a vehicle registry and history platform built around one idea:
**a vehicle's history belongs to its owner, and nobody sees it without permission.**

- Anyone can search a registration plate and see a **public summary** — make, model,
  year, color, fuel type, and registration status. No owner identity, no private history.
- To see the **full history** (ownership, insurance, service, inspection, accidents),
  a user requests access. The current owner approves or rejects. Approval grants
  exactly **24 hours** of access; unanswered requests expire after **7 days**.
- **Verified professionals** — police, insurance, service, and inspection providers —
  maintain the history module for their role, so records come from accountable sources,
  not self-reporting.
- The **Department of Motor Traffic (DMT)** is the registrar: only DMT admins register
  vehicles, transfer ownership, and invite owners and institutional staff.

## Key features

- **Public plate search** — instant, summary-only lookup with privacy by design
- **Consent-based history access** — request → owner approval → 24-hour time-boxed view
- **Owner portal** — vehicles linked by NIC, incoming requests, approve/reject
- **Professional portals** — plate-first record entry for insurance, service, and
  inspection providers; accident records for police
- **DMT portal** — vehicle registration, ownership transfer, organizations, invites
- **Role-based access control** — seven roles, least-privilege permissions per module
- **Production-ready UI** — responsive, accessible, no-framework frontend with a
  consistent civic design system

## Roles

| Role | Created by | Purpose |
|---|---|---|
| `public_user` | Self-signup | Search plates, request history access |
| `vehicle_owner` | DMT invitation | View linked vehicles, approve/reject access requests |
| `insurance_provider` | DMT invitation into an organization | Manage insurance policies |
| `service_provider` | DMT invitation into an organization | Manage service records |
| `inspection_provider` | DMT invitation into an organization | Manage inspection records |
| `police_officer` | DMT invitation into an organization | Manage accident records |
| `dmt_admin` | Created manually only | Register vehicles, transfer ownership, manage organizations and invites |

## Core business rules

1. **Ownership is tracked by NIC, not by account.** `ownership_history.owner_nic` is the
   source of truth. An owner does not need an app account; when a DMT-invited
   `vehicle_owner` account's NIC matches the current ownership record, the system
   recognizes that person as the owner. A public user's NIC never grants ownership.
2. **Only DMT writes vehicles and ownership.** Owners never register vehicles or
   transfer ownership themselves — a DMT admin verifies identity in person.
3. **Professionals write only their own module**, for any vehicle, without needing
   owner permission: police → accidents, insurance → policies, service → service
   records, inspection → inspection tests. There is **no owner self-reporting**.
4. **History access is consent-based and time-boxed.** Approved requesters see the
   history modules plus ownership dates with masked NICs — never VIN/engine numbers
   or insurance claim notes. Access lasts **24 hours**; pending requests expire
   after **7 days**. There is no duration choice and no revoke.
5. **Public search is summary-only.** Plate lookup returns vehicle type, make, model,
   year, color, fuel type, and registration status — nothing else.
6. **NIC changes require DMT-verified correction.** Identity fields are not
   self-editable.

## Architecture

```
┌────────────────────────────┐        ┌─────────────────────────────┐
│  Frontend                  │  JWT   │  Backend                    │
│  Pure HTML / CSS / JS      │ ─────► │  FastAPI + SQLAlchemy       │
│  (no framework, ES modules) │  REST  │  Modular: router → service  │
│                            │        │           → repository      │
└─────────────┬──────────────┘        └──────────────┬──────────────┘
              │ Supabase Auth                        │ PostgreSQL
              ▼                                      ▼
        ┌───────────────────────────────────────────────────┐
        │  Supabase — Auth (JWT) + PostgreSQL database      │
        └───────────────────────────────────────────────────┘
```

- **Backend:** FastAPI + SQLAlchemy + PostgreSQL (Supabase). Authentication via
  Supabase Auth JWT; role is read from `app_metadata` and re-checked against the
  database on every request.
- **Frontend:** pure HTML/CSS/vanilla JS (ES modules), no framework or build step.
  Supabase JS is used for authentication only; all application data flows through
  the FastAPI backend.
- **API docs:** Swagger UI at `/docs` is generated live from the Pydantic schemas
  and is the authoritative source for field names and enum values.

### Repository layout

```
backend/
  main.py                 FastAPI application entry point
  core/                   Configuration, security, dependencies
  infra/                  Database engine/session, Supabase client
  modules/
    auth_users/           Profiles, invites, account status
    organizations/        Institutions and membership
    vehicles/             Registration, ownership, public lookup
    access_requests/      Consent-based history access
    accidents/            Police accident records
    insurance/            Insurance policies
    services/             Service records
    inspections/          Inspection records
frontend/
  *.html                  Pages (public, auth, portals, dashboards)
  css/                    Design tokens, base, components, pages
  js/
    core/                 API client, auth guard, UI shell, formatters
    pages/                One module per page
  tests/                  Frontend unit tests (Node test runner)
```

Each backend module follows the same structure: `router.py` (HTTP), `service.py`
(business rules), `repo.py` (data access), `model.py` (SQLAlchemy), `schema.py`
(Pydantic contracts).

## Getting started

### Prerequisites

- Python 3.11+
- A Supabase project (PostgreSQL + Auth)
- VS Code Live Server (or any static file server) for the frontend

### 1. Backend

```bash
pip install -r backend/requirements.txt
```

Copy the environment template and fill in the project-specific values:

```bash
cp backend/.env.example backend/.env
```

On Windows PowerShell, use `Copy-Item backend/.env.example backend/.env`.
See `backend/.env.example` for every supported setting.

Run from the project root:

```bash
py -m uvicorn backend.main:app --reload
```

API docs: <http://127.0.0.1:8000/docs> · Health: <http://127.0.0.1:8000/health>

### 2. Database schema

There is no migration tool wired in (no Alembic). Tables are defined as SQLAlchemy
models under `backend/modules/*/model.py`. If your Supabase project does not have the
tables yet, create them from those models (or matching hand-written SQL) first.

> **Important:** do **not** add a database trigger that auto-inserts into
> `public.users` on signup. `POST /complete-profile` is the only creator of profile
> rows, because onboarding needs `nic`, `phone`, and `address`.

### 3. Supabase Auth configuration

In the Supabase dashboard → **Authentication → URL Configuration**:

- **Site URL:** `http://127.0.0.1:5500/set-password.html`
- **Redirect URLs:** add `http://127.0.0.1:5500/**` (and `http://localhost:5500/**`
  if you use that origin)

Without this, invitation and confirmation emails link to Supabase's default
`http://localhost:3000/` instead of the frontend.

### 4. Bootstrap the first DMT admin (one-time, manual)

1. Supabase dashboard → Authentication → Users → **Add user** (email + password).
2. Set the role in `app_metadata`:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role":"dmt_admin"}'::jsonb
   where email = 'admin@example.com';
   ```

3. Sign in as that user and complete the profile
   (`POST /complete-profile` with `full_name`, `phone`, `nic`, `address`).
4. That admin can now create organizations and invite owners and staff through
   the DMT portal. DMT admins are never created through the API.

### 5. Frontend

```bash
cp frontend/js/config.example.js frontend/js/config.js
```

Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `API_BASE_URL`
(e.g. `http://127.0.0.1:8000`), then serve the `frontend/` folder with VS Code
Live Server and open <http://127.0.0.1:5500/index.html>. Never open pages via
`file://`. After frontend JS changes, hard-reload with **Ctrl+Shift+R** to
bypass cached ES modules.

### 6. Tests

```bash
$files = Get-ChildItem .\frontend\tests\*.test.mjs | ForEach-Object { $_.FullName }
node --import ./frontend/tests/loader.mjs --test $files
```

## Project documentation

- [Software Requirements Specification (SRS)](docs/SRS.md)
- [Database ER Diagram](docs/ER_DIAGRAM.md)
- [API Documentation](docs/API_DOCUMENTATION.md)

## How the main flows work

**Public search → history access**
Search plate → public summary → sign in → request access → owner approves →
full history for 24 hours → access expires automatically.

**Owner onboarding**
DMT registers the vehicle under the owner's NIC → DMT invites the owner by email →
owner sets a password from the email link → completes profile with the matching
NIC → vehicles appear in the owner portal automatically.

**Professional record entry**
Provider signs in → enters the plate → system resolves and confirms the vehicle →
provider adds the record to their module. No owner permission needed; the record
is attributed to the provider's organization.

**Authentication contract**
`GET /users/me` returns **404** when the JWT is valid but no profile row exists yet
(send the user to complete-profile), **401** for an invalid/expired session
(sign in again), and **403** for a deactivated account or organization.

## Security notes

- JWT signature, issuer, audience, and expiry are verified server-side; role comes
  from `app_metadata`, never user-editable metadata.
- Authorization is checked against live database role and active user/organization
  status on every request.
- Public lookup whitelists summary fields; NICs are masked for approved requesters.
- Secrets live only in `backend/.env` and `frontend/js/config.js` (anon key only) —
  never commit real values.
- Invitation links contain live tokens; treat them like passwords.

## Contact

- **Hotline:** 1919
- **Email:** motorledger@gmail.com

---

<div align="center">

**Motor-Ledger** — consent-based vehicle history.

</div>

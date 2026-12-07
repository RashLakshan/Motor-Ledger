# SVRSS — Sri Lanka Vehicle Registration & History System

A centralized digital vehicle registry and history platform for Sri Lanka. SVRSS unifies official vehicle registration, ownership history, insurance policies, mechanical maintenance records, emission/fitness/roadworthiness inspections, police traffic accident reports, and owner-approved history sharing behind role-based access control.

**Project Scope Boundaries:** SVRSS focuses strictly on centralizing and verifying vehicle records. No vehicle buying or selling happens inside the app. IoT/GPS telemetry, OTP verification codes, and `audit_logs` are excluded from the current version.

## Tech Stack

| Layer | Technology | Purpose | 
| ----- | ----- | ----- | 
| **Frontend** | Pure HTML5, CSS3, Vanilla JS (ES Modules) | Multi-page screens served via VS Code Live Server | 
| **Frontend Auth SDK** | `@supabase/supabase-js` (CDN) | Citizen signup, login, invite password setup, JWT refresh | 
| **Backend API** | Python + FastAPI + Uvicorn | Business rules, role guards, DMT invites, data filtering | 
| **Database ORM** | SQLAlchemy (2.x Mapped syntax) | Type-safe table mapping & atomic transactions | 
| **Auth & Database** | Supabase Auth + PostgreSQL (9 tables, RLS enabled) | Identity vault (`auth.users`) & relational data store | 
| **Testing** | Pytest + FastAPI Swagger (`/docs`) | Automated role/flow verification & live endpoint testing | 

## Architecture at a Glance

```
Browser (HTML + CSS + Vanilla JS)
  ├── Auth actions (signup, login, invite password setup) ──► Supabase Auth (issues JWT)
  └── Data & admin actions (fetch + Bearer JWT)          ──► FastAPI Backend ──► Supabase PostgreSQL (9 tables)

```

1. **Supabase Auth handles passwords & sessions:** The frontend talks directly to Supabase Auth for public self-signup, login, invite password setup (`/set-password.html`), and automatic token refreshing. FastAPI does not expose `/login` or `/register` endpoints.

2. **FastAPI is the security & business logic gatekeeper:** Every authenticated request sends the user's Supabase JWT to FastAPI. FastAPI verifies the token against JWKS, reads the tamper-proof role from `app_metadata`, checks `users.is_active` and `organizations.is_active` (returning `403 Forbidden` when deactivated), enforces role visibility rules, and talks to PostgreSQL.

3. **Profile completion onboarding (`POST /complete-profile`):** After Supabase signup or email invite activation, users submit their profile details (`full_name`, `nic`, `phone`, `address`) via `POST /complete-profile`, which reads their verified `role`, `org_id`, and `email` from Supabase Auth `app_metadata` and creates their `public.users` record.

4. **Database firewall (RLS):** Row Level Security is enabled on all 9 tables with zero browser policies, blocking direct browser access while FastAPI connects safely with server-side credentials.

## User Roles (7 Roles)

| Role | Exact `user_role_enum` Value | Account Creation | Core Capabilities | 
| ----- | ----- | ----- | ----- | 
| **Public User** | `public_user` | Self-signup + `/complete-profile` | Public plate search (basic specs & compliance badges), update own profile, request & view 24-hour owner-approved history | 
| **Vehicle Owner** | `vehicle_owner` | Public signup + NIC match on vehicle registration/transfer | All Public User actions + view own vehicles (`ownership_history.owner_id`), approve/reject incoming history requests | 
| **Police Officer** | `police_officer` | DMT org email invite (`/organizations/{org_id}/users/invite`) | Read full vehicle specs, 5-tab history & owner contact/NIC details; create & update own-division `accident_records` | 
| **Insurance Provider** | `insurance_provider` | DMT org email invite (`/organizations/{org_id}/users/invite`) | Read specs, insurance, inspection & accident records (no owner PII); create & update own-org `insurance_records` | 
| **Service Provider** | `service_provider` | DMT org email invite (`/organizations/{org_id}/users/invite`) | Read specs, service & inspection records (no owner PII); log `service_records` | 
| **Inspection Provider** | `inspection_provider` | DMT org email invite (`/organizations/{org_id}/users/invite`) | Read specs, inspection & service records (no owner PII); log `inspection_records` | 
| **DMT Administrator** | `dmt_admin` | Pre-seeded / DMT org invite | Manage organizations, invite institutional staff by email, activate/deactivate users, register vehicles, update `reg_status`, record ownership transfers | 

## Repository Structure

```
svrss/
├── backend/
│   ├── main.py                      # FastAPI entry point, CORS, router registration, /health
│   ├── requirements.txt             # Python dependencies
│   ├── .env                         # Local secrets (gitignored — NEVER commit)
│   ├── .env.example                 # Template environment variables
│   ├── core/                        # config.py, base_schema.py, security.py (JWT), dependencies.py (repos, services, role/active guards)
│   ├── infra/                       # postgres.py (SQLAlchemy engine/session), supabase.py (Admin client)
│   ├── modules/                     # Domain modules (model, schema, repo, service, router)
│   │   ├── auth_users/              # users table, /complete-profile, /users/me, /organizations/{org_id}/users/invite, /dmt/users
│   │   ├── organizations/           # organizations table CRUD (/organizations)
│   │   ├── vehicles/                # vehicles + ownership_history (+ dependencies.py)
│   │   ├── insurance/               # insurance_records
│   │   ├── services/                # service_records
│   │   ├── inspections/             # inspection_records
│   │   ├── accidents/               # accident_records
│   │   └── access_requests/         # 24-hour owner consent workflow (+ dependencies.py)
├── frontend/
│   ├── index.html                   # Public plate search (no login required)
│   ├── login.html                   # Unified login for all 7 roles
│   ├── signup.html                  # Public citizen self-signup
│   ├── set-password.html            # DMT email invite password activation
│   ├── profile.html                 # Complete/view/update own profile & NIC
│   ├── vehicle-details.html         # Role-filtered vehicle profile & 5-tab history
│   ├── my-requests.html             # Outgoing access request status tracker
│   ├── owner-dashboard.html         # My vehicles & incoming access approvals
│   ├── police-dashboard.html        # Police accident logging & division updates
│   ├── insurance-dashboard.html     # Policy issuance & own-org claim notes
│   ├── service-dashboard.html       # Mechanical maintenance logging
│   ├── inspection-dashboard.html    # Emission, fitness & roadworthiness logging
│   ├── dmt-dashboard.html           # DMT admin portal (Orgs, Users, Vehicles/Transfers)
│   ├── css/                         # variables.css, base.css, components.css
│   ├── js/
│   │   ├── config.example.js        # Public config template
│   │   ├── config.js                # Local SUPABASE_URL, SUPABASE_ANON_KEY, API_BASE_URL
│   │   ├── core/                    # supabaseClient.js, apiClient.js, authGuard.js, ui.js, formatters.js
│   │   └── pages/                   # One JS controller per HTML page
│   └── assets/                      # Static icons/logo
├── .gitignore
└── README.md

```

## Database Schema Overview (9 Tables & 10 Enums)

1. `organizations` (`org_type_enum`: `dmt`, `police`, `insurance`, `service`, `inspection`)

2. `users` (1-to-1 FK with `auth.users.id`; `user_role_enum`, `nic`, `phone`, `address`, `organization_id`, `is_active`)

3. `vehicles` (`vehicle_type_enum`, `fuel_type_enum`, `registration_status_enum`; permanent UUID Digital ID)

4. `ownership_history` (`vehicle_id`, `owner_id` -> `users.id`, `start_date`, `end_date` where `NULL` = current owner)

5. `insurance_records` (`coverage_type_enum`, `policy_no`, `valid_from`, `valid_to`, `claim_notes`, `created_by`)

6. `service_records` (`service_date`, `mileage`, `description`, `created_by`)

7. `inspection_records` (`inspection_type_enum`, `inspection_date`, `result`, `valid_until`, `notes`, `created_by`)

8. `accident_records` (`incident_date`, `location`, `severity`, `description`, `police_report_no`, `created_by`)

9. `access_requests` (`vehicle_id`, `requester_id`, `owner_id`, `status`, `expires_at`)

### Two Key Relational Rules

* **Ownership lookup:** `vehicles` intentionally has no `current_owner_id` column. Active ownership is always the row in `ownership_history` where `end_date IS NULL`, linked directly via `ownership_history.owner_id = users.id` (resolved from the owner's NIC during vehicle registration or transfer).

* **Organization attribution:** The four history tables store `created_by -> users.id`. Issuing organization names and same-organization update permissions are resolved by joining `created_by` to `users.organization_id`.

## Prerequisites & One-Time Supabase Setup

1. **Create Supabase Project & Run Schema:** Run the 10 enums, 9 tables (with RLS enabled), and baseline seed SQL (5 baseline organizations + initial `dmt_admin` user with `app_metadata.role = "dmt_admin"`).

2. **Configure Redirect URLs:** In Supabase Dashboard → **Authentication → URL Configuration**, add your local Live Server URLs under **Redirect URLs**:

   * `http://127.0.0.1:5500/**`

   * `http://localhost:5500/**`

3. **Note on Supabase Free Tier:** Projects pause automatically after 7 days of inactivity—unpause in the dashboard before testing or demos.

## Local Development Setup

### 1. Backend Setup (`backend/`)

1. Navigate into `backend/` and create + activate a Python virtual environment:

   ```
   cd backend
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   
   ```

2. Install dependencies:

   ```
   pip install -r requirements.txt
   
   ```

3. Copy `.env.example` to `.env` and fill in your Supabase & CORS values:

   * `SUPABASE_URL`

   * `SUPABASE_SECRET_KEY` (backend secret — never put in `frontend/`)

   * `SUPABASE_JWKS_URL`

   * `DATABASE_URL` (Supabase Postgres connection string)

   * `DIRECT_URL` (Supabase direct Postgres connection string)

   * `FRONTEND_ORIGINS` (e.g. `["http://127.0.0.1:5500","http://localhost:5500"]`)

4. Start the FastAPI server from the project root (`svrss/`):

   ```
   uvicorn backend.main:app --reload --port 8000
   
   ```

5. Interactive docs at `http://localhost:8000/docs`.

### 2. Frontend Setup (`frontend/`)

1. Copy `frontend/js/config.example.js` to `frontend/js/config.js` and fill in:

   * `SUPABASE_URL`

   * `SUPABASE_ANON_KEY` (public Publishable key only)

   * `API_BASE_URL` (e.g. `http://localhost:8000`)

2. Open `frontend/index.html` using VS Code Live Server (`http://127.0.0.1:5500` or `http://localhost:5500`).

   * Do not open HTML files via `file:///`—ES module imports and Supabase invite redirects require `http://`.
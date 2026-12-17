# Motor-Ledger
A system for registering vehicles, tracking their ownership/insurance/service/inspection/accident
history, and letting the public request time-boxed access to a vehicle's history with the
owner's consent.

- **Backend:** FastAPI + SQLAlchemy + PostgreSQL (Supabase), auth via Supabase Auth (JWT)
- **Frontend:** Pure HTML/CSS/JS, 13 pages, no framework

## Roles

| Role | How the account is created |
|---|---|
| `public_user` | Self-signup via Supabase Auth, then `POST /complete-profile` |
| `vehicle_owner` | Invited by a DMT admin (`POST /dmt/users/invite-owner`), then sets password + completes profile |
| `police_officer`, `insurance_provider`, `service_provider`, `inspection_provider` | Invited by a DMT admin into an organization (`POST /organizations/{org_id}/users/invite`), then sets password + completes profile |
| `dmt_admin` | Created manually — see "Bootstrapping the first DMT admin" below. Never created via the API. |

## Core business rules

- **Vehicle ownership is tracked by NIC, not by user account.** A vehicle's owner doesn't need
  an app account at all — `ownership_history.owner_nic` is the source of truth. If that NIC later
  matches a logged-in `vehicle_owner`, that's how the app recognizes them as the owner.
- **Only a DMT admin writes to `vehicles` and `ownership_history`.** The owner physically meets a
  DMT admin, who verifies their NIC and registers the vehicle / transfers ownership. Owners never
  call `POST/PATCH /vehicles` or the transfer-ownership endpoint themselves.
- **Each professional role manages its own module without needing the owner's permission:**
  `police_officer` can log an accident, `insurance_provider` can issue a policy, `service_provider`
  can log a service record, `inspection_provider` can log an inspection test — for *any* vehicle,
  no access request needed. The vehicle's current owner can also self-report into these modules.
- **Access requests exist only so a member of the public (or another, non-owning user) can view a
  vehicle's full history.** Request → owner approves/rejects → if approved, the requester can view
  extended details (everything beyond the public plate-lookup response) for **24 hours**. An
  unanswered request auto-expires after **7 days**.
- **`GET /users/me` returns `404`** (not `401`) when the JWT is valid but no `public.users` row
  exists yet — that's the signal to send the user to a "complete your profile" screen, as opposed
  to a `401` which means "log in again."

## Local setup

1. **Backend**
   ```
   cd backend
   pip install -r requirements.txt
   ```
   Create `backend/.env` with:
   ```
   DATABASE_URL=...
   DIRECT_URL=...
   SUPABASE_SECRET_KEY=...
   ```
   Run it:
   ```
   uvicorn backend.main:app --reload
   ```
   Open `http://localhost:8000/docs` for live, authoritative API docs — **always check here before
   guessing a field name.**

2. **Database schema.** There's no migration tool wired in (no Alembic). Tables are defined as
   SQLAlchemy models under `backend/modules/*/model.py`. If your Supabase project doesn't have the
   tables yet, create them from those models (or hand-written SQL matching them) before anything
   will work.

3. **Supabase Auth.** Do **not** add a database trigger that auto-inserts into `public.users` on
   signup — it doesn't have the data (`nic`/`phone`/`address`) it would need, and it fights with
   the app's own onboarding step (`POST /complete-profile`). Let that endpoint be the only thing
   that creates `public.users` rows.

4. **Bootstrapping the first DMT admin** (one-time, manual, in the Supabase dashboard):
   - Authentication → Users → Add user (email + password).
   - Set that user's `app_metadata` to include `"role": "dmt_admin"` (SQL: `update auth.users set
     raw_app_meta_data = raw_app_meta_data || '{"role":"dmt_admin"}'::jsonb where email = '...';`).
   - Log in as that user and call `POST /complete-profile` with their `full_name`/`phone`/`nic`/`address`.
   - From here on, that DMT admin can create the DMT organization and invite everyone else through
     the normal API.

5. **Frontend.** See the Frontend Engineering Manual. Short version: copy
   `js/config.example.js` → `js/config.js`, fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `API_BASE_URL`, and open everything through VS Code's Live Server (never `file://`).

## Repo layout

```
backend/     FastAPI app
frontend/    HTML/CSS/vanilla JS app
```

## Where to look things up

- **Exact request/response field names and enum values:** `/docs` (Swagger UI) is the source of
  truth — it's generated live from the actual Pydantic schemas, so it can't go stale the way a
  written doc can.
- **Why a permission or flow works the way it does:** see "Core business rules" above.

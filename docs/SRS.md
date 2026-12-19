# Software Requirements Specification (SRS)

## 1. Introduction

### 1.1 Purpose

Motor-Ledger is a consent-based digital vehicle identity and history system for Sri Lanka. It provides a trusted source for vehicle registration, ownership history, insurance, service, inspection, and accident records.

The primary purpose is to prevent unauthorized access to private vehicle history while allowing verified professionals and owners to maintain or view information according to their assigned role.

### 1.2 Scope

The system consists of:

- A FastAPI backend REST API.
- A PostgreSQL database hosted by Supabase.
- Supabase authentication using JWT bearer tokens.
- A responsive HTML, CSS, and JavaScript frontend.
- Role-based portals for DMT, owners, public users, police, insurance providers, service providers, and inspection providers.

The system does not replace official Sri Lankan government or law-enforcement systems.

## 2. User Roles and Permissions

| Role | Permissions |
|---|---|
| `public_user` | Search vehicles by plate number, submit history access requests, and view public or approved vehicle history |
| `vehicle_owner` | View vehicles linked to the owner's NIC, view incoming access requests, and approve or reject requests |
| `dmt_admin` | Register vehicles, update vehicles, transfer ownership, manage organizations and users, and issue invitations |
| `police_officer` | Create, view, update, and delete accident records |
| `insurance_provider` | Create, view, update, and delete insurance policy records |
| `service_provider` | Create, view, update, and delete vehicle service records |
| `inspection_provider` | Create, view, update, and delete vehicle inspection records |

Institutional providers belong to an organization and may only perform operations permitted for their role and organization.

## 3. Functional Requirements

### 3.1 Authentication and Profiles

| ID | Requirement |
|---|---|
| FR-1 | The system shall authenticate users using Supabase JWTs |
| FR-2 | The system shall verify the JWT signature, issuer, audience, and expiry |
| FR-3 | The system shall obtain authorization roles from verified app metadata and re-check account and organization status in the database |
| FR-4 | A valid JWT without a profile shall receive a 404 response and shall be redirected to profile completion |
| FR-5 | A user shall complete a profile with full name, phone, NIC, and address |
| FR-6 | An authenticated user shall view and update permitted profile fields |
| FR-7 | NIC and role fields shall not be editable through the normal profile update flow |
| FR-8 | A DMT admin shall activate or deactivate user accounts |

### 3.2 Vehicle and Ownership Management

| ID | Requirement |
|---|---|
| FR-9 | A DMT admin shall register vehicles with plate number, VIN/chassis number, engine number, type, make, model, year, color, fuel type, and initial owner NIC |
| FR-10 | Plate number, VIN/chassis number, and engine number shall be unique |
| FR-11 | DMT admins shall list and update registered vehicles |
| FR-12 | DMT admins shall transfer ownership by closing the current ownership period and opening a new one |
| FR-13 | Ownership history shall use owner NIC as the source of truth |
| FR-14 | The public lookup endpoint shall return only summary vehicle information |
| FR-15 | Vehicle owners shall view vehicles whose current ownership NIC matches their profile NIC |

### 3.3 Consent-Based History Access

| ID | Requirement |
|---|---|
| FR-16 | An authenticated requester shall create a history access request for a vehicle |
| FR-17 | The requester shall not create another active or duplicate pending request |
| FR-18 | A vehicle owner shall view incoming requests for owned vehicles |
| FR-19 | The owner shall approve or reject a pending request |
| FR-20 | Approved access shall expire exactly 24 hours after approval |
| FR-21 | Pending requests shall expire after seven days |
| FR-22 | Rejected or expired requests shall allow a new request |
| FR-23 | Revoke functionality shall not be available |
| FR-24 | Approved requesters shall receive vehicle history without VIN, engine number, or insurance claim notes |

### 3.4 Professional and Organization Management

| ID | Requirement |
|---|---|
| FR-25 | DMT admins shall create and update organizations |
| FR-26 | DMT admins shall invite vehicle owners and institutional staff |
| FR-27 | Institutional staff shall be assigned to an organization |
| FR-28 | Police officers shall create, view, update, and delete accident records |
| FR-29 | Insurance providers shall create, view, update, and delete insurance records |
| FR-30 | Service providers shall create, view, update, and delete service records |
| FR-31 | Inspection providers shall create, view, update, and delete inspection records |
| FR-32 | Each created history record shall identify the creating user |

### 3.5 System Status and Errors

| ID | Requirement |
|---|---|
| FR-33 | The backend shall expose a health endpoint |
| FR-34 | The API shall provide Swagger/OpenAPI documentation |
| FR-35 | Validation errors shall be returned as structured HTTP 422 responses |
| FR-36 | Unauthorized requests shall return HTTP 401 |
| FR-37 | Forbidden role or status errors shall return HTTP 403 |
| FR-38 | Missing resources shall return HTTP 404 |
| FR-39 | Conflicts shall return HTTP 409 |

## 4. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Security | All protected data endpoints shall require a valid JWT |
| NFR-2 | Privacy | Public plate lookup shall use a field whitelist and shall not expose owner, NIC, VIN, engine, or private history fields |
| NFR-3 | Authorization | Authorization shall be based on database role and live account/organization status |
| NFR-4 | Password security | Password and authentication operations shall be delegated to Supabase Auth |
| NFR-5 | Availability | The health endpoint shall report application availability |
| NFR-6 | Reliability | Database connections shall use pre-ping checks |
| NFR-7 | Usability | Frontend pages shall provide clear success, loading, empty, permission, and error states |
| NFR-8 | Accessibility | Shared controls and dialogs shall use accessible labels and keyboard-operable elements |
| NFR-9 | Responsive UI | The frontend shall support desktop and mobile layouts |
| NFR-10 | Maintainability | Backend modules shall follow router, service, repository, model, and schema separation |
| NFR-11 | API usability | The backend shall expose structured JSON responses and Swagger documentation |
| NFR-12 | Testability | Frontend behavior shall be covered through automated Node test runners |
| NFR-13 | Data integrity | Database constraints shall enforce uniqueness and valid date ranges |

## 5. Main System Functionalities

1. Public vehicle plate search.
2. Supabase account authentication and profile completion.
3. DMT vehicle registration and ownership transfer.
4. DMT organization and user management.
5. Vehicle-owner request approval and rejection.
6. Time-limited history access requests.
7. Police accident record management.
8. Insurance policy management.
9. Vehicle service record management.
10. Vehicle inspection record management.
11. Ownership history and consent-controlled history viewing.

## 6. System Constraints

- The frontend is implemented using static HTML, CSS, and vanilla JavaScript.
- The backend is implemented using Python, FastAPI, Pydantic, and SQLAlchemy.
- PostgreSQL is the database and Supabase provides authentication and hosted database services.
- API access requires network connectivity to the backend and Supabase.
- Browser users require JavaScript and a supported modern browser.
- The frontend must be served over HTTP rather than opened using `file://`.
- Real production deployment depends on valid Supabase and PostgreSQL credentials.
- Database schema migrations must be managed explicitly; there is no migration tool currently configured.
- Supabase invitation links require correct Site URL and Redirect URL configuration.

## 7. Assumptions

- The DMT verifies identity and owner NICs outside the system.
- The user creating a vehicle and ownership record is an authorized DMT administrator.
- Owner NIC matching is sufficient to associate an invited owner account with a vehicle.
- Institutional users are invited and assigned to organizations by DMT administrators.
- Professional records are valid at the time they are entered and are not independently verified by Motor-Ledger.
- Supabase Auth remains available for authentication and invitation operations.
- The backend is deployed from a server with access to PostgreSQL.
- Date and time values use timezone-aware database fields and application settings use Sri Lanka time for display where applicable.

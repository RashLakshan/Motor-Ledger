# Project Proposal Summary and Scope Modification Statement

**Original proposal:** Smart Vehicle & Road Safety System (SVRSS) — *A Digital
Vehicle Identity, Verification and Road-Safety Ecosystem for Sri Lanka*
**Implemented system:** Motor-Ledger — *Digital vehicle identity and
consent-based history*
**Group:** Online Group 03 — DRIVON
**Program:** Advanced AI & Software Engineering 26/27/01
**Proposal submitted:** 4 October 2026
**Team:** Migara Lakmal Wickramashingha · H.M. Tharindu Sampath ·
S.M. Akash Anushka Rathnayake · Lochana Chamupathi ·
Reverend Thapowanaye Dhammadeepa Thero · P.K Rashintha Lakshan Tharanga ·
A.J. Ashen Delen

> The original approved proposal document (*SOFTWARE PROJECT PROPOSAL
> Group 03.pdf*) is submitted alongside this summary. This document
> summarises that proposal and formally records how its scope was modified
> during development, and why.

---

## 1. Original proposal summary (SVRSS)

### Problem statement
The proposal identified four connected problems in Sri Lanka:

1. **Dependence on physical documents** — drivers must carry and produce the
   driving licence and vehicle documents at roadside checks (Motor Traffic
   Act, Section 135), even though registration, insurance, revenue-licence,
   and fitness information is increasingly digital (e.g. the e-Revenue
   Licence platform). Physical documents get wet, torn, faded, or forgotten.
2. **Fragmented vehicle information** — registration, ownership, revenue
   licence, insurance, emission/fitness, service, accidents, inspections,
   and offences are held as isolated transactions across organizations,
   rather than one longitudinal vehicle history.
3. **Transparency in roadside enforcement** — manual, document-based
   interactions have limited digital traceability; documented CIABOC cases
   and the Police's GovPay traffic-fine adoption show the direction toward
   auditable, cashless processes.
4. **Road-safety data** — Sri Lanka recorded 22,153 road accidents and 2,732
   deaths in 2025 (Sri Lanka Police). Road safety is also a data-management
   problem: accident locations, vehicle involvement, and maintenance
   patterns are not connected for analysis.

### Proposed solution
A mobile and cloud-based platform giving each vehicle a secure **Vehicle
Digital ID**, searchable by number plate, connecting permitted vehicle,
driver, ownership, insurance, service, inspection, and incident information
in one controlled ecosystem, with different access levels per user type
(public, owner, buyer, service/insurance organizations, police/government),
and a future IoT hardware component (GPS, speed, movement, sensors) for
road-safety analysis.

### Objectives (20 functional goals)
Vehicle Digital ID; number-plate identification; secure registration and
authentication; role-based access control; public access to permitted basic
information; secure owner dashboard; digital vehicle-history structure;
ownership-change records; insurance, service/repair, inspection, and
accident/incident records; owner-controlled information sharing; buyer
access requests; OTP-based authorization; scan/activity recording; digital
audit trail; API structure for future institutional integration; design for
future IoT integration; design of an AI analytics layer. Non-functional
goals included security, privacy, least-privilege access, data integrity,
auditability, and protection of location information.

### Proposed scope
In scope: vehicle digital identity, user system, owner system, public plate
search, vehicle history (ownership/insurance/service/inspection/accident),
buyer verification (request, owner approval, OTP, temporary access), audit
system (scan/access/action logging), and future-integration architecture
(IoT API, institutional API, AI analytics interface). Explicitly out of
scope for the academic prototype: direct DMT/police/insurer production
integrations, legal replacement of the physical licence, automatic
enforcement/fines, public GPS tracking, national deployment, and real
financial transactions.

### Proposed plan
Agile/incremental development over eight weeks: requirements → design →
UI/UX and database → MVP → digital vehicle history → buyer verification →
integration/security/testing → finalization and demonstration. Proposed
stack options included Flutter/React/HTML-CSS-JS frontend, Node.js/Express
or Python/FastAPI backend, PostgreSQL/MySQL, cloud hosting, and future
ESP32-based IoT hardware.

---

## 2. Scope modification statement

During development, the team faced **time constraints and reduced team
availability**. To deliver a complete, working, demonstrable system by the
deadline rather than a broad but unfinished one, the team made a deliberate
scope decision:

> **Implement the core digital-vehicle-identity and consent-based history
> platform fully and to production-ready quality, and defer the
> roadside-enforcement, hardware, and analytics layers to future work.**

The implemented system was renamed **Motor-Ledger** to reflect this focused
scope: a ledger of verified vehicle history with owner-consented access.
This is a scope reduction, not a change of problem: Motor-Ledger addresses
proposal problem 2 (fragmented information) directly, problem 1 (document
dependence) partially through digital verification of vehicle
identity/history, and lays the data foundation for problems 3 and 4.

### What was kept (implemented)
- Vehicle Digital ID (persistent internal UUID per vehicle) and
  number-plate-based identification/search
- Secure registration, authentication (Supabase Auth JWT), and seven-role
  role-based access control
- Public access to permitted basic vehicle information (summary only)
- Secure owner dashboard (vehicles linked by NIC, incoming requests)
- Digital vehicle history: ownership, insurance, service, inspection, and
  accident records, each written by the accountable professional role
- Owner-controlled sharing and buyer/public access requests with owner
  approval and fixed 24-hour temporary access (7-day pending expiry)
- REST API structure (46 endpoints) suitable for future institutional
  integration
- DMT registrar workflow: vehicle registration, ownership transfer,
  organization management, owner/staff invitations

### What was reduced or changed
- **Mobile application → responsive web application.** The proposal allowed
  Flutter/React/web; the team delivered a pure HTML/CSS/JS responsive web
  frontend (no framework), usable on mobile browsers, instead of a native
  mobile app.
- **OTP-based authorization → account-based owner approval.** Buyer access
  is authorized by the owner's in-system approval with a fixed 24-hour
  window, rather than a separate OTP module.
- **Audit/scan logging → partial.** Access requests and decisions are
  recorded with timestamps and expiry; a general scan/action audit-log
  module was not completed.
- **Notifications → in-system only.** Requests and approvals are visible in
  the portals (with auto-refresh); email/push notification service was not
  implemented (invitation and confirmation emails are sent via Supabase
  Auth).
- **QR/digital verification → plate search only.** QR verification remains
  a designed future extension of the Vehicle Digital ID.

### What was deferred (future work)
- IoT vehicle hardware (ESP32, GNSS/GPS, speed, accelerometer/gyroscope,
  crash detection, GSM/4G) and the IoT data API
- Roadside verification workflows for police/government (licence/compliance
  checks at stops) and any traffic-fine/enforcement functions
- AI analytics layer for road-safety analysis
- Institutional production integrations (DMT, Police, insurers), revenue
  licence/emission/fitness compliance modules, and driver-licence records

These deferrals are consistent with the proposal's own boundaries: the
proposal already excluded real national integrations, automatic
enforcement/fines, and public GPS tracking from the academic prototype,
and described IoT/AI as future layers.

---

## 3. Proposal-to-implementation mapping

| Proposal item | Status in Motor-Ledger |
|---|---|
| FR01 User registration | ✅ Implemented (public self-signup; invited owner/staff) |
| FR02 User authentication | ✅ Implemented (Supabase Auth JWT) |
| FR03 Vehicle registration | ✅ Implemented (DMT admin only) |
| FR04 Vehicle Digital ID | ✅ Implemented (persistent UUID; plate is searchable identifier) |
| FR05 Number plate search | ✅ Implemented (public + in-portal) |
| FR06 QR / digital verification | ⏳ Deferred (future extension) |
| FR07 Public information (permitted only) | ✅ Implemented (summary whitelist) |
| FR08 Owner dashboard | ✅ Implemented |
| FR09 Vehicle history | ✅ Implemented (five history modules) |
| FR10 Ownership history | ✅ Implemented (NIC-based, DMT transfers) |
| FR11 Insurance records | ✅ Implemented |
| FR12 Service records | ✅ Implemented |
| FR13 Inspection records | ✅ Implemented |
| FR14 Accident records | ✅ Implemented (police module) |
| FR15 Buyer access request | ✅ Implemented (public/owner requesters) |
| FR16 Owner approval | ✅ Implemented (approve/reject) |
| FR17 OTP authorization | 🔄 Changed (owner in-system approval instead) |
| FR18 Temporary access | ✅ Implemented (fixed 24 hours; 7-day pending expiry) |
| FR19 Role-based access | ✅ Implemented (seven roles) |
| FR20 Audit trail | ◐ Partial (request/decision records; no general audit module) |
| FR21 Scan history | ⏳ Deferred |
| FR22 Notification system | ◐ Partial (in-system; auth emails via Supabase) |
| FR23 IoT integration | ⏳ Deferred (future hardware/API) |
| FR24 AI analytics | ⏳ Deferred (future layer) |
| Mobile application prototype | 🔄 Changed (responsive web application) |
| Backend/API + central database | ✅ Implemented (FastAPI + PostgreSQL/Supabase, 46 endpoints) |
| ER diagram / database design | ✅ Submitted (see ER documentation) |
| Testing documentation | ✅ Submitted (see testing documentation) |

**Summary:** 17 of 24 functional requirements fully implemented, 2 changed
in form, 2 partial, 3 deferred as future layers — with the core problem
(fragmented vehicle history and owner-controlled access) delivered as a
complete working system.

## 4. Technology choices (final)

| Layer | Proposal options | Implemented |
|---|---|---|
| Frontend | Flutter / React / HTML-CSS-JS | Pure HTML/CSS/JS (ES modules, no framework) |
| Backend | Node.js/Express or Python/FastAPI | Python FastAPI + SQLAlchemy |
| Database | PostgreSQL or MySQL | PostgreSQL (Supabase) |
| Auth | Authentication/authorization services | Supabase Auth (JWT) + backend role checks |
| Cloud | Scalable cloud hosting | Supabase (database/auth); local deployment for demonstration |
| IoT hardware | ESP32, GNSS, 4G/LTE, sensors | Deferred |

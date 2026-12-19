# Database ER Diagram

## Entity Relationship Diagram

```mermaid
erDiagram
    AUTH_USER ||--o| USER : "has profile"
    ORGANIZATION ||--o{ USER : "employs"

    USER ||--o{ OWNERSHIP_HISTORY : "matched by NIC"
    VEHICLE ||--o{ OWNERSHIP_HISTORY : "has"

    VEHICLE ||--o{ ACCESS_REQUEST : "is requested"
    USER ||--o{ ACCESS_REQUEST : "creates as requester"
    USER ||--o{ ACCESS_REQUEST : "receives as owner"

    VEHICLE ||--o{ ACCIDENT_RECORD : "has"
    USER ||--o{ ACCIDENT_RECORD : "creates"

    VEHICLE ||--o{ INSURANCE_RECORD : "has"
    USER ||--o{ INSURANCE_RECORD : "creates"

    VEHICLE ||--o{ SERVICE_RECORD : "has"
    USER ||--o{ SERVICE_RECORD : "creates"

    VEHICLE ||--o{ INSPECTION_RECORD : "has"
    USER ||--o{ INSPECTION_RECORD : "creates"

    AUTH_USER {
        uuid id PK
    }

    USER {
        uuid id PK
        string email UK
        string full_name
        string phone
        string nic UK
        text address
        enum role
        uuid organization_id FK
        boolean is_active
        datetime created_at
    }

    ORGANIZATION {
        uuid id PK
        string name
        enum org_type
        string registration_no UK
        boolean is_active
        datetime created_at
    }

    VEHICLE {
        uuid id PK
        string plate_number UK
        string vin_chassis UK
        string engine_no UK
        enum vehicle_type
        string make
        string model
        integer year
        string color
        enum fuel_type
        enum reg_status
        datetime created_at
        datetime updated_at
    }

    OWNERSHIP_HISTORY {
        uuid id PK
        uuid vehicle_id FK
        string owner_nic
        date start_date
        date end_date
        datetime created_at
    }

    ACCESS_REQUEST {
        uuid id PK
        uuid vehicle_id FK
        uuid requester_id FK
        uuid owner_id FK
        enum status
        datetime expires_at
        datetime created_at
    }

    ACCIDENT_RECORD {
        uuid id PK
        uuid vehicle_id FK
        datetime incident_date
        string location
        enum severity
        text description
        string police_report_no
        uuid created_by FK
        datetime created_at
    }

    INSURANCE_RECORD {
        uuid id PK
        uuid vehicle_id FK
        string policy_no UK
        enum coverage_type
        date valid_from
        date valid_to
        text claim_notes
        uuid created_by FK
        datetime created_at
    }

    SERVICE_RECORD {
        uuid id PK
        uuid vehicle_id FK
        date service_date
        integer mileage
        text description
        uuid created_by FK
        datetime created_at
    }

    INSPECTION_RECORD {
        uuid id PK
        uuid vehicle_id FK
        enum inspection_type
        date inspection_date
        enum result
        date valid_until
        text notes
        uuid created_by FK
        datetime created_at
    }
```

## 1. Database Entities

| Entity | Description |
|---|---|
| `auth.users` | Supabase-managed authentication identity |
| `users` | Motor-Ledger application profile and role |
| `organizations` | DMT, police, insurance, service, and inspection organizations |
| `vehicles` | Registered vehicle identity |
| `ownership_history` | Historical and current ownership periods by owner NIC |
| `access_requests` | Requests to view vehicle history |
| `accident_records` | Police-reported accidents |
| `insurance_records` | Vehicle insurance policies |
| `service_records` | Vehicle servicing history |
| `inspection_records` | Vehicle inspection history |

## 2. Relationships and Cardinality

| Parent | Relationship | Child | Cardinality | Foreign key |
|---|---|---|---|---|
| `auth.users` | has profile | `users` | One-to-zero-or-one | `users.id` |
| `organizations` | employs/contains | `users` | One-to-many | `users.organization_id` |
| `vehicles` | has | `ownership_history` | One-to-many | `ownership_history.vehicle_id` |
| `vehicles` | receives | `access_requests` | One-to-many | `access_requests.vehicle_id` |
| `users` | creates | `access_requests` | One-to-many | `access_requests.requester_id` |
| `users` | receives as owner | `access_requests` | One-to-many | `access_requests.owner_id` |
| `vehicles` | has | `accident_records` | One-to-many | `accident_records.vehicle_id` |
| `vehicles` | has | `insurance_records` | One-to-many | `insurance_records.vehicle_id` |
| `vehicles` | has | `service_records` | One-to-many | `service_records.vehicle_id` |
| `vehicles` | has | `inspection_records` | One-to-many | `inspection_records.vehicle_id` |
| `users` | creates | professional history record | One-to-many | Each record's `created_by` |

There is no direct many-to-many junction table in the current schema. The `users`-`vehicles` ownership relationship is resolved logically through `ownership_history.owner_nic`, because ownership is tracked by NIC rather than a direct user foreign key.

## 3. Primary and Foreign Keys

- Every application entity uses a UUID primary key.
- `users.id` is both a primary key and a foreign key to `auth.users.id`.
- `ownership_history.vehicle_id` references `vehicles.id`.
- `access_requests.vehicle_id` references `vehicles.id`.
- `access_requests.requester_id` and `access_requests.owner_id` reference `users.id`.
- All accident, insurance, service, and inspection records reference a vehicle and creating user.
- `users.organization_id` references `organizations.id` and is nullable for DMT admins and public or owner users.

## 4. Key Constraints

- `users.email` and `users.nic` are unique.
- `organizations.registration_no` is unique.
- `vehicles.plate_number`, `vehicles.vin_chassis`, and `vehicles.engine_no` are unique.
- `insurance_records.policy_no` is unique.
- Vehicle year must be at least 1886.
- Ownership history end date cannot precede its start date.
- Only one active ownership record may exist for a vehicle.

## 5. Enum Values

| Enum | Values |
|---|---|
| User role | `dmt_admin`, `public_user`, `vehicle_owner`, `police_officer`, `service_provider`, `insurance_provider`, `inspection_provider` |
| Organization type | `dmt`, `police`, `insurance`, `service`, `inspection` |
| Vehicle type | `motorcycle`, `car`, `three_wheeler`, `van`, `truck`, `bus`, `other` |
| Fuel type | `petrol`, `diesel`, `electric`, `hybrid` |
| Registration status | `active`, `suspended`, `cancelled` |
| Access status | `pending`, `approved`, `rejected`, `expired` |
| Accident severity | `low`, `medium`, `high`, `critical` |
| Insurance coverage | `third_party`, `comprehensive`, `third_party_fire_theft` |
| Inspection type | `regular`, `annual`, `emission` |
| Inspection result | `passed`, `failed`, `conditional` |

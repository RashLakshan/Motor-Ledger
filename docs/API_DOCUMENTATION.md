# Motor-Ledger API Documentation

## 1. General Information

- Base URL in development: `http://127.0.0.1:8000`
- Interactive documentation: `http://127.0.0.1:8000/docs`
- Alternative OpenAPI document: `http://127.0.0.1:8000/openapi.json`
- Request and response format: JSON
- Protected resources require:

```http
Authorization: Bearer <supabase-access-token>
```

## 2. Authentication

Supabase Auth supplies the access token. The backend verifies the JWT and resolves the active application role and account status from the database.

| Status | Meaning |
|---|---|
| `400` | Invalid or conflicting operation |
| `401` | Missing, invalid, or expired JWT |
| `403` | Authenticated but forbidden for the role, account status, or organization status |
| `404` | Resource or user profile not found |
| `409` | Request conflicts with existing state |
| `422` | Pydantic request validation failure |

## 3. Health

| Method | Path | Authentication | Description |
|---|---|---|---|
| `GET` | `/health` | Not required | Return backend health status |

Example response:

```json
{
  "status": "ok"
}
```

## 4. User and Profile APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `GET` | `/users/me` | Any active authenticated user | Get the current profile |
| `PATCH` | `/users/me` | Any active authenticated user | Update permitted profile fields |
| `POST` | `/complete-profile` | Valid JWT without existing profile | Create initial profile |
| `POST` | `/organizations/{org_id}/users/invite` | DMT admin | Invite institutional staff |
| `POST` | `/dmt/users/invite-owner` | DMT admin | Invite a vehicle owner |
| `GET` | `/dmt/users` | DMT admin | List users by role, organization, or activity state |
| `PATCH` | `/dmt/users/{user_id}/status` | DMT admin | Activate or deactivate a user |

Profile creation fields:

```json
{
  "full_name": "Person Name",
  "phone": "0712345678",
  "nic": "200012345678",
  "address": "Address"
}
```

## 5. Organization APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `GET` | `/organizations` | DMT admin | List organizations; supports `org_type` and `is_active` filters |
| `POST` | `/organizations` | DMT admin | Create an organization |
| `PATCH` | `/organizations/{org_id}` | DMT admin | Update organization details or status |

Supported organization types:

- `dmt`
- `police`
- `insurance`
- `service`
- `inspection`

## 6. Vehicle APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `GET` | `/vehicles/lookup?plate_number=...` | Public | Return a whitelist of public vehicle summary fields |
| `GET` | `/vehicles` | DMT admin | List vehicles; supports vehicle type and registration status filters |
| `POST` | `/vehicles` | DMT admin | Register a vehicle and initial owner |
| `GET` | `/vehicles/my-vehicles` | Vehicle owner | List vehicles currently owned by the authenticated owner |
| `GET` | `/vehicles/{vehicle_id}` | Authenticated with access rules | Get vehicle details |
| `PATCH` | `/vehicles/{vehicle_id}` | DMT admin | Update vehicle details |
| `GET` | `/vehicles/{vehicle_id}/ownership-history` | Authorized by role/access rules | Get ownership history |
| `POST` | `/vehicles/{vehicle_id}/transfer-ownership` | DMT admin | Transfer ownership to a NIC |

Vehicle registration fields:

```json
{
  "plate_number": "ABC-1234",
  "vin_chassis": "VIN123",
  "engine_no": "ENG123",
  "vehicle_type": "car",
  "make": "Toyota",
  "model": "Corolla",
  "year": 2024,
  "color": "White",
  "fuel_type": "petrol",
  "owner_nic": "200012345678"
}
```

Supported vehicle types are `motorcycle`, `car`, `three_wheeler`, `van`, `truck`, `bus`, and `other`.
Supported fuel types are `petrol`, `diesel`, `electric`, and `hybrid`.

## 7. Consent-Based Access Request APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `POST` | `/access-requests` | Public or vehicle owner requester role | Create a pending history access request |
| `GET` | `/access-requests/my-requests` | Requester role | List outgoing requests |
| `GET` | `/access-requests/incoming` | Vehicle owner | List requests for owned vehicles |
| `PATCH` | `/access-requests/{request_id}` | Vehicle owner | Approve or reject a pending request |

Create request:

```json
{
  "vehicle_id": "00000000-0000-0000-0000-000000000000"
}
```

Respond to request:

```json
{
  "decision": "approve"
}
```

Decision values are `approve` or `reject`. Approved access lasts 24 hours; pending requests expire after seven days.

## 8. Accident APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `POST` | `/accidents` | Authenticated professional role | Create an accident record |
| `GET` | `/accidents/my-accidents` | Authenticated user | List records created by the current user |
| `GET` | `/accidents/vehicle/{vehicle_id}` | Authorized role or history access | List accidents for a vehicle |
| `GET` | `/accidents/{accident_id}` | Authorized record owner or permitted role | Get an accident record |
| `PATCH` | `/accidents/{accident_id}` | Authorized creator or vehicle owner | Update an accident record |
| `DELETE` | `/accidents/{accident_id}` | Authorized creator or vehicle owner | Delete an accident record |

Supported accident severities are `low`, `medium`, `high`, and `critical`.

## 9. Insurance APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `POST` | `/insurances` | Authenticated professional role | Create an insurance record |
| `GET` | `/insurances/my-insurances` | Authenticated user | List records created by the current user |
| `GET` | `/insurances/vehicle/{vehicle_id}` | Authorized role or history access | List insurance records for a vehicle |
| `GET` | `/insurances/{insurance_id}` | Authorized record owner or permitted role | Get an insurance record |
| `PATCH` | `/insurances/{insurance_id}` | Authorized creator or permitted role | Update an insurance record |
| `DELETE` | `/insurances/{insurance_id}` | Authorized creator or permitted role | Delete an insurance record |

Supported coverage types are `third_party`, `comprehensive`, and `third_party_fire_theft`.

## 10. Service Record APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `GET` | `/service-records/my-records` | Authenticated user | List records created by the current user |
| `GET` | `/service-records/vehicle/{vehicle_id}` | Authorized role or history access | List service records for a vehicle |
| `GET` | `/service-records/{record_id}` | Authorized role or history access | Get a service record |
| `POST` | `/service-records` | Authenticated professional role | Create a service record |
| `PATCH` | `/service-records/{record_id}` | Authorized creator or permitted role | Update a service record |
| `DELETE` | `/service-records/{record_id}` | Authorized creator or permitted role | Delete a service record |

## 11. Inspection APIs

| Method | Path | Authentication / Permission | Description |
|---|---|---|---|
| `POST` | `/inspections` | Authenticated professional role | Create an inspection record |
| `GET` | `/inspections/vehicle/{vehicle_id}` | Authorized role or history access | List inspection records for a vehicle |
| `GET` | `/inspections/{inspection_id}` | Authorized role or history access | Get an inspection record |
| `PATCH` | `/inspections/{inspection_id}` | Authorized creator or permitted role | Update an inspection record |
| `DELETE` | `/inspections/{inspection_id}` | Authorized creator or permitted role | Delete an inspection record |

Supported inspection types are `regular`, `annual`, and `emission`.
Supported inspection results are `passed`, `failed`, and `conditional`.

## 12. Public, Consent, and Privacy Rules

- `/vehicles/lookup` is public but returns only summary fields.
- Full history records require an approved, non-expired access request for public/owner flows or direct professional/DMT permission.
- Ownership history masks owner NIC values for viewers who are not the current owner or DMT.
- Approved public history access does not expose VIN or engine numbers.
- Insurance claim notes are excluded from consent-based history responses.

## 13. Common API Behavior

Successful list endpoints return a JSON array. Create endpoints normally return `201`. Update and lookup endpoints normally return `200`. Delete endpoints return `204` with no response body.

Validation failures contain structured Pydantic field errors where applicable. Frontend clients should handle network errors, authorization errors, and HTTP status codes separately rather than exposing raw backend details.

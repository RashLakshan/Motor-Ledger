-- ============================================================
-- 1. ENUMS
-- ============================================================
CREATE TYPE org_type_enum AS ENUM (
    'dmt',
    'police',
    'insurance',
    'service',
    'inspection'
);

CREATE TYPE user_role_enum AS ENUM (
    'public_user',
    'vehicle_owner',
    'police_officer',
    'insurance_provider',
    'service_provider',
    'dmt_admin',
    'inspection provider'
);

CREATE TYPE vehicle_type_enum AS ENUM (
    'motorcycle',
    'car',
    'three_wheeler',
    'van',
    'truck',
    'bus',
    'other'
);

CREATE TYPE fuel_type_enum AS ENUM (
    'petrol',
    'diesel',
    'electric',
    'hybrid'
);

CREATE TYPE registration_status_enum AS ENUM (
    'active',
    'suspended',
    'cancelled'
);

CREATE TYPE coverage_type_enum AS ENUM (
    'comprehensive',
    'third_party'
);

CREATE TYPE inspection_type_enum AS ENUM (
    'emission',
    'fitness',
    'roadworthiness'
);

CREATE TYPE inspection_result_enum AS ENUM (
    'pass',
    'fail'
);

CREATE TYPE accident_severity_enum AS ENUM (
    'damage_only',
    'minor',
    'serious',
    'fatal'
);

CREATE TYPE access_request_status_enum AS ENUM (
    'pending',
    'approved',
    'rejected',
    'expired'
);

-- ============================================================
-- 2. TABLES
-- ============================================================

-- 1. organizations
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    org_type org_type_enum NOT NULL,
    registration_no VARCHAR(100) UNIQUE NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. users
CREATE TABLE users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    phone VARCHAR(20),
    nic VARCHAR(20) UNIQUE,
    address TEXT,
    role user_role_enum NOT NULL DEFAULT 'public_user',
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. vehicles
CREATE TABLE vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate_number VARCHAR(20) UNIQUE NOT NULL,
    vin_chassis VARCHAR(50) UNIQUE NOT NULL,
    engine_no VARCHAR(50) UNIQUE NOT NULL,
    vehicle_type vehicle_type_enum NOT NULL,
    make VARCHAR(50) NOT NULL,
    model VARCHAR(50) NOT NULL,
    year INTEGER NOT NULL,
    color VARCHAR(30) NOT NULL,
    fuel_type fuel_type_enum,
    reg_status registration_status_enum NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. ownership_history
CREATE TABLE ownership_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    owner_nic VARCHAR(30),
    start_date DATE NOT NULL,
    end_date DATE,
    recorded_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. insurance_records
CREATE TABLE insurance_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    policy_no VARCHAR(100) UNIQUE NOT NULL,
    coverage_type coverage_type_enum NOT NULL,
    valid_from DATE NOT NULL,
    valid_to DATE NOT NULL,
    claim_notes TEXT,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. service_records
CREATE TABLE service_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    service_date DATE NOT NULL,
    mileage INTEGER,
    description TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. inspection_records
CREATE TABLE inspection_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    inspection_type inspection_type_enum NOT NULL,
    inspection_date DATE NOT NULL,
    result inspection_result_enum NOT NULL,
    valid_until DATE,
    notes TEXT,
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. accident_records
CREATE TABLE accident_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    incident_date TIMESTAMPTZ NOT NULL,
    location VARCHAR(255) NOT NULL,
    severity accident_severity_enum NOT NULL,
    description TEXT NOT NULL,
    police_report_no VARCHAR(100),
    created_by UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. access_requests
CREATE TABLE access_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status access_request_status_enum NOT NULL DEFAULT 'pending',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

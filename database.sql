CREATE TABLE public.organizations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL,
  org_type USER-DEFINED NOT NULL,
  registration_no character varying NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT organizations_pkey PRIMARY KEY (id)
);

CREATE TABLE public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email character varying NOT NULL UNIQUE,
  full_name character varying NOT NULL,
  phone character varying NOT NULL,
  nic character varying NOT NULL UNIQUE,
  address text NOT NULL,
  role USER-DEFINED NOT NULL DEFAULT 'public_user'::user_role_enum,
  organization_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id),
  CONSTRAINT users_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id)
);

CREATE TABLE public.vehicles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  plate_number character varying NOT NULL UNIQUE,
  vin_chassis character varying NOT NULL UNIQUE,
  engine_no character varying NOT NULL UNIQUE,
  vehicle_type USER-DEFINED NOT NULL,
  make character varying NOT NULL,
  model character varying NOT NULL,
  year integer NOT NULL,
  color character varying NOT NULL,
  fuel_type USER-DEFINED,
  reg_status USER-DEFINED NOT NULL DEFAULT 'active'::registration_status_enum,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT vehicles_pkey PRIMARY KEY (id)
);

CREATE TABLE public.ownership_history (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  owner_nic character varying NOT NULL UNIQUE,
  CONSTRAINT ownership_history_pkey PRIMARY KEY (id),
  CONSTRAINT ownership_history_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id)
);

CREATE TABLE public.insurance_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  policy_no character varying NOT NULL UNIQUE,
  coverage_type USER-DEFINED NOT NULL,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  claim_notes text,
  created_by uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT insurance_records_pkey PRIMARY KEY (id),
  CONSTRAINT insurance_records_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id),
  CONSTRAINT insurance_records_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id)
);

CREATE TABLE public.service_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  service_date date NOT NULL,
  mileage integer,
  description text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT service_records_pkey PRIMARY KEY (id),
  CONSTRAINT service_records_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id),
  CONSTRAINT service_records_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id)
);

CREATE TABLE public.inspection_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  inspection_type USER-DEFINED NOT NULL,
  inspection_date date NOT NULL,
  result USER-DEFINED NOT NULL,
  valid_until date NOT NULL,
  notes text,
  created_by uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT inspection_records_pkey PRIMARY KEY (id),
  CONSTRAINT inspection_records_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id),
  CONSTRAINT inspection_records_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id)
);

CREATE TABLE public.accident_records (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  incident_date timestamp with time zone NOT NULL,
  location character varying NOT NULL,
  severity USER-DEFINED NOT NULL,
  description text NOT NULL,
  police_report_no character varying,
  created_by uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT accident_records_pkey PRIMARY KEY (id),
  CONSTRAINT accident_records_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id),
  CONSTRAINT accident_records_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id)
);

CREATE TABLE public.access_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL,
  requester_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  status USER-DEFINED NOT NULL DEFAULT 'pending'::access_request_status_enum,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT access_requests_pkey PRIMARY KEY (id),
  CONSTRAINT access_requests_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id),
  CONSTRAINT access_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id),
  CONSTRAINT access_requests_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id)
);

/**
 * Data Formatting & Enum Display Helpers
 * Converts exact FastAPI enum values into human-readable labels
 * and formats UTC timestamps into Sri Lanka local time (Asia/Colombo).
 */

const ROLE_LABELS = {
  public_user: "Public User",
  vehicle_owner: "Vehicle Owner",
  police_officer: "Police Officer",
  insurance_provider: "Insurance Provider",
  service_provider: "Service Provider",
  inspection_provider: "Inspection Provider",
  dmt_admin: "DMT Admin",
};

const ORG_TYPE_LABELS = {
  dmt: "DMT",
  police: "Police",
  insurance: "Insurance",
  service: "Service Center",
  inspection: "Inspection Center",
};

const VEHICLE_TYPE_LABELS = {
  motorcycle: "Motorcycle",
  car: "Car",
  three_wheeler: "Three Wheeler",
  van: "Van",
  truck: "Truck",
  bus: "Bus",
  other: "Other",
};

const FUEL_TYPE_LABELS = {
  petrol: "Petrol",
  diesel: "Diesel",
  electric: "Electric",
  hybrid: "Hybrid",
};

const ENUM_LABELS = {
  // Registration statuses
  active: "Active",
  suspended: "Suspended",
  cancelled: "Cancelled",
  // Insurance coverage
  third_party: "Third Party",
  comprehensive: "Comprehensive",
  third_party_fire_theft: "Third Party, Fire & Theft",
  // Inspection types & results
  regular: "Regular",
  annual: "Annual",
  emission: "Emission",
  passed: "Passed",
  failed: "Failed",
  conditional: "Conditional",
  // Accident severities
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
  // Access request statuses
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired",
};

export function formatRole(role) {
  return ROLE_LABELS[role] || role || "—";
}

export function formatOrgType(type) {
  return ORG_TYPE_LABELS[type] || type || "—";
}

export function formatVehicleType(type) {
  return VEHICLE_TYPE_LABELS[type] || type || "—";
}

export function formatFuelType(type) {
  return FUEL_TYPE_LABELS[type] || type || "—";
}

export function formatEnum(value) {
  if (!value) return "—";
  return ENUM_LABELS[value] || value.replace(/_/g, " ");
}

/**
 * Normalizes Sri Lankan plate numbers before searching or submitting.
 */
export function cleanPlate(plate) {
  return String(plate || "").trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * Formats a UTC ISO timestamp into Sri Lanka local date and time.
 */
export function formatDateTimeSL(isoString) {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);

  return new Intl.DateTimeFormat("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a YYYY-MM-DD date string cleanly.
 */
export function formatDateSL(dateString) {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return String(dateString);

  return new Intl.DateTimeFormat("en-LK", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(date);
}

/**
 * Maps status strings or booleans to semantic CSS badge variants.
 */
export function getBadgeVariant(status) {
  if (status === true) return "success";
  if (status === false) return "danger";

  const key = String(status || "").toLowerCase();
  if (["active", "passed", "approved", "low"].includes(key)) return "success";
  if (["suspended", "pending", "conditional", "medium"].includes(key)) return "warning";
  if (["cancelled", "failed", "rejected", "expired", "high", "critical"].includes(key)) {
    return "danger";
  }
  return "info";
}
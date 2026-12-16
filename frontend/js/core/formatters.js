/**
 * Data Formatting, Enum Mapping, Validation & Redaction Helpers
 * - Sends exact backend underscore enum values while displaying human-readable labels
 * - Formats dates and timestamps deterministically in Asia/Colombo
 * - Enforces client-side expiry checks and PII redaction for public/requester views
 */

export const TIMEZONE_SL = "Asia/Colombo";

export const ROLE_LABELS = Object.freeze({
  public_user: "Public user",
  vehicle_owner: "Vehicle owner",
  police_officer: "Police officer",
  insurance_provider: "Insurance provider",
  service_provider: "Service provider",
  inspection_provider: "Inspection provider",
  dmt_admin: "DMT admin",
});

export const ORG_TYPE_LABELS = Object.freeze({
  dmt: "DMT",
  police: "Police",
  insurance: "Insurance",
  service: "Service center",
  inspection: "Inspection center",
});

export const VEHICLE_TYPE_LABELS = Object.freeze({
  motorcycle: "Motorcycle",
  car: "Car",
  three_wheeler: "Three wheeler",
  van: "Van",
  truck: "Truck",
  bus: "Bus",
  other: "Other",
});

export const FUEL_TYPE_LABELS = Object.freeze({
  petrol: "Petrol",
  diesel: "Diesel",
  electric: "Electric",
  hybrid: "Hybrid",
});

export const ENUM_LABELS = Object.freeze({
  // Registration statuses
  active: "Active",
  suspended: "Suspended",
  cancelled: "Cancelled",
  // Insurance coverage
  third_party: "Third party",
  comprehensive: "Comprehensive",
  third_party_fire_theft: "Third party, fire & theft",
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
  // Access request statuses & decisions
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired",
  approve: "Approve",
  reject: "Reject",
});

function toOptions(map, keys) {
  return Object.freeze(
    keys.map((value) => Object.freeze({ value, label: map[value] || value }))
  );
}

/**
 * Canonical select options pairing exact FastAPI enum values with display labels.
 */
export const BACKEND_ENUM_OPTIONS = Object.freeze({
  roles: toOptions(ROLE_LABELS, [
    "public_user",
    "vehicle_owner",
    "police_officer",
    "insurance_provider",
    "service_provider",
    "inspection_provider",
    "dmt_admin",
  ]),
  orgTypes: toOptions(ORG_TYPE_LABELS, [
    "dmt",
    "police",
    "insurance",
    "service",
    "inspection",
  ]),
  vehicleTypes: toOptions(VEHICLE_TYPE_LABELS, [
    "motorcycle",
    "car",
    "three_wheeler",
    "van",
    "truck",
    "bus",
    "other",
  ]),
  fuelTypes: toOptions(FUEL_TYPE_LABELS, [
    "petrol",
    "diesel",
    "electric",
    "hybrid",
  ]),
  registrationStatuses: toOptions(ENUM_LABELS, [
    "active",
    "suspended",
    "cancelled",
  ]),
  insuranceCoverages: toOptions(ENUM_LABELS, [
    "third_party",
    "comprehensive",
    "third_party_fire_theft",
  ]),
  inspectionTypes: toOptions(ENUM_LABELS, ["regular", "annual", "emission"]),
  inspectionResults: toOptions(ENUM_LABELS, ["passed", "failed", "conditional"]),
  accidentSeverities: toOptions(ENUM_LABELS, [
    "low",
    "medium",
    "high",
    "critical",
  ]),
  accessRequestStatuses: toOptions(ENUM_LABELS, [
    "pending",
    "approved",
    "rejected",
    "expired",
  ]),
  accessRequestDecisions: toOptions(ENUM_LABELS, ["approve", "reject"]),
});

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
  return ENUM_LABELS[value] || String(value).replace(/_/g, " ");
}

/**
 * Normalizes Sri Lankan plate numbers before searching or submitting.
 */
export function cleanPlate(plate) {
  return String(plate || "").trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * Checks that a normalized registration plate is non-empty and within FastAPI's 20-char limit.
 */
export function isValidPlateNumber(plate) {
  const cleaned = cleanPlate(plate);
  return cleaned.length >= 1 && cleaned.length <= 20;
}

/**
 * Normalizes Sri Lankan NIC strings (trimmed, uppercase).
 */
export function normalizeNic(nic) {
  return String(nic || "").trim().toUpperCase();
}

/**
 * Validates old (9 digits + V/X) and new (12 digits) Sri Lankan NIC formats.
 */
export function isValidSriLankanNic(nic) {
  const normalized = normalizeNic(nic);
  return /^(\d{9}[VX]|\d{12})$/.test(normalized);
}

/**
 * Formats a UTC ISO timestamp into Sri Lanka local date and time (Asia/Colombo).
 */
export function formatDateTimeSL(isoString) {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);

  return new Intl.DateTimeFormat("en-LK", {
    timeZone: TIMEZONE_SL,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a YYYY-MM-DD calendar date or ISO timestamp cleanly in Asia/Colombo.
 * Supports style: "medium" (e.g. "15 Dec 2026") or "iso" ("YYYY-MM-DD").
 */
export function formatDateSL(dateString, options = {}) {
  if (!dateString) return "—";
  const { style = "medium" } = options;
  const raw = String(dateString).trim();

  // Preserve exact calendar day for bare YYYY-MM-DD values
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const date = dateOnlyMatch
    ? new Date(Date.UTC(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]), 6, 30, 0))
    : new Date(raw);

  if (Number.isNaN(date.getTime())) return raw;

  if (style === "iso") {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: TIMEZONE_SL,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const byType = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${byType.year}-${byType.month}-${byType.day}`;
  }

  return new Intl.DateTimeFormat("en-LK", {
    timeZone: TIMEZONE_SL,
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(date);
}

/**
 * Returns true if an ISO expiry timestamp has passed (or is invalid).
 */
export function isExpiredAt(expiresAt, now = new Date()) {
  if (!expiresAt) return true;
  const expiry = new Date(expiresAt);
  if (Number.isNaN(expiry.getTime())) return true;
  return expiry.getTime() <= now.getTime();
}

/**
 * Derives effective access-request status by treating past-due pending/approved rows as expired.
 */
export function getEffectiveAccessStatus(status, expiresAt, now = new Date()) {
  if ((status === "approved" || status === "pending") && isExpiredAt(expiresAt, now)) {
    return "expired";
  }
  return status || "expired";
}

/**
 * Formats remaining time until expiry for 24-hour/7-day access indicators.
 */
export function formatRemainingTime(expiresAt, now = new Date()) {
  if (!expiresAt) return "Expired";
  const expiry = new Date(expiresAt);
  if (Number.isNaN(expiry.getTime())) return "Expired";

  const diffMs = expiry.getTime() - now.getTime();
  if (diffMs <= 0) return "Expired";

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days}d ${hours}h remaining`;
  if (hours > 0) return `${hours}h ${minutes}m remaining`;
  return `${Math.max(1, minutes)}m remaining`;
}

/**
 * Maps status strings or booleans to semantic CSS badge variants.
 */
export function getBadgeVariant(status) {
  if (status === true) return "success";
  if (status === false) return "danger";

  const key = String(status || "").toLowerCase();
  if (["active", "passed", "pass", "valid", "approved", "low"].includes(key)) {
    return "success";
  }
  if (["suspended", "pending", "conditional", "medium"].includes(key)) {
    return "warning";
  }
  if (
    ["cancelled", "failed", "fail", "rejected", "expired", "high", "critical"].includes(key)
  ) {
    return "danger";
  }
  return "info";
}

/**
 * Maps status strings or booleans to semantic variant, icon name, and explicit text label.
 */
export function getBadgeMeta(status, customLabel = null) {
  const variant = getBadgeVariant(status);
  const key = String(status ?? "").toLowerCase();

  let icon = "info";
  if (variant === "success") icon = "check-circle";
  else if (variant === "warning") icon = key === "pending" ? "clock" : "alert-triangle";
  else if (variant === "danger") icon = "x-circle";

  let label = customLabel;
  if (!label) {
    if (status === true) label = "Active";
    else if (status === false) label = "Inactive";
    else label = formatEnum(status);
  }

  return { variant, icon, label };
}

/**
 * Strips owner PII (NIC, phone, address) from records when rendering public or approved-requester views.
 */
export function redactOwnerData(record, options = {}) {
  if (!record || typeof record !== "object") return record;
  if (options.allowOwnerPii === true) return { ...record };

  const copy = { ...record };
  for (const field of ["owner_nic", "nic", "phone", "address"]) {
    if (field in copy) {
      delete copy[field];
    }
  }
  return copy;
}

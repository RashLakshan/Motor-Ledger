/**
 * Page Security, Identity Verification & Role-Based Router
 * Confirms user identity and role via FastAPI GET /users/me.
 * - 404 on GET /users/me -> profile completion (complete-profile.html)
 * - 401 -> refreshes or clears session and routes to login.html with a safe return path
 * - 403 -> remains an authorization error and NEVER signs the user out
 */
import { getSession } from "./supabaseClient.js";
import { apiClient, ApiError } from "./apiClient.js";

// Exact role-to-home-page map matching backend UserRoleEnum values
export const ROLE_HOME_MAP = Object.freeze({
  public_user: "my-requests.html",
  vehicle_owner: "owner-dashboard.html",
  police_officer: "police-dashboard.html",
  insurance_provider: "insurance-dashboard.html",
  service_provider: "service-dashboard.html",
  inspection_provider: "inspection-dashboard.html",
  dmt_admin: "dmt-dashboard.html",
});

// Explicit allow-list of same-origin pages eligible for post-auth return redirects
export const ALLOWED_RETURN_PAGES = Object.freeze(
  new Set([
    "index.html",
    "search.html",
    "profile.html",
    "vehicle-details.html",
    "my-requests.html",
    "owner-dashboard.html",
    "police-dashboard.html",
    "insurance-dashboard.html",
    "service-dashboard.html",
    "inspection-dashboard.html",
    "dmt-dashboard.html",
  ])
);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_PLATE_REGEX = /^[A-Z0-9 -]{1,20}$/;

/**
 * Validates that a string is a standard UUID.
 */
export function isValidUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

/**
 * Returns the authoritative home page URL for a verified backend role enum string.
 */
export function getHomeUrlForRole(role) {
  return ROLE_HOME_MAP[role] || "index.html";
}

/**
 * Validates and sanitizes a candidate return path so it stays same-origin,
 * targets an allow-listed application page, and retains only safe non-PII query params.
 * Returns null for external URLs, protocol-relative paths, or disallowed pages.
 */
export function sanitizeReturnPath(
  candidate,
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost"
) {
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 512) return null;

  // Reject protocol-relative URLs, backslashes, or non-http(s) schemes
  if (
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(trimmed, origin);
  } catch {
    return null;
  }

  if (parsed.origin !== origin) {
    return null;
  }

  const fileName = parsed.pathname.split("/").filter(Boolean).pop() || "index.html";
  if (!ALLOWED_RETURN_PAGES.has(fileName)) {
    return null;
  }

  // Allow-list only non-sensitive navigation query parameters
  const safeSearch = new URLSearchParams();
  const idParam = parsed.searchParams.get("id");
  const plateParam = parsed.searchParams.get("plate");

  if (idParam && isValidUuid(idParam)) {
    safeSearch.set("id", idParam.trim());
  }
  if (plateParam) {
    const cleanedPlate = plateParam.trim().replace(/\s+/g, " ").toUpperCase();
    if (SAFE_PLATE_REGEX.test(cleanedPlate)) {
      safeSearch.set("plate", cleanedPlate);
    }
  }

  const qs = safeSearch.toString();
  return qs ? `${fileName}?${qs}` : fileName;
}

/**
 * Returns a sanitized relative return path for the current browser location, or null.
 */
export function getCurrentSafeReturnPath(
  loc = typeof window !== "undefined" ? window.location : null
) {
  if (!loc) return null;
  const fileName = (loc.pathname || "").split("/").pop() || "index.html";
  const candidate = `${fileName}${loc.search || ""}`;
  return sanitizeReturnPath(candidate, loc.origin);
}

/**
 * Reads and validates `?next=` from the query string.
 */
export function getRequestedReturnPath(
  search = typeof window !== "undefined" ? window.location.search : "",
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost"
) {
  const params = new URLSearchParams(search || "");
  const nextRaw = params.get("next");
  return sanitizeReturnPath(nextRaw, origin);
}

/**
 * Builds a login.html or complete-profile.html URL carrying a validated ?next= parameter.
 */
export function buildAuthRedirectUrl(
  targetPage,
  returnPath = null,
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost"
) {
  const allowedTargets = new Set(["login.html", "complete-profile.html", "signup.html"]);
  const safeTarget = allowedTargets.has(targetPage) ? targetPage : "login.html";
  const safeReturn = sanitizeReturnPath(returnPath, origin);
  if (!safeReturn) return safeTarget;
  return `${safeTarget}?next=${encodeURIComponent(safeReturn)}`;
}

/**
 * Resolves the post-authentication destination: a validated return path if present,
 * otherwise the verified role's default home page.
 */
export function resolvePostAuthUrl(
  role,
  requestedReturnPath = null,
  origin = typeof window !== "undefined" ? window.location.origin : "http://localhost"
) {
  const safeReturn = sanitizeReturnPath(requestedReturnPath, origin);
  if (safeReturn) return safeReturn;
  return getHomeUrlForRole(role);
}

/**
 * Factory creating auth guard functions with injectable dependencies (supports unit testing).
 */
export function createAuthGuard(deps = {}) {
  const readSession = deps.getSession || getSession;
  const client = deps.apiClient || apiClient;
  const navigate =
    deps.navigate ||
    ((url) => {
      if (typeof window !== "undefined") {
        window.location.href = url;
      }
    });
  const getLocation =
    deps.getLocation || (() => (typeof window !== "undefined" ? window.location : null));

  /**
   * Fetches the authoritative profile from FastAPI GET /users/me.
   * Returns null ONLY when FastAPI returns 404 (meaning profile completion is needed).
   * Re-throws 401, 403, 5xx, and network errors so callers handle them distinctly.
   */
  async function fetchCurrentUserProfile(requestOptions = {}) {
    try {
      return await client.get("/users/me", requestOptions);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Protects a page so only authenticated users with an allowed role can view it.
   * - No session or 401 -> routes to login.html?next=...
   * - 404 on GET /users/me -> routes to complete-profile.html?next=...
   * - 403 on GET /users/me -> remains an authorization error, NEVER signs out
   * - Disallowed role -> routes to user's home dashboard (or calls onForbidden)
   */
  async function requireAuth(allowedRoles = [], options = {}) {
    const loc = getLocation();
    const currentReturn = getCurrentSafeReturnPath(loc);
    const origin = loc?.origin || "http://localhost";

    let session;
    try {
      session = await readSession();
    } catch (err) {
      if (typeof options.onError === "function") {
        options.onError(err);
        return null;
      }
      throw err;
    }
    if (!session) {
      navigate(buildAuthRedirectUrl("login.html", currentReturn, origin));
      return null;
    }

    let user;
    try {
      user = await fetchCurrentUserProfile({ redirectOn401: false });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate(buildAuthRedirectUrl("login.html", currentReturn, origin));
        return null;
      }
      if (err instanceof ApiError && err.status === 403) {
        // 403 must remain an authorization error and must NOT sign the user out
        if (typeof options.onForbidden === "function") {
          options.onForbidden(err);
          return null;
        }
        throw err;
      }
      if (typeof options.onError === "function") {
        options.onError(err);
        return null;
      }
      throw err;
    }

    // 404 on /users/me means authenticated in Supabase but missing public.users row
    if (!user) {
      navigate(buildAuthRedirectUrl("complete-profile.html", currentReturn, origin));
      return null;
    }

    if (user.is_active === false) {
      const forbiddenErr = new ApiError("Account is deactivated", 403, {
        detail: "Account is deactivated",
      });
      if (typeof options.onForbidden === "function") {
        options.onForbidden(forbiddenErr);
        return null;
      }
      throw forbiddenErr;
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
      if (options.redirectOnWrongRole === false && typeof options.onForbidden === "function") {
        options.onForbidden(
          new ApiError("You do not have permission to view this page.", 403)
        );
        return null;
      }
      navigate(getHomeUrlForRole(user.role));
      return null;
    }

    return user;
  }

  /**
   * Resolves the authenticated user via GET /users/me and routes to either
   * complete-profile.html (404), a validated ?next= return path, or role home.
   */
  async function redirectByRole(options = {}) {
    const loc = getLocation();
    const origin = loc?.origin || "http://localhost";
    const requestedNext =
      options.returnPath !== undefined
        ? options.returnPath
        : getRequestedReturnPath(loc?.search || "", origin);

    const user = await fetchCurrentUserProfile({ redirectOn401: false });
    if (!user) {
      navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext, origin));
      return null;
    }

    const destination = resolvePostAuthUrl(user.role, requestedNext, origin);
    navigate(destination);
    return destination;
  }

  return {
    fetchCurrentUserProfile,
    requireAuth,
    redirectByRole,
  };
}

const defaultGuard = createAuthGuard();

export const fetchCurrentUserProfile = (opts) => defaultGuard.fetchCurrentUserProfile(opts);
export const requireAuth = (allowedRoles = [], options = {}) =>
  defaultGuard.requireAuth(allowedRoles, options);
export const redirectByRole = (options = {}) => defaultGuard.redirectByRole(options);

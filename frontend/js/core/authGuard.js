/**
 * Page Security & Role-Based Router
 * Confirms user identity and role via FastAPI GET /users/me.
 * Routes 404 responses on /users/me to complete-profile.html.
 */
import { getSession, signOut } from "./supabaseClient.js";
import { apiClient, ApiError } from "./apiClient.js";

// Exact role-to-home-page map (all role enums use underscores)
export const ROLE_HOME_MAP = {
  public_user: "my-requests.html",
  vehicle_owner: "owner-dashboard.html",
  police_officer: "police-dashboard.html",
  insurance_provider: "insurance-dashboard.html",
  service_provider: "service-dashboard.html",
  inspection_provider: "inspection-dashboard.html",
  dmt_admin: "dmt-dashboard.html",
};

/**
 * Returns the home page URL for a given role enum string.
 */
export function getHomeUrlForRole(role) {
  return ROLE_HOME_MAP[role] || "index.html";
}

/**
 * Fetches the authoritative profile from FastAPI GET /users/me.
 * Returns null if the user has not completed their profile yet (404).
 */
export async function fetchCurrentUserProfile() {
  try {
    return await apiClient.get("/users/me");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Protects a page so only authenticated users with an allowed role can view it.
 * - No session -> redirects to login.html
 * - 404 on /users/me -> redirects to complete-profile.html
 * - Disallowed role -> redirects to the user's own dashboard
 *
 * @param {string[]} allowedRoles Optional array of permitted role strings
 * @returns {Promise<object|null>} Verified UserResponse object
 */
export async function requireAuth(allowedRoles = []) {
  const session = await getSession();
  if (!session) {
    window.location.href = "login.html";
    return null;
  }

  const user = await fetchCurrentUserProfile();

  // First-time user without a public.users row must complete their profile
  if (!user) {
    window.location.href = "complete-profile.html";
    return null;
  }

  // Block inactive accounts defensively on the client side
  if (user.is_active === false) {
    await signOut().catch(() => {});
    window.location.href = "login.html";
    return null;
  }

  // Enforce role restriction if specific roles were requested
  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    window.location.href = getHomeUrlForRole(user.role);
    return null;
  }

  return user;
}

/**
 * Redirects an authenticated user to complete-profile.html (if 404)
 * or directly to their assigned role dashboard.
 */
export async function redirectByRole() {
  const user = await fetchCurrentUserProfile();
  if (!user) {
    window.location.href = "complete-profile.html";
    return;
  }
  window.location.href = getHomeUrlForRole(user.role);
}
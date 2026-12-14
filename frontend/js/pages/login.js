/**
 * ============================================================================
 * Sign In Page Controller (login.js)
 * ============================================================================
 * Authentication Flow:
 *   1. Renders the public top navigation bar and initializes UI listeners.
 *   2. Checks if a valid Supabase session already exists -> auto-redirects to
 *      the user's role-specific dashboard if verified by FastAPI (/users/me).
 *   3. On form submission:
 *      a) Validates email & password inputs client-side.
 *      b) Signs the user in via Supabase Auth to obtain a JWT access token.
 *      c) Calls FastAPI `GET /users/me` with the Bearer token to verify the
 *         account and retrieve the authoritative application role.
 *      d) Redirects to `complete-profile.html` if profile setup is incomplete,
 *         or to the role's home portal (e.g., `dmt-dashboard.html`).
 */

import { API_BASE_URL } from "../config.js";
import * as supa from "../core/supabaseClient.js";
import * as guard from "../core/authGuard.js";
import {
  renderNavbar,
  showAlert,
  clearAlert,
  setButtonLoading,
} from "../core/ui.js";

/* --------------------------------------------------------------------------
 * DOM Element References
 * -------------------------------------------------------------------------- */
const form = document.getElementById("login-form");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const togglePasswordBtn = document.getElementById("toggle-password-btn");
const submitBtn = document.getElementById("login-submit-btn");
const alertBox = document.getElementById("login-alert");

/* --------------------------------------------------------------------------
 * SVG Icons for Password Visibility Toggle
 * -------------------------------------------------------------------------- */
const EYE_OPEN_SVG = `
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
    <circle cx="12" cy="12" r="3"></circle>
  </svg>
`;

const EYE_OFF_SVG = `
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
    <line x1="1" y1="1" x2="23" y2="23"></line>
  </svg>
`;

/**
 * Retrieves the active Supabase JWT access token using whichever helper
 * signature is exported by `core/supabaseClient.js`.
 *
 * @returns {Promise<string|null>} Bearer JWT token or null if no session exists.
 */
async function getToken() {
  if (typeof supa.getAccessToken === "function") {
    return await supa.getAccessToken();
  }
  if (typeof supa.getSession === "function") {
    const session = await supa.getSession();
    return session?.access_token || null;
  }
  if (supa.supabase?.auth?.getSession) {
    const { data } = await supa.supabase.auth.getSession();
    return data?.session?.access_token || null;
  }
  return null;
}

/**
 * Authenticates credentials against Supabase Auth.
 * Supports multiple wrapper method names to stay resilient to core refactors.
 *
 * @param {string} email - User's registered email address.
 * @param {string} password - User's plaintext password.
 * @returns {Promise<Object>} Supabase authentication session payload.
 * @throws {Error} When credentials are invalid or Supabase Auth fails.
 */
async function authenticateWithSupabase(email, password) {
  if (typeof supa.signIn === "function") {
    return await supa.signIn(email, password);
  }
  if (typeof supa.signInWithEmail === "function") {
    return await supa.signInWithEmail(email, password);
  }
  if (typeof supa.signInWithPassword === "function") {
    return await supa.signInWithPassword(email, password);
  }
  if (supa.supabase?.auth?.signInWithPassword) {
    const { data, error } = await supa.supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw new Error(error.message);
    return data;
  }
  throw new Error("Supabase sign-in helper is not configured.");
}

/**
 * Calls FastAPI `GET /users/me` with the Supabase JWT so the backend verifies
 * the signature via JWKS and returns the user's database profile and role.
 *
 * @param {string} token - Verified Supabase access token.
 * @returns {Promise<Object>} Authenticated user profile object from FastAPI.
 * @throws {Error} When the backend rejects the token or returns a non-2xx status.
 */
async function fetchCurrentUser(token) {
  const res = await fetch(`${API_BASE_URL}/users/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.detail || `Backend verification failed (${res.status})`);
  }
  return await res.json();
}

/**
 * Wires up the Show/Hide eye icon button for the password field, keeping
 * ARIA attributes in sync for accessibility.
 */
function setupPasswordToggle() {
  if (!togglePasswordBtn || !passwordInput) return;

  togglePasswordBtn.addEventListener("click", () => {
    const isHidden = passwordInput.type === "password";
    passwordInput.type = isHidden ? "text" : "password";
    togglePasswordBtn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
    togglePasswordBtn.setAttribute("aria-pressed", String(isHidden));
    togglePasswordBtn.innerHTML = isHidden ? EYE_OFF_SVG : EYE_OPEN_SVG;
    passwordInput.focus();
  });
}

/**
 * Resolves the destination URL for a verified user role using authGuard's
 * centralized role-to-portal mapping.
 *
 * @param {string} role - Application role (e.g., "dmt_admin", "police_officer").
 * @returns {string} Relative path to the user's home dashboard.
 */
function resolveDestination(role) {
  return typeof guard.getHomeUrlForRole === "function"
    ? guard.getHomeUrlForRole(role)
    : "dmt-dashboard.html";
}

/**
 * Initializes the Sign In page: renders top navbar, checks for an existing
 * valid session, and attaches form validation & submission handlers.
 */
async function init() {
  // Render top-layout public navigation bar (no authenticated user yet)
  renderNavbar(null, { layout: "top" });
  setupPasswordToggle();

  // Dismiss any visible error banner immediately when the user starts retyping
  emailInput?.addEventListener("input", () => clearAlert(alertBox));
  passwordInput?.addEventListener("input", () => clearAlert(alertBox));

  // Auto-redirect if the user already has a valid, backend-verified session
  try {
    const existingToken = await getToken();
    if (existingToken) {
      const user = await fetchCurrentUser(existingToken);
      if (user?.role) {
        window.location.href = resolveDestination(user.role);
        return;
      }
    }
  } catch {
    // Session missing, expired, or rejected -> remain on Sign In page
  }

  // Handle Sign In form submission
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert(alertBox);

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    // Client-side validation before making network calls
    if (!email || !password) {
      showAlert(alertBox, "Please enter both your email address and password.");
      return;
    }

    if (!email.includes("@")) {
      showAlert(alertBox, "Please enter a valid email address.");
      return;
    }

    // Lock submit button to prevent duplicate authentication requests
    setButtonLoading(submitBtn, true, "Signing in...");

    try {
      // Step 1: Authenticate with Supabase Auth
      await authenticateWithSupabase(email, password);

      // Step 2: Retrieve the freshly issued JWT access token
      const token = await getToken();
      if (!token) {
        throw new Error("Signed in, but could not retrieve access token.");
      }

      // Step 3: Verify token against FastAPI and load authoritative role/profile
      const user = await fetchCurrentUser(token);
      if (!user || !user.role) {
        window.location.href = "complete-profile.html";
        return;
      }

      // Step 4: Route user to their role-specific portal
      window.location.href = resolveDestination(user.role);
    } catch (err) {
      showAlert(alertBox, err.message || "Invalid email or password.");
      setButtonLoading(submitBtn, false);
    }
  });
}

// Boot the page controller once the ES module loads
init();
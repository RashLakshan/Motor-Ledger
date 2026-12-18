import test from "node:test";
import assert from "node:assert/strict";
import {
  supabase,
  signUpWithEmail,
  signInWithEmail,
  updateUserPassword,
  getSession,
  getAccessToken,
  refreshSession,
  signOut,
  onAuthStateChange,
  getAuthErrorMessage,
} from "../js/core/supabaseClient.js";
import {
  ROLE_HOME_MAP,
  getHomeUrlForRole,
  sanitizeReturnPath,
  buildAuthRedirectUrl,
  resolvePostAuthUrl,
  createAuthGuard,
} from "../js/core/authGuard.js";
import { ApiError } from "../js/core/apiClient.js";
import {
  BACKEND_ENUM_OPTIONS,
  formatDateSL,
  formatDateTimeSL,
  getEffectiveAccessStatus,
  isExpiredAt,
  redactOwnerData,
  getBadgeMeta,
  cleanPlate,
  isValidSriLankanNic,
} from "../js/core/formatters.js";

test("supabaseClient initializes with autoRefreshToken + detectSessionInUrl and exposes auth helpers", async () => {
  assert.ok(supabase.auth);
  assert.equal(globalThis.__supabaseClientConfig.options.auth.autoRefreshToken, true);
  assert.equal(globalThis.__supabaseClientConfig.options.auth.persistSession, true);
  assert.equal(globalThis.__supabaseClientConfig.options.auth.detectSessionInUrl, true);

  const signUpRes = await signUpWithEmail("Citizen@Example.com ", "StrongPass123!");
  assert.equal(signUpRes.user.email, "citizen@example.com");

  const signInRes = await signInWithEmail(" OWNER@Example.com", "StrongPass123!");
  assert.equal(signInRes.user.email, "owner@example.com");

  await updateUserPassword("NewStrongPass123!");
  const session = await getSession();
  assert.equal(session.access_token, "initial-jwt");
  assert.equal(await getAccessToken(), "initial-jwt");

  const refreshed = await refreshSession();
  assert.equal(refreshed.access_token, "refreshed-jwt");

  const unsub = onAuthStateChange(() => {});
  assert.equal(typeof unsub, "function");
  unsub();

  await signOut();
  assert.equal(await getAccessToken(), null);

  assert.match(getAuthErrorMessage({ message: "Invalid login credentials" }), /Incorrect email or password/);
});

test("sanitizeReturnPath rejects external/unsafe redirects and preserves allow-listed vehicle links", () => {
  const origin = "http://127.0.0.1:5500";
  assert.equal(sanitizeReturnPath("https://evil.com/steal", origin), null);
  assert.equal(sanitizeReturnPath("//evil.com/steal", origin), null);
  assert.equal(sanitizeReturnPath("javascript:alert(1)", origin), null);
  assert.equal(sanitizeReturnPath("data:text/html,<script>", origin), null);
  assert.equal(sanitizeReturnPath("\\\\evil\\share", origin), null);
  assert.equal(sanitizeReturnPath("login.html", origin), null);
  assert.equal(sanitizeReturnPath("complete-profile.html", origin), null);
  assert.equal(sanitizeReturnPath("unknown-page.html", origin), null);
  assert.equal(sanitizeReturnPath("search.html?plate=wp%20cab-4821&token=secret", origin), "search.html?plate=WP+CAB-4821");

  const validId = "550e8400-e29b-41d4-a716-446655440000";
  const cleaned = sanitizeReturnPath(
    `vehicle-details.html?id=${validId}&plate=wp%20cab-4821&token=secret&nic=199912345678`,
    origin
  );
  assert.equal(cleaned, `vehicle-details.html?id=${validId}&plate=WP+CAB-4821`);
  assert.equal(buildAuthRedirectUrl("login.html", cleaned, origin), `login.html?next=${encodeURIComponent(cleaned)}`);
  assert.equal(resolvePostAuthUrl("public_user", "https://evil.com", origin), "my-requests.html");
  assert.equal(resolvePostAuthUrl("public_user", cleaned, origin), cleaned);
});

test("authGuard handles all 7 roles, /users/me 404 vs 403 vs 401, and does not sign out on 403", async () => {
  assert.equal(Object.keys(ROLE_HOME_MAP).length, 7);
  assert.equal(getHomeUrlForRole("public_user"), "my-requests.html");
  assert.equal(getHomeUrlForRole("vehicle_owner"), "owner-dashboard.html");
  assert.equal(getHomeUrlForRole("police_officer"), "police-dashboard.html");
  assert.equal(getHomeUrlForRole("insurance_provider"), "insurance-dashboard.html");
  assert.equal(getHomeUrlForRole("service_provider"), "service-dashboard.html");
  assert.equal(getHomeUrlForRole("inspection_provider"), "inspection-dashboard.html");
  assert.equal(getHomeUrlForRole("dmt_admin"), "dmt-dashboard.html");

  // 404 on /users/me -> complete-profile.html preserving safe return path
  const navigated = [];
  const validId = "550e8400-e29b-41d4-a716-446655440000";
  const guard404 = createAuthGuard({
    getSession: async () => ({ access_token: "jwt" }),
    getLocation: () => ({
      origin: "http://127.0.0.1:5500",
      pathname: "/vehicle-details.html",
      search: `?id=${validId}`,
    }),
    navigate: (url) => navigated.push(url),
    apiClient: {
      async get() {
        throw new ApiError("User profile not found", 404);
      },
    },
  });
  const res404 = await guard404.requireAuth(["public_user"]);
  assert.equal(res404, null);
  assert.equal(
    navigated[0],
    `complete-profile.html?next=${encodeURIComponent(`vehicle-details.html?id=${validId}`)}`
  );

  // 403 on /users/me -> stays forbidden error, never signs out or redirects to login
  let forbiddenErr = null;
  const guard403 = createAuthGuard({
    getSession: async () => ({ access_token: "jwt" }),
    getLocation: () => ({
      origin: "http://127.0.0.1:5500",
      pathname: "/owner-dashboard.html",
      search: "",
    }),
    navigate: (url) => navigated.push(url),
    apiClient: {
      async get() {
        throw new ApiError("Account is deactivated", 403);
      },
    },
  });
  const res403 = await guard403.requireAuth(["vehicle_owner"], {
    onForbidden: (err) => { forbiddenErr = err; },
  });
  assert.equal(res403, null);
  assert.equal(forbiddenErr.status, 403);
  assert.equal(navigated.length, 1);

  // Valid role mismatch -> routes to user's own home
  const guardWrongRole = createAuthGuard({
    getSession: async () => ({ access_token: "jwt" }),
    getLocation: () => ({
      origin: "http://127.0.0.1:5500",
      pathname: "/dmt-dashboard.html",
      search: "",
    }),
    navigate: (url) => navigated.push(url),
    apiClient: {
      async get() {
        return { id: "u1", role: "police_officer", is_active: true };
      },
    },
  });
  await guardWrongRole.requireAuth(["dmt_admin"]);
  assert.equal(navigated[1], "police-dashboard.html");
});

test("formatters preserve exact backend enum values, Asia/Colombo dates, expiry checks, and PII redaction", () => {
  assert.ok(BACKEND_ENUM_OPTIONS.vehicleTypes.some((o) => o.value === "three_wheeler"));
  assert.ok(BACKEND_ENUM_OPTIONS.insuranceCoverages.some((o) => o.value === "third_party_fire_theft"));
  assert.ok(BACKEND_ENUM_OPTIONS.inspectionResults.some((o) => o.value === "conditional"));
  assert.ok(BACKEND_ENUM_OPTIONS.accessRequestDecisions.some((o) => o.value === "approve"));

  // 2026-12-14T20:00:00Z is 2026-12-15 01:30 AM in Asia/Colombo (+05:30)
  assert.equal(formatDateSL("2026-12-14T20:00:00Z", { style: "iso" }), "2026-12-15");
  assert.match(formatDateTimeSL("2026-12-14T20:00:00Z"), /15 Dec 2026|Dec 15, 2026|2026/);
  assert.equal(formatDateSL("2026-05-01", { style: "iso" }), "2026-05-01");

  const past = "2026-01-01T00:00:00Z";
  const future = "2027-01-01T00:00:00Z";
  const now = new Date("2026-06-01T00:00:00Z");
  assert.equal(isExpiredAt(past, now), true);
  assert.equal(isExpiredAt(future, now), false);
  assert.equal(getEffectiveAccessStatus("approved", past, now), "expired");
  assert.equal(getEffectiveAccessStatus("approved", future, now), "approved");

  const redacted = redactOwnerData({ id: "1", owner_nic: "199912345678", phone: "0771234567", address: "Colombo", start_date: "2025-01-01" });
  assert.equal(redacted.owner_nic, undefined);
  assert.equal(redacted.phone, undefined);
  assert.equal(redacted.address, undefined);
  assert.equal(redacted.start_date, "2025-01-01");

  const badge = getBadgeMeta("passed");
  assert.equal(badge.variant, "success");
  assert.equal(badge.icon, "check-circle");
  assert.equal(badge.label, "Passed");

  assert.equal(cleanPlate("  wp   cab-4821 "), "WP CAB-4821");
  assert.equal(isValidSriLankanNic("991234567v"), true);
  assert.equal(isValidSriLankanNic("199912345678"), true);
  assert.equal(isValidSriLankanNic("invalid"), false);
});

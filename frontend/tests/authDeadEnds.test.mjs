import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { createSupabaseAuth } from "../js/core/supabaseClient.js";

function mount(document, ids) {
  for (const id of ["navbar-root", "main-content", "footer-root"]) {
    const el = document.createElement(id === "main-content" ? "main" : "div");
    el.id = id;
    document.body.appendChild(el);
  }
  const main = document.getElementById("main-content");
  const elements = {};
  for (const [id, tag = "div", attrs = {}] of ids) {
    const el = document.createElement(tag);
    el.id = id;
    if (attrs.className) el.className = attrs.className;
    if (attrs.type) el.type = attrs.type;
    if (attrs.name) el.name = attrs.name;
    (attrs.parent ? elements[attrs.parent] : main).appendChild(el);
    elements[id] = el;
  }
  return elements;
}

function resetAuth(session) {
  Object.assign(globalThis.__mockSupabaseState, {
    session, calls: [], signInError: null, signUpError: null, updateError: null,
    refreshError: null, signOutError: null,
  });
}

function response(status, body = {}) {
  return { status, ok: status >= 200 && status < 300, async text() { return JSON.stringify(body); } };
}

test("Supabase sign-up redirect options are optional and backward compatible", async () => {
  const calls = [];
  const auth = createSupabaseAuth({ auth: { async signUp(args) { calls.push(args); return { data: {}, error: null }; } } });
  await auth.signUpWithEmail(" Person@Example.com ", "secret123");
  await auth.signUpWithEmail("person@example.com", "secret123", { emailRedirectTo: "https://app.test/login.html" });
  assert.deepEqual(calls[0], { email: "person@example.com", password: "secret123" });
  assert.deepEqual(calls[1], {
    email: "person@example.com", password: "secret123", options: { emailRedirectTo: "https://app.test/login.html" },
  });
});

const profile = (overrides = {}) => ({
  id: "user-1", email: "user@example.com", full_name: "Test User", phone: "+94770000000",
  nic: "199214502831", address: "Colombo", role: "public_user", is_active: true,
  created_at: "2026-12-15T00:00:00Z", ...overrides,
});
const pause = () => new Promise((resolve) => setTimeout(resolve, 25));

test("login deactivated profile offers sign out and leaves its submit handler usable", async () => {
  const { document, window } = installDomMock("/login.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "old-session" });
  const els = mount(document, [
    ["login-alert"], ["login-form", "form"], ["email", "input", { parent: "login-form" }],
    ["password", "input", { parent: "login-form" }], ["toggle-password-btn", "button", { parent: "login-form" }],
    ["login-submit-btn", "button", { parent: "login-form" }], ["login-signout-btn", "button", { className: "hidden" }], ["signup-link", "a"],
  ]);
  let lookup = 0;
  globalThis.fetch = async () => response(200, profile({ is_active: false }));
  const { initLoginPage } = await import("../js/pages/login.js");
  const navigated = [];
  await initLoginPage({ navigate: (url) => navigated.push(url) });
  assert.match(els["login-alert"].textContent, /deactivated/i);
  assert.equal(els["login-signout-btn"].classList.contains("hidden"), false);
  els["login-signout-btn"].click();
  await pause();
  assert.equal(els["login-signout-btn"].classList.contains("hidden"), true);
  assert.equal(els.password.value, "");
  globalThis.__mockSupabaseState.session = { access_token: "new-session" };
  globalThis.fetch = async () => { lookup += 1; return response(200, profile()); };
  els.email.value = "person@example.com";
  els.password.value = "ValidPass123!";
  els["login-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(lookup, 1);
  assert.equal(navigated[0], "my-requests.html");
});

test("login 403 verification failure offers sign out and keeps the form enabled", async () => {
  const { document, window } = installDomMock("/login.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "blocked-session" });
  const els = mount(document, [
    ["login-alert"], ["login-form", "form"], ["email", "input", { parent: "login-form" }],
    ["password", "input", { parent: "login-form" }], ["toggle-password-btn", "button", { parent: "login-form" }],
    ["login-submit-btn", "button", { parent: "login-form" }], ["login-signout-btn", "button", { className: "hidden" }], ["signup-link", "a"],
  ]);
  globalThis.fetch = async () => response(403, { detail: "Organization deactivated" });
  const { initLoginPage } = await import("../js/pages/login.js");
  await initLoginPage({ navigate: () => {} });
  assert.match(els["login-alert"].textContent, /deactivated/i);
  assert.equal(els["login-signout-btn"].classList.contains("hidden"), false);
  assert.equal(els["login-submit-btn"].disabled, false);
});

test("complete-profile verification retry reveals a working form submit handler", async () => {
  const { document, window } = installDomMock("/complete-profile.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "onboarding-session" });
  const els = mount(document, [
    ["complete-profile-state", "div", { className: "hidden" }], ["complete-profile-alert"], ["onboarding-signout-btn", "button"],
    ["complete-profile-form", "form", { className: "hidden" }],
    ["full_name", "input", { parent: "complete-profile-form" }], ["phone", "input", { parent: "complete-profile-form" }],
    ["nic", "input", { parent: "complete-profile-form" }], ["address", "textarea", { parent: "complete-profile-form" }],
    ["complete-profile-submit-btn", "button", { parent: "complete-profile-form" }],
  ]);
  let meCalls = 0;
  let postCalls = 0;
  globalThis.fetch = async (_url, init) => {
    if (init.method === "GET") {
      meCalls += 1;
      if (meCalls === 1) throw new Error("network down");
      return response(404, { detail: "User profile not found" });
    }
    postCalls += 1;
    return response(201, profile({ role: "vehicle_owner" }));
  };
  const { initCompleteProfilePage } = await import("../js/pages/completeProfile.js");
  const navigated = [];
  await initCompleteProfilePage({ navigate: (url) => navigated.push(url) });
  assert.equal(els["complete-profile-form"].classList.contains("hidden"), true);
  els["complete-profile-state"].querySelector("button").click();
  await pause();
  assert.equal(els["complete-profile-form"].classList.contains("hidden"), false);
  Object.assign(els.full_name, { value: "Test User" });
  els.phone.value = "+94770000000";
  els.nic.value = "199214502831";
  els.address.value = "Colombo";
  els["complete-profile-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(postCalls, 1);
  assert.equal(navigated[0], "owner-dashboard.html");
});

test("signup blocks a deactivated existing session until sign out", async () => {
  const { document, window } = installDomMock("/signup.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "old-session" });
  const els = mount(document, [
    ["signup-alert"], ["signup-confirmation-state", "div", { className: "hidden" }],
    ["signup-form", "form"], ["email", "input", { parent: "signup-form" }],
    ["password", "input", { parent: "signup-form" }], ["toggle-password-btn", "button", { parent: "signup-form" }],
    ["signup-submit-btn", "button", { parent: "signup-form" }], ["signup-signout-btn", "button", { className: "hidden" }], ["login-link", "a"],
  ]);
  globalThis.fetch = async () => response(403, { detail: "Account deactivated" });
  const { initSignupPage } = await import("../js/pages/signup.js");
  const navigated = [];
  await initSignupPage({ navigate: (url) => navigated.push(url) });
  assert.deepEqual(navigated, []);
  assert.equal(els["signup-submit-btn"].disabled, true);
  assert.equal(els["signup-signout-btn"].classList.contains("hidden"), false);
  els["signup-signout-btn"].click();
  await pause();
  assert.equal(els["signup-submit-btn"].disabled, false);
  assert.equal(els["signup-signout-btn"].classList.contains("hidden"), true);
});

test("signup existing-session 401 leaves the form enabled and submittable", async () => {
  const { document, window } = installDomMock("/signup.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "old-session" });
  const els = mount(document, [
    ["signup-alert"], ["signup-confirmation-state", "div", { className: "hidden" }],
    ["signup-form", "form"], ["email", "input", { parent: "signup-form" }],
    ["password", "input", { parent: "signup-form" }], ["toggle-password-btn", "button", { parent: "signup-form" }],
    ["signup-submit-btn", "button", { parent: "signup-form" }], ["signup-signout-btn", "button", { className: "hidden" }], ["login-link", "a"],
  ]);
  els["signup-submit-btn"].disabled = true;
  globalThis.fetch = async () => response(401, { detail: "Expired" });
  const { initSignupPage } = await import("../js/pages/signup.js");
  await initSignupPage({ navigate: () => {} });
  assert.equal(els["signup-submit-btn"].disabled, false);
  assert.equal(els["signup-form"].classList.contains("hidden"), false);
  assert.equal(els["signup-signout-btn"].classList.contains("hidden"), true);
  els.email.value = "new@example.com";
  els.password.value = "ValidPass123!";
  els["signup-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(globalThis.__mockSupabaseState.calls.filter(([name]) => name === "signUp").length, 1);
});

test("signup keeps submit disabled when an existing session routes away", async () => {
  const { document, window } = installDomMock("/signup.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "active-session" });
  const els = mount(document, [
    ["signup-alert"], ["signup-confirmation-state", "div", { className: "hidden" }],
    ["signup-form", "form"], ["email", "input", { parent: "signup-form" }],
    ["password", "input", { parent: "signup-form" }], ["toggle-password-btn", "button", { parent: "signup-form" }],
    ["signup-submit-btn", "button", { parent: "signup-form" }], ["signup-signout-btn", "button", { className: "hidden" }], ["login-link", "a"],
  ]);
  els["signup-submit-btn"].disabled = true;
  globalThis.fetch = async () => response(200, profile());
  const { initSignupPage } = await import("../js/pages/signup.js");
  const navigated = [];
  await initSignupPage({ navigate: (url) => navigated.push(url) });
  assert.deepEqual(navigated, ["my-requests.html"]);
  assert.equal(els["signup-submit-btn"].disabled, true);
});

test("signup retries profile lookup only and passes absolute validated confirmation redirect", async () => {
  const safeNext = "vehicle-details.html?id=550e8400-e29b-41d4-a716-446655440000";
  const { document, window } = installDomMock("/signup.html", `?next=${encodeURIComponent(safeNext)}`);
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth(null);
  let sessionReads = 0;
  Object.defineProperty(globalThis.__mockSupabaseState, "session", {
    configurable: true,
    get() { sessionReads += 1; return sessionReads === 1 ? null : { access_token: "new-session" }; },
    set(_value) {},
  });
  const els = mount(document, [
    ["signup-alert"], ["signup-confirmation-state", "div", { className: "hidden" }],
    ["signup-form", "form"], ["email", "input", { parent: "signup-form" }],
    ["password", "input", { parent: "signup-form" }], ["toggle-password-btn", "button", { parent: "signup-form" }],
    ["signup-submit-btn", "button", { parent: "signup-form" }], ["signup-signout-btn", "button", { className: "hidden" }], ["login-link", "a"],
  ]);
  let profileCalls = 0;
  globalThis.fetch = async () => {
    profileCalls += 1;
    return profileCalls === 1 ? response(503, { detail: "Unavailable" }) : response(200, profile());
  };
  const { initSignupPage } = await import("../js/pages/signup.js");
  const navigated = [];
  await initSignupPage({ navigate: (url) => navigated.push(url) });
  els.email.value = "new@example.com";
  els.password.value = "ValidPass123!";
  els["signup-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(els["signup-form"].classList.contains("hidden"), true);
  assert.equal(profileCalls, 1);
  const retry = els["signup-confirmation-state"].querySelector("button");
  retry.click();
  await pause();
  assert.equal(profileCalls, 2);
  assert.equal(globalThis.__mockSupabaseState.calls.filter(([name]) => name === "signUp").length, 1);
  assert.equal(navigated[0], safeNext);
  const signupArgs = globalThis.__mockSupabaseState.calls.find(([name]) => name === "signUp")[1];
  assert.equal(signupArgs.options.emailRedirectTo, `http://127.0.0.1:5500/login.html?next=${encodeURIComponent(safeNext)}`);
});

test("set-password profile retry does not update the password twice", async () => {
  const { document, window } = installDomMock("/set-password.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "invite-session" });
  const els = mount(document, [
    ["invite-status-badge"], ["setpw-state-box", "div", { className: "hidden" }], ["setpw-alert"],
    ["setpw-retry-btn", "button", { className: "hidden" }], ["setpw-signout-btn", "button", { className: "hidden" }],
    ["setpw-form", "form", { className: "hidden" }], ["new-password", "input", { parent: "setpw-form" }],
    ["confirm-password", "input", { parent: "setpw-form" }], ["toggle-new-password-btn", "button", { parent: "setpw-form" }],
    ["toggle-confirm-password-btn", "button", { parent: "setpw-form" }], ["strength-bar-1"], ["strength-bar-2"],
    ["strength-bar-3"], ["strength-bar-4"], ["strength-label"], ["req-length"], ["req-mix"],
    ["setpw-submit-btn", "button", { parent: "setpw-form" }],
  ]);
  let profiles = 0;
  globalThis.fetch = async () => {
    profiles += 1;
    return profiles === 1 ? response(500, { detail: "Unavailable" }) : response(200, profile());
  };
  const { initSetPasswordPage } = await import("../js/pages/setPassword.js");
  const navigated = [];
  await initSetPasswordPage({ sessionGraceMs: 0, navigate: (url) => navigated.push(url) });
  els["new-password"].value = "ValidPass123";
  els["confirm-password"].value = "ValidPass123";
  els["setpw-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(globalThis.__mockSupabaseState.calls.filter(([name]) => name === "updateUser").length, 1);
  assert.equal(els["setpw-submit-btn"].disabled, true);
  els["setpw-retry-btn"].click();
  await pause();
  assert.equal(profiles, 2);
  assert.equal(globalThis.__mockSupabaseState.calls.filter(([name]) => name === "updateUser").length, 1);
  assert.deepEqual(navigated, ["my-requests.html"]);
});

test("set-password sign-out after verification failure signs out and navigates to login", async () => {
  const { document, window } = installDomMock("/set-password.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  resetAuth({ access_token: "invite-session" });
  const els = mount(document, [
    ["invite-status-badge"], ["setpw-state-box", "div", { className: "hidden" }], ["setpw-alert"],
    ["setpw-retry-btn", "button", { className: "hidden" }], ["setpw-signout-btn", "button", { className: "hidden" }],
    ["setpw-form", "form", { className: "hidden" }], ["new-password", "input", { parent: "setpw-form" }],
    ["confirm-password", "input", { parent: "setpw-form" }], ["toggle-new-password-btn", "button", { parent: "setpw-form" }],
    ["toggle-confirm-password-btn", "button", { parent: "setpw-form" }], ["strength-bar-1"], ["strength-bar-2"],
    ["strength-bar-3"], ["strength-bar-4"], ["strength-label"], ["req-length"], ["req-mix"],
    ["setpw-submit-btn", "button", { parent: "setpw-form" }],
  ]);
  globalThis.fetch = async () => response(500, { detail: "Unavailable" });
  const { initSetPasswordPage } = await import("../js/pages/setPassword.js");
  const navigated = [];
  await initSetPasswordPage({ sessionGraceMs: 0, navigate: (url) => navigated.push(url) });
  els["new-password"].value = "ValidPass123";
  els["confirm-password"].value = "ValidPass123";
  els["setpw-form"].dispatchEvent({ type: "submit" });
  await pause();
  assert.equal(els["setpw-signout-btn"].classList.contains("hidden"), false);
  els["setpw-signout-btn"].click();
  await pause();
  assert.equal(globalThis.__mockSupabaseState.calls.filter(([name]) => name === "signOut").length, 1);
  assert.deepEqual(navigated, ["login.html"]);
});

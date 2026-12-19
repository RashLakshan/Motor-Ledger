import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installDomMock } from "./domMock.mjs";
import "../js/core/supabaseClient.js";

const PAGES = [
  { html: "login.html", js: "login.js" },
  { html: "signup.html", js: "signup.js" },
  { html: "set-password.html", js: "setPassword.js" },
  { html: "complete-profile.html", js: "completeProfile.js" },
  { html: "profile.html", js: "profile.js" },
];

function buildFormMount(document, ids) {
  const navRoot = document.createElement("div");
  navRoot.id = "navbar-root";
  const main = document.createElement("main");
  main.id = "main-content";
  const footerRoot = document.createElement("div");
  footerRoot.id = "footer-root";
  document.body.append(navRoot, main, footerRoot);

  const elements = {};
  for (const [id, tag = "div", attrs = {}] of ids) {
    const el = document.createElement(tag);
    el.id = id;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "name") el.name = v;
      else if (k === "type") el.type = v;
      else if (k === "className") el.className = v;
      else el.setAttribute(k, v);
    }
    if (attrs.parent && elements[attrs.parent]) {
      elements[attrs.parent].appendChild(el);
    } else {
      main.appendChild(el);
    }
    elements[id] = el;
  }
  return elements;
}

test("all 5 auth/profile HTML & JS files follow 4-layer, accessibility, and security rules", () => {
  const frontendDir = path.resolve(process.cwd(), "frontend");

  for (const { html, js } of PAGES) {
    const htmlContent = fs.readFileSync(path.join(frontendDir, html), "utf8");
    const jsContent = fs.readFileSync(path.join(frontendDir, "js", "pages", js), "utf8");

    // 4-layer pattern: no inline styles, inline scripts, or inline event handlers
    assert.equal(/<style\b/i.test(htmlContent), false, `Inline <style> found in ${html}`);
    assert.equal(/<script\b(?![^>]*\bsrc=)/i.test(htmlContent), false, `Inline <script> found in ${html}`);
    assert.equal(/\son[a-z]+\s*=/i.test(htmlContent), false, `Inline event handler found in ${html}`);

    // Shared CSS order and semantic landmarks
    const varsIdx = htmlContent.indexOf("./css/variables.css");
    const baseIdx = htmlContent.indexOf("./css/base.css");
    const compIdx = htmlContent.indexOf("./css/components.css");
    assert.ok(varsIdx !== -1 && baseIdx > varsIdx && compIdx > baseIdx, `CSS order check failed in ${html}`);
    assert.match(htmlContent, /id="navbar-root"/);
    assert.match(htmlContent, /id="main-content"/);
    assert.match(htmlContent, /id="footer-root"/);
    assert.match(htmlContent, new RegExp(`./js/pages/${js}`));

    // JS security: no innerHTML, no direct Supabase table access, no manual hash token parsing, no raw fetch
    assert.equal(/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(jsContent), false, `Unsafe DOM sink in ${js}`);
    assert.equal(/supabase\s*\.\s*from\s*\(/.test(jsContent), false, `Direct table query in ${js}`);
    assert.equal(/location\.hash|searchParams\.get\(["']access_token/.test(jsContent), false, `Manual invite token/hash handling in ${js}`);
    assert.equal(/\bfetch\s*\(/.test(jsContent), false, `Direct fetch() bypasses apiClient in ${js}`);
  }

  // Signup must have no role selector or profile fields
  const signupHtml = fs.readFileSync(path.join(frontendDir, "signup.html"), "utf8");
  assert.equal(/\bname="(role|nic|phone|address|full_name)"/i.test(signupHtml), false);

  // Complete-profile must have no role or organization fields
  const cpHtml = fs.readFileSync(path.join(frontendDir, "complete-profile.html"), "utf8");
  assert.equal(/\bname="(role|organization_id)"/i.test(cpHtml), false);

  // Login must not have fake forgot-password endpoint links
  const loginHtml = fs.readFileSync(path.join(frontendDir, "login.html"), "utf8");
  assert.equal(/forgot|reset-password/i.test(loginHtml), false);
});

test("login.js routes 404 /users/me to complete-profile.html and honors safe ?next= return path", async () => {
  const validId = "550e8400-e29b-41d4-a716-446655440000";
  const { document, window } = installDomMock(
    "/login.html",
    `?next=${encodeURIComponent(`vehicle-details.html?id=${validId}`)}`
  );
  window.__MOTOR_LEDGER_TEST__ = true;

  // Start logged out
  globalThis.__mockSupabaseState.session = null;

  const els = buildFormMount(document, [
    ["login-alert", "div"],
    ["login-form", "form"],
    ["email", "input", { name: "email", type: "email", parent: "login-form" }],
    ["password", "input", { name: "password", type: "password", parent: "login-form" }],
    ["toggle-password-btn", "button", { type: "button", parent: "login-form" }],
    ["login-submit-btn", "button", { type: "submit", parent: "login-form" }],
    ["signup-link", "a"],
  ]);

  // Mock fetch returning 404 on GET /users/me after sign-in
  globalThis.fetch = async () => ({
    status: 404,
    ok: false,
    async text() {
      return JSON.stringify({ detail: "User profile not found" });
    },
  });

  const { initLoginPage } = await import("../js/pages/login.js");
  const navigated = [];
  await initLoginPage({ navigate: (url) => navigated.push(url) });

  assert.equal(
    els["signup-link"].href,
    `signup.html?next=${encodeURIComponent(`vehicle-details.html?id=${validId}`)}`
  );

  // Test password toggle accessibility
  els["toggle-password-btn"].click();
  assert.equal(els.password.type, "text");
  assert.equal(els["toggle-password-btn"].getAttribute("aria-pressed"), "true");

  // Submit sign-in; mock Supabase sets session on signInWithPassword
  globalThis.__mockSupabaseState.session = { access_token: "fresh-jwt" };
  els.email.value = "citizen@example.com";
  els.password.value = "StrongPass123!";
  els["login-form"].dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(
    navigated[0],
    `complete-profile.html?next=${encodeURIComponent(`vehicle-details.html?id=${validId}`)}`
  );
});

test("signup.js shows check-your-email state when session is null and never calls /complete-profile", async () => {
  const { document, window } = installDomMock("/signup.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = null;

  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { status: 200, ok: true, async text() { return "{}"; } };
  };

  const els = buildFormMount(document, [
    ["signup-alert", "div"],
    ["signup-confirmation-state", "div", { className: "hidden" }],
    ["signup-form", "form"],
    ["email", "input", { name: "email", type: "email", parent: "signup-form" }],
    ["password", "input", { name: "password", type: "password", parent: "signup-form" }],
    ["toggle-password-btn", "button", { type: "button", parent: "signup-form" }],
    ["signup-submit-btn", "button", { type: "submit", parent: "signup-form" }],
    ["login-link", "a"],
  ]);

  const { initSignupPage } = await import("../js/pages/signup.js");
  await initSignupPage({ navigate: () => {} });

  els.email.value = "newcitizen@example.com";
  els.password.value = "StrongPass123!";
  els["signup-form"].dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(fetchCalls, 0);
  assert.equal(els["signup-form"].classList.contains("hidden"), true);
  assert.equal(els["signup-confirmation-state"].classList.contains("hidden"), false);
  assert.match(els["signup-confirmation-state"].textContent, /Check your email/i);
});

test("setPassword.js shows expired state when no invite session exists and routes 404 to complete-profile when active", async () => {
  // Case 1: Missing/expired invite session
  let dom = installDomMock("/set-password.html");
  dom.window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = null;

  let els = buildFormMount(dom.document, [
    ["invite-status-badge", "div"],
    ["setpw-state-box", "div", { className: "hidden" }],
    ["setpw-alert", "div"],
    ["setpw-form", "form"],
    ["new-password", "input", { name: "new_password", type: "password", parent: "setpw-form" }],
    ["confirm-password", "input", { name: "confirm_password", type: "password", parent: "setpw-form" }],
    ["toggle-new-password-btn", "button", { type: "button", parent: "setpw-form" }],
    ["toggle-confirm-password-btn", "button", { type: "button", parent: "setpw-form" }],
    ["strength-bar-1", "div"],
    ["strength-bar-2", "div"],
    ["strength-bar-3", "div"],
    ["strength-bar-4", "div"],
    ["strength-label", "span"],
    ["req-length", "li"],
    ["req-mix", "li"],
    ["setpw-submit-btn", "button", { type: "submit", parent: "setpw-form" }],
  ]);

  const { initSetPasswordPage } = await import("../js/pages/setPassword.js");
  await initSetPasswordPage({ sessionGraceMs: 0, navigate: () => {} });
  assert.equal(els["setpw-form"].classList.contains("hidden"), true);
  assert.match(els["setpw-state-box"].textContent, /invalid or expired/i);

  // Case 2: Valid invite session -> updates password and routes 404 /users/me to complete-profile.html
  dom = installDomMock("/set-password.html");
  dom.window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = { access_token: "invite-jwt" };
  els = buildFormMount(dom.document, [
    ["invite-status-badge", "div"],
    ["setpw-state-box", "div", { className: "hidden" }],
    ["setpw-alert", "div"],
    ["setpw-form", "form"],
    ["new-password", "input", { name: "new_password", type: "password", parent: "setpw-form" }],
    ["confirm-password", "input", { name: "confirm_password", type: "password", parent: "setpw-form" }],
    ["toggle-new-password-btn", "button", { type: "button", parent: "setpw-form" }],
    ["toggle-confirm-password-btn", "button", { type: "button", parent: "setpw-form" }],
    ["strength-bar-1", "div"],
    ["strength-bar-2", "div"],
    ["strength-bar-3", "div"],
    ["strength-bar-4", "div"],
    ["strength-label", "span"],
    ["req-length", "li"],
    ["req-mix", "li"],
    ["setpw-submit-btn", "button", { type: "submit", parent: "setpw-form" }],
  ]);

  globalThis.fetch = async () => ({
    status: 404,
    ok: false,
    async text() {
      return JSON.stringify({ detail: "User profile not found" });
    },
  });

  const navigated = [];
  await initSetPasswordPage({ sessionGraceMs: 0, navigate: (u) => navigated.push(u) });
  els["new-password"].value = "InvitedPass123";
  els["confirm-password"].value = "InvitedPass123";
  els["setpw-form"].dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(navigated[0], "complete-profile.html");
});

test("completeProfile.js submits only schema fields and routes by API role", async () => {
  const { document, window } = installDomMock("/complete-profile.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = { access_token: "jwt-123" };

  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith("/users/me")) {
      return { status: 404, ok: false, async text() { return JSON.stringify({ detail: "User profile not found" }); } };
    }
    return {
      status: 201,
      ok: true,
      async text() {
        return JSON.stringify({
          id: "u1",
          email: "owner@example.com",
          full_name: "Nimal Perera",
          phone: "+94771234567",
          nic: "199214502831",
          address: "Colombo 07",
          role: "vehicle_owner",
          organization_name: null,
          is_active: true,
          created_at: "2026-12-15T00:00:00Z",
        });
      },
    };
  };

  const els = buildFormMount(document, [
    ["complete-profile-state", "div", { className: "hidden" }],
    ["complete-profile-alert", "div"],
    ["onboarding-signout-btn", "button"],
    ["complete-profile-form", "form"],
    ["full_name", "input", { name: "full_name", parent: "complete-profile-form" }],
    ["phone", "input", { name: "phone", parent: "complete-profile-form" }],
    ["nic", "input", { name: "nic", parent: "complete-profile-form" }],
    ["address", "textarea", { name: "address", parent: "complete-profile-form" }],
    ["complete-profile-submit-btn", "button", { type: "submit", parent: "complete-profile-form" }],
  ]);

  const { initCompleteProfilePage } = await import("../js/pages/completeProfile.js");
  const navigated = [];
  await initCompleteProfilePage({ navigate: (u) => navigated.push(u) });

  els.full_name.value = "Nimal Perera";
  els.phone.value = "+94771234567";
  els.nic.value = "199214502831";
  els.address.value = "Colombo 07";
  els["complete-profile-form"].dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 20));

  const postCall = requests.find((r) => r.method === "POST");
  assert.ok(postCall);
  assert.deepEqual(Object.keys(postCall.body).sort(), ["address", "full_name", "nic", "phone"]);
  assert.equal(navigated[0], "owner-dashboard.html");
});

test("profile.js keeps NIC/role/org read-only, allows owner edits without NIC, and locks institutional edits", async () => {
  // Case 1: vehicle_owner can edit full_name/phone/address (NIC omitted)
  let dom = installDomMock("/profile.html");
  dom.window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = { access_token: "jwt-owner" };

  const patchBodies = [];
  globalThis.fetch = async (url, init) => {
    if (init.method === "PATCH") {
      const body = JSON.parse(init.body);
      patchBodies.push(body);
      return {
        status: 200,
        ok: true,
        async text() {
          return JSON.stringify({
            id: "u1",
            email: "owner@example.com",
            full_name: body.full_name,
            phone: body.phone,
            nic: "199214502831",
            address: body.address,
            role: "vehicle_owner",
            organization_name: null,
            is_active: true,
            created_at: "2026-12-15T00:00:00Z",
          });
        },
      };
    }
    return {
      status: 200,
      ok: true,
      async text() {
        return JSON.stringify({
          id: "u1",
          email: "owner@example.com",
          full_name: "Nimal Perera",
          phone: "+94771234567",
          nic: "199214502831",
          address: "Colombo 07",
          role: "vehicle_owner",
          organization_name: null,
          is_active: true,
          created_at: "2026-12-15T00:00:00Z",
        });
      },
    };
  };

  let els = buildFormMount(dom.document, [
    ["page-header-root", "div"],
    ["profile-state-box", "div", { className: "hidden" }],
    ["profile-content", "div", { className: "hidden" }],
    ["identity-status-badge", "div", { parent: "profile-content" }],
    ["identity-email", "dd", { parent: "profile-content" }],
    ["identity-role", "dd", { parent: "profile-content" }],
    ["identity-org-row", "div", { className: "hidden", parent: "profile-content" }],
    ["identity-org", "dd", { parent: "identity-org-row" }],
    ["identity-nic", "dd", { parent: "profile-content" }],
    ["identity-created", "dd", { parent: "profile-content" }],
    ["profile-alert", "div", { parent: "profile-content" }],
    ["institutional-readonly-note", "div", { className: "hidden", parent: "profile-content" }],
    ["profile-form", "form", { parent: "profile-content" }],
    ["full_name", "input", { name: "full_name", parent: "profile-form" }],
    ["phone", "input", { name: "phone", parent: "profile-form" }],
    ["address", "textarea", { name: "address", parent: "profile-form" }],
    ["nic_readonly", "input", { parent: "profile-form" }],
    ["profile-form-actions", "div", { parent: "profile-form" }],
    ["profile-save-btn", "button", { type: "submit", parent: "profile-form-actions" }],
  ]);

  const { initProfilePage } = await import("../js/pages/profile.js");
  await initProfilePage();

  assert.equal(els["nic_readonly"].value, "199214502831");
  els.full_name.value = "Nimal K. Perera";
  els["profile-form"].dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(patchBodies.length, 1);
  assert.deepEqual(Object.keys(patchBodies[0]).sort(), ["address", "full_name", "phone"]);
  assert.equal(patchBodies[0].nic, undefined);

  // Case 2: police_officer sees read-only contact fields and hidden Save button
  dom = installDomMock("/profile.html");
  dom.window.__MOTOR_LEDGER_TEST__ = true;
  globalThis.__mockSupabaseState.session = { access_token: "jwt-police" };
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    async text() {
      return JSON.stringify({
        id: "u2",
        email: "officer@police.lk",
        full_name: "Inspector Silva",
        phone: "+94112223334",
        nic: "198812345678",
        address: "Police HQ",
        role: "police_officer",
        organization_name: "Sri Lanka Police",
        is_active: true,
        created_at: "2026-12-15T00:00:00Z",
      });
    },
  });

  els = buildFormMount(dom.document, [
    ["page-header-root", "div"],
    ["profile-state-box", "div", { className: "hidden" }],
    ["profile-content", "div", { className: "hidden" }],
    ["identity-status-badge", "div", { parent: "profile-content" }],
    ["identity-email", "dd", { parent: "profile-content" }],
    ["identity-role", "dd", { parent: "profile-content" }],
    ["identity-org-row", "div", { className: "hidden", parent: "profile-content" }],
    ["identity-org", "dd", { parent: "identity-org-row" }],
    ["identity-nic", "dd", { parent: "profile-content" }],
    ["identity-created", "dd", { parent: "profile-content" }],
    ["profile-alert", "div", { parent: "profile-content" }],
    ["institutional-readonly-note", "div", { className: "hidden", parent: "profile-content" }],
    ["profile-form", "form", { parent: "profile-content" }],
    ["full_name", "input", { name: "full_name", parent: "profile-form" }],
    ["phone", "input", { name: "phone", parent: "profile-form" }],
    ["address", "textarea", { name: "address", parent: "profile-form" }],
    ["nic_readonly", "input", { parent: "profile-form" }],
    ["profile-form-actions", "div", { parent: "profile-form" }],
    ["profile-save-btn", "button", { type: "submit", parent: "profile-form-actions" }],
  ]);

  await initProfilePage();
  assert.equal(els.full_name.disabled, true);
  assert.equal(els["profile-form-actions"].classList.contains("hidden"), true);
  assert.equal(els["identity-org-row"].classList.contains("hidden"), false);
  assert.equal(els["identity-org"].textContent, "Sri Lanka Police");
});

import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { initMyRequestsPage } from "../js/pages/myRequests.js";

const PUBLIC_USER = { id: "user-1", role: "public_user", is_active: true, full_name: "Test User" };

function mountPage(document) {
  const elements = {};
  for (const [id, tag] of [
    ["navbar-root", "div"], ["main-content", "main"], ["page-header", "div"],
    ["page-state", "div"], ["requests-heading", "h2"], ["refresh-btn", "button"],
    ["requests-state", "div"], ["footer-root", "div"],
  ]) {
    const element = document.createElement(tag);
    element.id = id;
    if (id === "refresh-btn") element.textContent = "Refresh";
    document.body.appendChild(element);
    elements[id] = element;
  }
  return elements;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const pause = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const request = (overrides = {}) => ({
  id: "request-1",
  vehicle_id: "550e8400-e29b-41d4-a716-446655440000",
  plate_number: "WP ABC-1234",
  requester_id: "user-1",
  requester_name: "Test User",
  owner_id: "owner-1",
  status: "pending",
  expires_at: "2099-01-01T00:00:00Z",
  created_at: "2026-12-15T00:00:00Z",
  ...overrides,
});

test("overlapping loads render only the latest response and restore refresh button state", async () => {
  const { document, window } = installDomMock("/my-requests.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  const els = mountPage(document);
  const initial = deferred();
  const refresh = deferred();
  let calls = 0;
  const initPromise = initMyRequestsPage({
    auth: async () => PUBLIC_USER,
    api: { get: () => (++calls === 1 ? initial.promise : refresh.promise) },
  });
  await pause(0);
  els["refresh-btn"].click();
  assert.equal(els["refresh-btn"].disabled, true);
  refresh.resolve([request({ id: "latest", plate_number: "LATEST-1", created_at: "2026-12-16T00:00:00Z" })]);
  await pause();
  assert.equal(els["refresh-btn"].disabled, false);
  assert.match(els["requests-state"].textContent, /LATEST-1/);
  initial.resolve([request({ id: "stale", plate_number: "STALE-1", created_at: "2026-12-14T00:00:00Z" })]);
  await initPromise;
  assert.match(els["requests-state"].textContent, /LATEST-1/);
  assert.doesNotMatch(els["requests-state"].textContent, /STALE-1/);
});

test("refresh button is restored after a failed load", async () => {
  const { document, window } = installDomMock("/my-requests.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  const els = mountPage(document);
  let calls = 0;
  await initMyRequestsPage({
    auth: async (roles) => {
      assert.deepEqual(roles, ["public_user", "vehicle_owner"]);
      return PUBLIC_USER;
    },
    api: { get: async () => {
      calls += 1;
      if (calls === 1) return [request()];
      throw Object.assign(new Error("Network unavailable"), { status: 0 });
    } },
  });
  els["refresh-btn"].click();
  assert.equal(els["refresh-btn"].disabled, true);
  await pause();
  assert.equal(els["refresh-btn"].disabled, false);
  assert.equal(els["refresh-btn"].textContent, "Refresh");
});

test("empty state offers a vehicle search action", async () => {
  const { document, window } = installDomMock("/my-requests.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  const els = mountPage(document);
  await initMyRequestsPage({ auth: async () => PUBLIC_USER, api: { get: async () => [] } });
  const searchLink = els["requests-state"].querySelector("a");
  assert.ok(searchLink);
  assert.equal(searchLink.textContent, "Search a vehicle");
  assert.equal(searchLink.href, "index.html");
});

test("approved requests link to history and missing plates never reveal vehicle UUIDs", async () => {
  const { document, window } = installDomMock("/my-requests.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  const els = mountPage(document);
  await initMyRequestsPage({
    auth: async () => PUBLIC_USER,
    api: { get: async () => [
      request({ id: "pending-request", plate_number: "WP DEF-4567", created_at: "2026-12-15T00:00:00Z" }),
      request({ id: "approved-request", status: "approved", plate_number: "", created_at: "2026-12-16T00:00:00Z" }),
    ] },
  });
  const state = els["requests-state"];
  assert.match(state.textContent, /Vehicle plate unavailable/);
  assert.doesNotMatch(state.textContent, /550e8400-e29b-41d4-a716-446655440000/);
  const links = state.querySelectorAll("a");
  assert.deepEqual(links.map((link) => link.textContent), ["View history", "View vehicle"]);
  assert.match(links[0].href, /id=550e8400-e29b-41d4-a716-446655440000/);
  assert.match(links[1].href, /plate=WP\+DEF-4567/);
});

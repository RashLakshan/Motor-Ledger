import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { installDomMock } from "./domMock.mjs";
import {
  createOwnerDashboardController,
  effectiveRequestStatus,
  errorPresentation,
} from "../js/pages/ownerDashboard.js";

const OWNER = {
  id: "owner-1",
  role: "vehicle_owner",
  is_active: true,
  full_name: "Current Owner",
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function mountPage(document) {
  for (const id of [
    "navbar-root",
    "footer-root",
    "page-header",
    "access-state",
    "refresh-status",
    "vehicle-count",
    "request-count",
    "pending-count",
    "vehicles-state",
    "requests-state",
  ]) {
    const element = document.createElement("div");
    element.id = id;
    document.body.appendChild(element);
  }
}

function createUi(document) {
  return {
    createEl: (tag, className = "", text = "") => {
      const element = document.createElement(tag);
      element.className = className;
      if (text !== "") element.textContent = String(text);
      return element;
    },
    createStatusBadge: (status) => {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = String(status);
      return badge;
    },
    renderApiErrorState: () => {},
    renderFooter: () => {},
    renderNavbar: () => {},
    renderPageHeader: (target, options) => {
      target.textContent = options.title;
    },
    renderStateBox: (target, options) => {
      target.textContent = `${options.title} ${options.message || ""}`;
      target.dataset.state = options.state;
    },
  };
}

test("owner page role guard uses the backend vehicle_owner profile before owner API calls", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const authCalls = [];
  const apiCalls = [];
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async (roles, options) => {
      authCalls.push(roles);
      options.onForbidden({ status: 403, message: "Wrong role" });
      return null;
    },
    apiClient: { get: async (path) => apiCalls.push(path) },
    ...createUi(document),
  });

  await controller.refresh();
  await controller.initialize();
  assert.deepEqual(authCalls, [["vehicle_owner"]]);
  assert.deepEqual(apiCalls, []);
  assert.match(document.getElementById("access-state").textContent, /Access denied/);
});

test("owner queue uses request plate data and never renders requester UUIDs", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const paths = [];
  const patchCalls = [];
  const vehicle = {
    id: "vehicle-1",
    plate_number: "WP CAB-4821",
    make: "Toyota",
    model: "Aqua",
    year: 2021,
    reg_status: "active",
    vin_chassis: "sensitive-vin",
    engine_no: "sensitive-engine",
  };
  const incomingRequest = {
    id: "request-1",
    vehicle_id: "vehicle-1",
    requester_id: "requester-account-uuid",
    requester_name: "Nimal Perera",
    plate_number: "WP CAB-4821",
    owner_id: "owner-1",
    status: "pending",
    expires_at: "2000-01-01T00:00:00Z",
    created_at: "2026-12-14T10:00:00Z",
  };
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async (roles) => {
      assert.deepEqual(roles, ["vehicle_owner"]);
      return OWNER;
    },
    apiClient: {
      get: async (path) => {
        paths.push(path);
        if (path === "/vehicles/my-vehicles") return [vehicle];
        if (path === "/access-requests/incoming") return [incomingRequest];
        throw new Error("Unexpected request");
      },
      patch: async (...args) => patchCalls.push(args),
    },
    ...createUi(document),
  });

  await controller.initialize();

  assert.deepEqual(paths.sort(), ["/access-requests/incoming", "/vehicles/my-vehicles"]);
  assert.deepEqual(patchCalls, []);
  assert.match(document.getElementById("vehicles-state").textContent, /WP CAB-4821/);
  const requestText = document.getElementById("requests-state").textContent;
  assert.match(requestText, /WP CAB-4821/);
  assert.match(requestText, /Nimal Perera/);
  assert.doesNotMatch(requestText, /requester-account-uuid|Requester ID/);
  assert.match(requestText, /Expired/);
  assert.doesNotMatch(requestText, /sensitive-vin|sensitive-engine/);
  assert.match(document.getElementById("refresh-status").textContent, /Sri Lanka time/);
  // Expired requests must not show approve/reject actions
  assert.equal(document.getElementById("requests-state").querySelectorAll("button").length, 0);
  assert.equal(effectiveRequestStatus(incomingRequest, new Date("2026-12-15T00:00:00Z")), "expired");
  assert.equal(effectiveRequestStatus({ ...incomingRequest, status: "approved", expires_at: "2000-01-01T00:00:00Z" }), "expired");
});

test("403 is rendered as forbidden rather than an empty vehicle or request list", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        if (path === "/vehicles/my-vehicles") {
          const error = new Error("Forbidden");
          error.status = 403;
          throw error;
        }
        return [];
      },
    },
    ...createUi(document),
  });

  await controller.initialize();
  assert.ok(document.getElementById("vehicles-state").querySelector(".state-box-permission-denied"));
  assert.match(document.getElementById("vehicles-state").textContent, /Access denied/);
  assert.equal(document.getElementById("vehicles-state").querySelector(".state-box-empty"), null);
});

test("owner dashboard uses API decisions (no direct Supabase table access) and exposes approve/reject for pending requests", () => {
  const html = fs.readFileSync(new URL("../owner-dashboard.html", import.meta.url), "utf8");
  const js = fs.readFileSync(new URL("../js/pages/ownerDashboard.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /\.from\s*\(/);
  assert.match(js, /apiClient/);
  assert.match(js, /requireAuth/);
  assert.match(js, /\/access-requests\//);
  assert.match(js, /decision/);
  assert.match(html, /approve or reject/i);
});

test("pending incoming request renders approve/reject actions and PATCHes decision then refreshes", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const originalConfirm = window.confirm;
  window.confirm = () => true;
  const calls = [];
  let incoming = [{
    id: "request-2",
    vehicle_id: "vehicle-1",
    requester_id: "requester-account-uuid",
    owner_id: "owner-1",
    status: "pending",
    expires_at: "2099-01-01T00:00:00Z",
    created_at: "2026-12-14T10:00:00Z",
  }];
  const vehicle = { id: "vehicle-1", plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua", year: 2021, reg_status: "active" };
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        calls.push(["GET", path]);
        if (path === "/vehicles/my-vehicles") return [vehicle];
        if (path === "/access-requests/incoming") return incoming;
        throw new Error("Unexpected request");
      },
      patch: async (path, body) => {
        calls.push(["PATCH", path, body]);
        incoming = [{ ...incoming[0], status: "approved" }];
        return { ...incoming[0] };
      },
    },
    ...createUi(document),
  });

  await controller.initialize();
  const buttons = Array.from(document.getElementById("requests-state").querySelectorAll("button"));
  const approveBtn = buttons.find((b) => b.textContent === "Approve");
  const rejectBtn = buttons.find((b) => b.textContent === "Reject");
  assert.ok(approveBtn);
  assert.ok(rejectBtn);

  approveBtn.dispatchEvent({ type: "click", preventDefault() {}, target: approveBtn, currentTarget: approveBtn });
  // allow async handler to settle
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(calls.filter((c) => c[0] === "PATCH"), [["PATCH", "/access-requests/request-2", { decision: "approve" }]]);
  // refreshed after action
  const getCalls = calls.filter((c) => c[0] === "GET").map((c) => c[1]);
  assert.ok(getCalls.filter((p) => p === "/access-requests/incoming").length >= 2);
  window.confirm = originalConfirm;
});

test("incoming request uses its plate and requester name when the vehicle list fails", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const incomingRequest = {
    id: "request-with-plate", vehicle_id: "vehicle-missing", plate_number: "WP ABC-1234",
    requester_id: "private-requester-uuid", requester_name: "Amaya Silva", owner_id: "owner-1",
    status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-14T10:00:00Z",
  };
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        if (path === "/vehicles/my-vehicles") throw Object.assign(new Error("Unavailable"), { status: 503 });
        if (path === "/access-requests/incoming") return [incomingRequest];
      },
    },
    ...createUi(document),
  });
  await controller.initialize();
  const rendered = document.getElementById("requests-state").textContent;
  assert.match(rendered, /WP ABC-1234/);
  assert.match(rendered, /Amaya Silva/);
  assert.doesNotMatch(rendered, /private-requester-uuid|Requester ID/);
});

test("verified decision updates the row and counts before refresh, even when background refresh fails", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const originalConfirm = window.confirm;
  window.confirm = () => true;
  const incoming = {
    id: "decision-request", vehicle_id: "vehicle-1", plate_number: "WP CAB-4821",
    requester_id: "requester-id", requester_name: "Test Requester", owner_id: "owner-1",
    status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-14T10:00:00Z",
  };
  const approved = { ...incoming, status: "approved", expires_at: "2099-01-02T00:00:00Z" };
  const patchResult = deferred();
  const racingRequestRefresh = deferred();
  const getCounts = new Map();
  const toasts = [];
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        const count = (getCounts.get(path) || 0) + 1;
        getCounts.set(path, count);
        if (path === "/access-requests/incoming" && count === 2) return racingRequestRefresh.promise;
        if (count > 1) throw Object.assign(new Error("Refresh unavailable"), { status: 503 });
        return path === "/vehicles/my-vehicles" ? [{ id: "vehicle-1", plate_number: incoming.plate_number }] : [incoming];
      },
      patch: async () => patchResult.promise,
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
    ...createUi(document),
  });
  await controller.initialize();
  const buttons = document.getElementById("requests-state").querySelectorAll("button");
  buttons[0].click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await controller.refresh({ background: true });
  assert.equal(getCounts.get("/access-requests/incoming"), 1, "background refresh must skip the active decision");
  const alreadyRunningRefresh = controller.refresh();
  await new Promise((resolve) => setTimeout(resolve, 0));
  patchResult.resolve(approved);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(document.getElementById("pending-count").textContent, "0", "verified PATCH updates local counts immediately");
  racingRequestRefresh.resolve([incoming]);
  await alreadyRunningRefresh;
  await new Promise((resolve) => setTimeout(resolve, 30));
  const stateText = document.getElementById("requests-state").textContent;
  assert.match(stateText, /approved/i);
  assert.match(stateText, /Access ends/);
  assert.equal(document.getElementById("pending-count").textContent, "0");
  assert.equal(document.getElementById("request-count").textContent, "1");
  assert.ok(toasts.some((toast) => toast.kind === "success"));
  assert.match(document.getElementById("refresh-status").textContent, /could not be refreshed/i);
  window.confirm = originalConfirm;
});

test("mismatched decision response is an error, restores buttons, and refreshes the row", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const originalConfirm = window.confirm;
  window.confirm = () => true;
  const incoming = {
    id: "mismatch-request", vehicle_id: "vehicle-1", plate_number: "WP CAB-4821",
    requester_id: "requester-id", requester_name: "Test Requester", owner_id: "owner-1",
    status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-14T10:00:00Z",
  };
  let gets = 0;
  const toasts = [];
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        if (path === "/vehicles/my-vehicles") return [{ id: "vehicle-1", plate_number: incoming.plate_number }];
        gets += 1;
        return gets === 1 ? [incoming] : [{ ...incoming, status: "rejected" }];
      },
      patch: async () => ({ ...incoming, id: "wrong-id", status: "approved" }),
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
    ...createUi(document),
  });
  await controller.initialize();
  const buttons = document.getElementById("requests-state").querySelectorAll("button");
  buttons[0].click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(buttons[0].disabled, false);
  assert.equal(buttons[1].disabled, false);
  assert.ok(toasts.some((toast) => toast.kind === "error"));
  assert.equal(toasts.some((toast) => toast.kind === "success"), false);
  assert.match(document.getElementById("requests-state").textContent, /rejected/i);
  window.confirm = originalConfirm;
});

test("already-answered 400 shows the backend reason and refreshes current status", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  const originalConfirm = window.confirm;
  window.confirm = () => true;
  const incoming = {
    id: "answered-request", vehicle_id: "vehicle-1", plate_number: "WP CAB-4821",
    requester_id: "requester-id", requester_name: "Test Requester", owner_id: "owner-1",
    status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-14T10:00:00Z",
  };
  let gets = 0;
  const toasts = [];
  const detail = "Cannot respond to a request with status 'expired'";
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        if (path === "/vehicles/my-vehicles") return [];
        gets += 1;
        return gets === 1 ? [incoming] : [{ ...incoming, status: "expired" }];
      },
      patch: async () => { throw Object.assign(new Error(detail), { status: 400 }); },
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
    ...createUi(document),
  });
  await controller.initialize();
  document.getElementById("requests-state").querySelector("button").click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(toasts.some((toast) => toast.kind === "error" && toast.message === detail));
  assert.match(document.getElementById("requests-state").textContent, /expired/i);
  assert.ok(gets >= 2);
  window.confirm = originalConfirm;
});

test("refresh failures preserve already-loaded tables and matching counts", async () => {
  const { document } = installDomMock("/owner-dashboard.html");
  mountPage(document);
  let shouldFail = false;
  const request = {
    id: "stable-request", vehicle_id: "vehicle-1", plate_number: "WP CAB-4821",
    requester_id: "requester-id", requester_name: "Test Requester", owner_id: "owner-1",
    status: "pending", expires_at: "2099-01-01T00:00:00Z", created_at: "2026-12-14T10:00:00Z",
  };
  const controller = createOwnerDashboardController({
    document,
    requireAuth: async () => OWNER,
    apiClient: {
      get: async (path) => {
        if (shouldFail) throw Object.assign(new Error("Unavailable"), { status: 503 });
        return path === "/vehicles/my-vehicles"
          ? [{ id: "vehicle-1", plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua", year: 2021, reg_status: "active" }]
          : [request];
      },
    },
    ...createUi(document),
  });
  await controller.initialize();
  const vehiclesTable = document.getElementById("vehicles-state").querySelector("table");
  const requestsTable = document.getElementById("requests-state").querySelector("table");
  shouldFail = true;
  await controller.refresh();
  assert.equal(document.getElementById("vehicles-state").querySelector("table"), vehiclesTable);
  assert.equal(document.getElementById("requests-state").querySelector("table"), requestsTable);
  assert.equal(document.getElementById("vehicle-count").textContent, "1");
  assert.equal(document.getElementById("request-count").textContent, "1");
  assert.equal(document.getElementById("pending-count").textContent, "1");
  assert.match(document.getElementById("refresh-status").textContent, /Vehicles could not be refreshed/);
  assert.match(document.getElementById("refresh-status").textContent, /Incoming requests could not be refreshed/);
});

test("owner errors distinguish session, forbidden, missing, conflict, validation, server, and network states safely", () => {
  const cases = [
    [401, "Your session has expired"],
    [403, "Access denied"],
    [404, "Owner information not found"],
    [409, "The information changed"],
    [422, "The request could not be processed"],
    [500, "The service is temporarily unavailable"],
    [0, "Connection problem"],
  ];
  for (const [status, title] of cases) {
    const result = errorPresentation({ status, message: "Sensitive account detail must not be shown" });
    assert.equal(result.title, title);
    assert.doesNotMatch(result.message, /Sensitive account detail/);
  }
});

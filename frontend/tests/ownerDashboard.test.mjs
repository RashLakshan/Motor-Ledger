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

test("owner queue uses authenticated owner endpoints and displays joined plate and requester ID read-only for expired requests", async () => {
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
  assert.match(requestText, /Requester ID: requester-account-uuid/);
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

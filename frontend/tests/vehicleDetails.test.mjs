import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { initVehicleDetailsPage } from "../js/pages/vehicleDetails.js";

const VEHICLE_ID = "123e4567-e89b-12d3-a456-426614174000";

function mountPage(search = `?id=${VEHICLE_ID}`) {
  const { document } = installDomMock("/vehicle-details.html", search);
  for (const id of [
    "navbar-root", "footer-root", "page-header", "page-state", "vehicle-summary",
    "access-state", "access-actions", "history-tabs", "ownership-state", "accidents-state",
    "insurance-state", "services-state", "inspections-state",
  ]) {
    const element = document.createElement("div");
    element.id = id;
    document.body.appendChild(element);
  }
  return document;
}

async function loadAs({ role, ownedVehicles = [], requests = [], failPath = "", post, search, vehicleResponse, summaryError, ownershipRows = [] } = {}) {
  const document = mountPage(search);
  const calls = [];
  const vehicle = { id: VEHICLE_ID, plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua", year: 2021 };
  const api = {
    async get(path) {
      calls.push(path);
      if (path === failPath) throw Object.assign(new Error("Access check failed"), { status: 503 });
      if (path === "/vehicles/lookup") {
        if (summaryError) throw summaryError;
        return vehicleResponse || vehicle;
      }
      if (path === `/vehicles/${VEHICLE_ID}`) {
        if (summaryError) throw summaryError;
        return vehicleResponse || vehicle;
      }
      if (path === "/vehicles/my-vehicles") return ownedVehicles;
      if (path === "/access-requests/my-requests") return typeof requests === "function" ? requests() : requests;
      if (path === `/vehicles/${VEHICLE_ID}/ownership-history`) return ownershipRows;
      if ([
        `/accidents/vehicle/${VEHICLE_ID}`,
        `/insurances/vehicle/${VEHICLE_ID}`,
        `/service-records/vehicle/${VEHICLE_ID}`,
        `/inspections/vehicle/${VEHICLE_ID}`,
      ].includes(path)) return [];
      throw new Error(`Unexpected GET ${path}`);
    },
    async post(path, body) {
      calls.push(path);
      if (post) return post(path, body);
      return { vehicle_id: VEHICLE_ID, status: "pending" };
    },
  };
  await initVehicleDetailsPage({ api, auth: async () => ({ id: "user-1", role }) });
  return { document, calls, api };
}

function historyCalls(calls) {
  return calls.filter((path) => path.includes("history") || path.startsWith("/accidents/") || path.startsWith("/insurances/") || path.startsWith("/service-records/") || path.startsWith("/inspections/"));
}

function requestButton(document) {
  return document.getElementById("access-actions").querySelector("button");
}

test("non-owning vehicle owner can request access and makes no history calls", async () => {
  const { document, calls } = await loadAs({ role: "vehicle_owner" });
  assert.equal(requestButton(document)?.textContent, "Request history access");
  assert.deepEqual(historyCalls(calls), []);
  for (const id of ["ownership-state", "accidents-state", "insurance-state", "services-state", "inspections-state"]) {
    assert.match(document.getElementById(id).textContent, /History unavailable/);
  }
});

test("current owner sees owner state, no request button, and all five sections load", async () => {
  const { document, calls } = await loadAs({ role: "vehicle_owner", ownedVehicles: [{ id: VEHICLE_ID }] });
  assert.match(document.getElementById("access-state").textContent, /You own this vehicle/);
  assert.equal(requestButton(document), null);
  assert.equal(historyCalls(calls).length, 5);
});

test("public user with no request gets a request button and locked history", async () => {
  const { document, calls } = await loadAs({ role: "public_user" });
  assert.equal(requestButton(document)?.textContent, "Request history access");
  assert.deepEqual(historyCalls(calls), []);
});

test("pending request shows expiry and does not load history", async () => {
  const { document, calls } = await loadAs({
    role: "public_user",
    requests: [{ vehicle_id: VEHICLE_ID, status: "pending", expires_at: "2099-01-01T00:00:00Z" }],
  });
  assert.match(document.getElementById("access-state").textContent, /pending owner approval/i);
  assert.match(document.getElementById("access-state").textContent, /Request expires/);
  assert.equal(requestButton(document), null);
  assert.deepEqual(historyCalls(calls), []);
});

test("non-owning vehicle owner with a pending request cannot submit a duplicate", async () => {
  const { document, calls } = await loadAs({
    role: "vehicle_owner",
    requests: [{ vehicle_id: VEHICLE_ID, status: "pending", expires_at: "2099-01-01T00:00:00Z" }],
  });
  assert.match(document.getElementById("access-state").textContent, /pending owner approval/i);
  assert.equal(requestButton(document), null);
  assert.deepEqual(historyCalls(calls), []);
});

test("approved requester loads all five history sections", async () => {
  const { document, calls } = await loadAs({
    role: "public_user",
    requests: [{ vehicle_id: VEHICLE_ID, status: "approved", expires_at: "2099-01-01T00:00:00Z" }],
  });
  assert.match(document.getElementById("access-state").textContent, /approved/);
  assert.match(document.getElementById("access-state").textContent, /Access ends/);
  assert.equal(requestButton(document), null);
  assert.equal(historyCalls(calls).length, 5);
});

test("expired approved and rejected requests can be requested again without history calls", async (t) => {
  for (const request of [
    { status: "approved", expires_at: "2000-01-01T00:00:00Z" },
    { status: "rejected", expires_at: "2099-01-01T00:00:00Z" },
  ]) {
    await t.test(request.status, async () => {
      const { document, calls } = await loadAs({ role: "public_user", requests: [{ vehicle_id: VEHICLE_ID, ...request }] });
      assert.equal(requestButton(document)?.textContent, "Request access again");
      assert.deepEqual(historyCalls(calls), []);
    });
  }
});

test("role-specific access loads only the permitted sections", async (t) => {
  const cases = [
    ["insurance_provider", [`/insurances/vehicle/${VEHICLE_ID}`]],
    ["inspection_provider", [`/inspections/vehicle/${VEHICLE_ID}`]],
    ["service_provider", [`/service-records/vehicle/${VEHICLE_ID}`]],
    ["police_officer", [`/vehicles/${VEHICLE_ID}/ownership-history`, `/accidents/vehicle/${VEHICLE_ID}`]],
    ["dmt_admin", [`/vehicles/${VEHICLE_ID}/ownership-history`]],
  ];
  for (const [role, expected] of cases) {
    await t.test(role, async () => {
      const { document, calls } = await loadAs({ role });
      assert.deepEqual(historyCalls(calls).sort(), expected.sort());
      assert.equal(requestButton(document), null);
      assert.match(document.getElementById("access-state").textContent, /directly view/);
    });
  }
});

test("failed ownership or request lookup shows retry and makes no history calls", async (t) => {
  for (const [role, failPath] of [["vehicle_owner", "/vehicles/my-vehicles"], ["public_user", "/access-requests/my-requests"]]) {
    await t.test(failPath, async () => {
      const { document, calls } = await loadAs({ role, failPath });
      assert.match(document.getElementById("access-state").textContent, /Access check failed/);
      assert.equal(document.getElementById("access-state").querySelector("button")?.textContent, "Try again");
      assert.equal(requestButton(document), null);
      assert.deepEqual(historyCalls(calls), []);
    });
  }
});

test("a successful request refreshes status and leaves history locked while pending", async () => {
  let submitted = false;
  const { document, calls } = await loadAs({
    role: "public_user",
    requests: () => submitted
      ? [{ vehicle_id: VEHICLE_ID, status: "pending", expires_at: "2099-01-01T00:00:00Z" }]
      : [],
    post: async () => { submitted = true; },
  });
  const btn = requestButton(document);
  await btn.listeners.get("click")[0]({ type: "click", target: btn });
  assert.equal(submitted, true);
  assert.deepEqual(historyCalls(calls), []);
  assert.match(document.getElementById("access-state").textContent, /pending owner approval/i);
  assert.equal(requestButton(document), null);
});

test("id and plate mismatch stops before access, history, or request calls", async () => {
  const { document, calls } = await loadAs({
    role: "public_user",
    search: `?id=${VEHICLE_ID}&plate=WP%20CAB-4821`,
    vehicleResponse: { id: "223e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Wrong", model: "Vehicle" },
  });
  assert.match(document.getElementById("vehicle-summary").textContent, /does not match/i);
  assert.equal(document.getElementById("vehicle-summary").querySelector("a")?.textContent, "Go to search");
  assert.deepEqual(calls, ["/vehicles/lookup"]);
});

test("returned plate mismatch shows recoverable summary failure", async () => {
  const { document, calls } = await loadAs({
    role: "public_user",
    search: `?id=${VEHICLE_ID}&plate=WP%20CAB-4821`,
    vehicleResponse: { id: VEHICLE_ID, plate_number: "XX OTHER-1", make: "Wrong", model: "Vehicle" },
  });
  assert.match(document.getElementById("vehicle-summary").textContent, /did not match the requested plate/i);
  assert.equal(document.getElementById("vehicle-summary").querySelector("button")?.textContent, "Try again");
  assert.deepEqual(calls, ["/vehicles/lookup"]);
});

test("id-only 403 explains the summary restriction and links to search without access checks", async () => {
  const { document, calls } = await loadAs({ role: "public_user", summaryError: Object.assign(new Error("denied"), { status: 403 }) });
  const summary = document.getElementById("vehicle-summary");
  assert.match(summary.textContent, /cannot show the vehicle summary for your account/i);
  assert.equal(summary.querySelector("a")?.textContent, "Go to search");
  assert.deepEqual(calls, [`/vehicles/${VEHICLE_ID}`]);
});

test("summary network failure offers retry and retry completes normal page flow", async () => {
  const document = mountPage();
  let fail = true;
  const calls = [];
  const api = {
    async get(path) {
      calls.push(path);
      if (path === `/vehicles/${VEHICLE_ID}` && fail) {
        fail = false;
        throw Object.assign(new Error("unavailable"), { status: 503 });
      }
      if (path === `/vehicles/${VEHICLE_ID}`) return { id: VEHICLE_ID, plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua" };
      if (path === "/access-requests/my-requests") return [];
      throw new Error(`Unexpected GET ${path}`);
    },
  };
  await initVehicleDetailsPage({ api, auth: async () => ({ role: "public_user" }) });
  const retry = document.getElementById("vehicle-summary").querySelector("button");
  assert.equal(retry?.textContent, "Try again");
  await retry.listeners.get("click")[0]({ type: "click", target: retry });
  assert.match(document.getElementById("vehicle-summary").textContent, /Toyota/);
  assert.ok(calls.includes("/access-requests/my-requests"));
});

test("ownership history masks NICs by viewer, while current owner and DMT see full value", async (t) => {
  const rows = [{ owner_nic: "198765432145", start_date: "2020-01-01", end_date: null }];
  for (const [role, ownedVehicles, expected] of [
    ["public_user", [], "19********45"],
    ["police_officer", [], "19********45"],
    ["vehicle_owner", [{ id: VEHICLE_ID }], "198765432145"],
    ["dmt_admin", [], "198765432145"],
  ]) {
    await t.test(role, async () => {
      const { document } = await loadAs({ role, ownedVehicles, requests: role === "public_user" ? [{ vehicle_id: VEHICLE_ID, status: "approved", expires_at: "2099-01-01T00:00:00Z" }] : [], ownershipRows: rows });
      assert.ok(document.getElementById("ownership-state").textContent.includes(expected));
    });
  }
});

test("mismatched request response is an error and access state is refreshed", async () => {
  let requestChecks = 0;
  const { document, calls } = await loadAs({
    role: "public_user",
    post: async () => ({ vehicle_id: "223e4567-e89b-12d3-a456-426614174000", status: "pending" }),
    requests: () => { requestChecks += 1; return []; },
  });
  const btn = requestButton(document);
  await btn.listeners.get("click")[0]({ type: "click", target: btn });
  assert.match(document.getElementById("toast-container").textContent, /could not be verified/i);
  assert.doesNotMatch(document.getElementById("toast-container").textContent, /Access request submitted/);
  assert.equal(requestChecks, 2);
  assert.equal(calls.filter((path) => path === "/access-requests/my-requests").length, 2);
});

test("duplicate request clicks send one POST", async () => {
  let resolvePost;
  let postCalls = 0;
  const { document } = await loadAs({
    role: "public_user",
    post: () => { postCalls += 1; return new Promise((resolve) => { resolvePost = resolve; }); },
  });
  const btn = requestButton(document);
  const click = btn.listeners.get("click")[0];
  click({ type: "click", target: btn });
  click({ type: "click", target: btn });
  assert.equal(postCalls, 1);
  resolvePost({ vehicle_id: VEHICLE_ID, status: "pending" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(postCalls, 1);
});

test("only the latest overlapping access refresh renders and loads history", async () => {
  const document = mountPage();
  const gates = [];
  let accessChecks = 0;
  const api = {
    async get(path) {
      if (path === "/access-requests/my-requests") {
        accessChecks += 1;
        if (accessChecks === 1) throw Object.assign(new Error("temporary failure"), { status: 503 });
        return await new Promise((resolve) => gates.push(resolve));
      }
      if (path.startsWith("/vehicles/") && path.endsWith("/ownership-history")) return [];
      if (path.startsWith("/accidents/") || path.startsWith("/insurances/") || path.startsWith("/service-records/") || path.startsWith("/inspections/")) return [];
      if (path === `/vehicles/${VEHICLE_ID}`) return { id: VEHICLE_ID, plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua" };
      throw new Error(`Unexpected GET ${path}`);
    },
  };
  await initVehicleDetailsPage({ api, auth: async () => ({ role: "public_user" }) });
  const retry = document.getElementById("access-state").querySelector("button");
  const trigger = retry.listeners.get("click")[0];
  trigger({ type: "click", target: retry });
  trigger({ type: "click", target: retry });
  assert.equal(gates.length, 2);
  gates[1]([{ vehicle_id: VEHICLE_ID, status: "approved", expires_at: "2099-01-01T00:00:00Z" }]);
  await new Promise((resolve) => setImmediate(resolve));
  gates[0]([]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(document.getElementById("access-state").textContent, /approved/i);
  assert.equal(document.getElementById("ownership-state").textContent.includes("History unavailable"), false);
});

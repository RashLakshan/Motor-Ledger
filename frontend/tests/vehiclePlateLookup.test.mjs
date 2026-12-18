import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { resolveVehicleByPlate, vehicleSummaryText } from "../js/pages/vehiclePlateLookup.js";
import { initInsuranceDashboardPage, insurancePolicyStatus } from "../js/pages/insurance-dashboard.js";
import { initInspectionDashboardPage, inspectionDateIsExpired } from "../js/pages/inspection-dashboard.js";

const VEHICLE_ID = "123e4567-e89b-12d3-a456-426614174000";
const VEHICLE = {
  id: VEHICLE_ID,
  plate_number: "WP CAB-4821",
  vehicle_type: "car",
  make: "Toyota",
  model: "Aqua",
  year: 2021,
  color: "White",
  fuel_type: "petrol",
  reg_status: "active",
  owner_nic: "must not be copied",
};

function control(document, parent, id, name, tag = "input") {
  const group = document.createElement("div");
  group.className = "form-group";
  const element = document.createElement(tag);
  element.id = id;
  element.name = name;
  element.setAttribute("name", name);
  element.setAttribute("aria-describedby", `${id}-error`);
  const error = document.createElement("p");
  error.id = `${id}-error`;
  error.className = "form-error hidden";
  group.append(element, error);
  parent.appendChild(group);
  return element;
}

function button(document, parent, id, label, type = "button") {
  const element = document.createElement("button");
  element.id = id;
  element.type = type;
  element.textContent = label;
  parent.appendChild(element);
  return element;
}

function mountDashboard(kind) {
  const { document } = installDomMock(`/${kind}-dashboard.html`);
  for (const id of ["navbar-root", "footer-root", "page-header", "page-state"]) {
    const element = document.createElement("div");
    element.id = id;
    document.body.appendChild(element);
  }

  const createId = kind === "insurance" ? "create-policy-form" : "create-inspection-form";
  const createForm = document.createElement("form");
  createForm.id = createId;
  createForm.className = "hidden";
  document.body.appendChild(createForm);
  control(document, createForm, "vehicle-plate", "plate_number");
  const find = button(document, createForm, "find-vehicle-btn", "Find vehicle");
  find.disabled = true;
  const createAlert = document.createElement("div");
  createAlert.id = "create-form-alert";
  createForm.appendChild(createAlert);
  const resolvedSummary = document.createElement("div");
  resolvedSummary.id = "resolved-vehicle-summary";
  resolvedSummary.className = "hidden";
  createForm.appendChild(resolvedSummary);

  if (kind === "insurance") {
    control(document, createForm, "policy-no", "policy_no");
    control(document, createForm, "coverage-type", "coverage_type", "select");
    control(document, createForm, "valid-from", "valid_from");
    control(document, createForm, "valid-to", "valid_to");
    control(document, createForm, "claim-notes", "claim_notes", "textarea");
  } else {
    control(document, createForm, "inspection-type", "inspection_type", "select");
    control(document, createForm, "inspection-date", "inspection_date");
    control(document, createForm, "result", "result", "select");
    control(document, createForm, "valid-until", "valid_until");
    control(document, createForm, "notes", "notes", "textarea");
  }
  const createButton = button(document, createForm, "create-submit-btn", "Create", "submit");
  createButton.disabled = true;
  createForm.reset = () => {
    for (const element of createForm.querySelectorAll("input,select,textarea")) element.value = "";
    for (const element of [
      document.getElementById("vehicle-plate"),
      document.getElementById(kind === "insurance" ? "policy-no" : "inspection-type"),
    ]) element.value = "";
  };

  const lookupForm = document.createElement("form");
  lookupForm.id = "vehicle-lookup-form";
  lookupForm.className = "hidden";
  document.body.appendChild(lookupForm);
  control(document, lookupForm, "lookup-vehicle-plate", "plate_number");
  const lookupButton = button(document, lookupForm, "lookup-submit-btn", kind === "insurance" ? "Load policies" : "Load inspections", "submit");
  lookupButton.disabled = true;
  const lookupSummary = document.createElement("div");
  lookupSummary.id = "lookup-vehicle-summary";
  lookupSummary.className = "hidden";
  lookupForm.appendChild(lookupSummary);
  const history = document.createElement("div");
  history.id = kind === "insurance" ? "vehicle-policies-state" : "vehicle-inspections-state";
  document.body.appendChild(history);

  const listState = document.createElement("div");
  listState.id = "my-policies-state";
  document.body.appendChild(listState);
  const refresh = button(document, document.body, kind === "insurance" ? "refresh-my-policies" : "refresh-vehicle-inspections", "Refresh");
  refresh.disabled = true;

  const modal = document.createElement("div");
  modal.id = kind === "insurance" ? "edit-policy-modal" : "edit-inspection-modal";
  modal.className = "hidden";
  document.body.appendChild(modal);
  const editForm = document.createElement("form");
  editForm.id = kind === "insurance" ? "edit-policy-form" : "edit-inspection-form";
  modal.appendChild(editForm);
  const editRecordId = document.createElement("input");
  editRecordId.id = "edit-record-id";
  editForm.appendChild(editRecordId);
  if (kind === "insurance") {
    control(document, editForm, "edit-policy-no", "policy_no");
    control(document, editForm, "edit-coverage-type", "coverage_type", "select");
    control(document, editForm, "edit-valid-from", "valid_from");
    control(document, editForm, "edit-valid-to", "valid_to");
    control(document, editForm, "edit-claim-notes", "claim_notes", "textarea");
  } else {
    control(document, editForm, "edit-inspection-type", "inspection_type", "select");
    control(document, editForm, "edit-inspection-date", "inspection_date");
    control(document, editForm, "edit-result", "result", "select");
    control(document, editForm, "edit-valid-until", "valid_until");
    control(document, editForm, "edit-notes", "notes", "textarea");
  }
  const editAlert = document.createElement("div");
  editAlert.id = "edit-form-alert";
  editForm.appendChild(editAlert);
  button(document, editForm, "edit-save-btn", "Save", "submit");
  button(document, modal, "edit-modal-close", "Close");
  button(document, modal, "edit-cancel-btn", "Cancel");

  return { document, createForm, lookupForm, createButton, find, history, resolvedSummary, lookupSummary };
}

async function setupDashboard(kind, overrides = {}) {
  const page = mountDashboard(kind);
  const calls = [];
  const api = {
    async get(path, options) {
      calls.push({ method: "GET", path, options });
      if (overrides.get) {
        const overridden = await overrides.get(path, options);
        if (overridden !== undefined) return overridden;
      }
      if (path === "/vehicles/lookup") {
        if (overrides.lookup) return overrides.lookup(options.params.plate_number);
        return VEHICLE;
      }
      if (path === "/insurances/my-insurances") return [];
      if (path.startsWith("/insurances/vehicle/") || path.startsWith("/inspections/vehicle/")) return [];
      throw new Error(`Unexpected GET ${path}`);
    },
    async post(path, payload) {
      calls.push({ method: "POST", path, payload });
      if (overrides.post) return overrides.post(path, payload);
      return { id: "record-1", vehicle_id: payload.vehicle_id };
    },
    async patch(path, payload) {
      calls.push({ method: "PATCH", path, payload });
      if (overrides.patch) return overrides.patch(path, payload);
      return { id: path.split("/").pop() };
    },
    async del(path) { calls.push({ method: "DELETE", path }); return null; },
  };
  const init = kind === "insurance" ? initInsuranceDashboardPage : initInspectionDashboardPage;
  await init({
    api,
    auth: async () => ({ id: "provider-1", role: `${kind}_provider` }),
    ...(overrides.confirm ? { confirm: overrides.confirm } : {}),
  });
  return { ...page, api, calls };
}

function invoke(element, eventName, event = {}) {
  const handler = element.listeners.get(eventName)?.[0];
  assert.ok(handler, `Missing ${eventName} handler on #${element.id}`);
  return handler({ preventDefault() {}, ...event });
}

function fillOtherFields(kind, document) {
  if (kind === "insurance") {
    document.getElementById("policy-no").value = "POL-2026-0001";
    document.getElementById("coverage-type").value = "comprehensive";
    document.getElementById("valid-from").value = "2026-01-01";
    document.getElementById("valid-to").value = "2027-01-01";
    document.getElementById("claim-notes").value = "notes";
  } else {
    document.getElementById("inspection-type").value = "regular";
    document.getElementById("inspection-date").value = "2026-01-01";
    document.getElementById("result").value = "passed";
    document.getElementById("valid-until").value = "2027-01-01";
    document.getElementById("notes").value = "notes";
  }
}

test("plate resolver normalizes, whitelists public data, and rejects invalid plates without a request", async () => {
  const calls = [];
  const resolved = await resolveVehicleByPlate({
    async get(...args) { calls.push(args); return VEHICLE; },
  }, " wp   cab-4821 ");
  assert.equal(resolved.plate, "WP CAB-4821");
  assert.equal(resolved.vehicle.id, VEHICLE_ID);
  assert.equal("owner_nic" in resolved.vehicle, false);
  assert.deepEqual(calls, [["/vehicles/lookup", { auth: false, params: { plate_number: "WP CAB-4821" } }]]);
  assert.match(vehicleSummaryText(resolved.vehicle), /WP CAB-4821 — Toyota Aqua \(2021\), White, Active/);

  await assert.rejects(resolveVehicleByPlate({ get() { throw new Error("must not run"); } }, " "), /registration plate/i);
  await assert.rejects(resolveVehicleByPlate({ get() { throw new Error("must not run"); } }, "A".repeat(21)), /registration plate/i);
  await assert.rejects(resolveVehicleByPlate({ async get() { return { ...VEHICLE, id: "not-a-uuid" }; } }, VEHICLE.plate_number), /invalid response/i);
});

for (const kind of ["insurance", "inspection"]) {
  test(`${kind}: Find resolves plate and create sends the resolved vehicle_id`, async () => {
    const page = await setupDashboard(kind);
    page.document.getElementById("vehicle-plate").value = "wp cab-4821";
    await invoke(page.find, "click");
    assert.equal(page.resolvedSummary.textContent, "WP CAB-4821 — Toyota Aqua (2021), White, Active");
    assert.equal(page.resolvedSummary.classList.contains("hidden"), false);
    fillOtherFields(kind, page.document);
    await invoke(page.createForm, "submit");
    const create = page.calls.find((call) => call.method === "POST");
    assert.equal(create.path, kind === "insurance" ? "/insurances" : "/inspections");
    assert.equal(create.payload.vehicle_id, VEHICLE_ID);
    if (kind === "insurance") {
      assert.deepEqual(create.payload, {
        vehicle_id: VEHICLE_ID,
        policy_no: "POL-2026-0001",
        coverage_type: "comprehensive",
        valid_from: "2026-01-01",
        valid_to: "2027-01-01",
        claim_notes: "notes",
      });
    } else {
      assert.deepEqual(create.payload, {
        vehicle_id: VEHICLE_ID,
        inspection_type: "regular",
        inspection_date: "2026-01-01",
        result: "passed",
        valid_until: "2027-01-01",
        notes: "notes",
      });
      assert.equal(page.document.getElementById("lookup-vehicle-plate").value, VEHICLE.plate_number);
      assert.equal(page.lookupSummary.textContent, "WP CAB-4821 — Toyota Aqua (2021), White, Active");
      assert.ok(page.calls.some((call) => call.path === `/inspections/vehicle/${VEHICLE_ID}`));
    }
  });

  test(`${kind}: create requires a current Find result and input edits invalidate it`, async () => {
    const page = await setupDashboard(kind);
    page.document.getElementById("vehicle-plate").value = "WP CAB-4821";
    fillOtherFields(kind, page.document);
    await invoke(page.createForm, "submit");
    assert.equal(page.calls.some((call) => call.method === "POST"), false);
    assert.match(page.document.getElementById("vehicle-plate-error").textContent, /Find and confirm/);

    await invoke(page.find, "click");
    page.document.getElementById("vehicle-plate").value = "WP CAB-9999";
    await invoke(page.document.getElementById("vehicle-plate"), "input");
    await invoke(page.createForm, "submit");
    assert.equal(page.calls.some((call) => call.method === "POST"), false);
    assert.equal(page.resolvedSummary.textContent, "");
  });

  test(`${kind}: invalid and unknown plates make no create or history calls`, async () => {
    const page = await setupDashboard(kind, {
      lookup: async () => { throw Object.assign(new Error("not found"), { status: 404 }); },
    });
    const input = page.document.getElementById("vehicle-plate");
    input.value = "A".repeat(21);
    await invoke(page.find, "click");
    assert.match(page.document.getElementById("vehicle-plate-error").textContent, /1 to 20/);
    input.value = "";
    await invoke(page.find, "click");
    assert.match(page.document.getElementById("vehicle-plate-error").textContent, /1 to 20/);
    assert.equal(page.calls.some((call) => call.path === "/vehicles/lookup"), false);

    input.value = "WP CAB-4821";
    await invoke(page.find, "click");
    assert.match(page.document.getElementById("vehicle-plate-error").textContent, /No vehicle found/);
    assert.equal(page.resolvedSummary.textContent, "");
    fillOtherFields(kind, page.document);
    await invoke(page.createForm, "submit");
    assert.equal(page.calls.some((call) => call.method === "POST"), false);

    const lookupInput = page.document.getElementById("lookup-vehicle-plate");
    lookupInput.value = "WP CAB-4821";
    await invoke(page.lookupForm, "submit");
    assert.match(page.document.getElementById("lookup-vehicle-plate-error").textContent, /No vehicle found/);
    assert.equal(page.calls.some((call) => call.path.startsWith(kind === "insurance" ? "/insurances/vehicle/" : "/inspections/vehicle/")), false);
  });

  test(`${kind}: history lookup resolves a plate before loading by vehicle id`, async () => {
    const page = await setupDashboard(kind);
    page.document.getElementById("lookup-vehicle-plate").value = "WP CAB-4821";
    await invoke(page.lookupForm, "submit");
    assert.equal(page.lookupSummary.textContent, "WP CAB-4821 — Toyota Aqua (2021), White, Active");
    assert.ok(page.calls.some((call) => call.path === `/vehicles/lookup`));
    assert.ok(page.calls.some((call) => call.path === `${kind === "insurance" ? "/insurances" : "/inspections"}/vehicle/${VEHICLE_ID}`));
  });
}

for (const kind of ["insurance", "inspection"]) {
  test(`${kind}: Enter in the create plate field starts Find without submitting`, async () => {
    const page = await setupDashboard(kind);
    page.document.getElementById("vehicle-plate").value = "WP CAB-4821";
    await invoke(page.document.getElementById("vehicle-plate"), "keydown", { key: "Enter" });
    assert.equal(page.resolvedSummary.textContent, "WP CAB-4821 — Toyota Aqua (2021), White, Active");
    assert.equal(page.calls.some((call) => call.method === "POST"), false);
  });

  test(`${kind}: forms remain hidden when auth does not return an allowed provider`, async () => {
    const page = mountDashboard(kind);
    const calls = [];
    const authRoles = [];
    const init = kind === "insurance" ? initInsuranceDashboardPage : initInspectionDashboardPage;
    await init({
      api: { async get(path) { calls.push(path); return []; } },
      auth: async (roles) => { authRoles.push(roles); return null; },
    });
    assert.deepEqual(authRoles, [[`${kind}_provider`]]);
    assert.equal(page.createForm.classList.contains("hidden"), true);
    assert.equal(page.find.disabled, true);
    assert.deepEqual(calls, []);
  });
}

test("stale Find response is ignored after the plate changes", async () => {
  let resolveLookup;
  const page = await setupDashboard("insurance", {
    lookup: () => new Promise((resolve) => { resolveLookup = resolve; }),
  });
  const input = page.document.getElementById("vehicle-plate");
  input.value = "WP CAB-4821";
  const pending = invoke(page.find, "click");
  input.value = "WP CAB-9999";
  await invoke(input, "input");
  resolveLookup(VEHICLE);
  await pending;
  assert.equal(page.resolvedSummary.textContent, "");
  assert.equal(page.resolvedSummary.classList.contains("hidden"), true);
});

const POLICY_RECORD = {
  id: "policy-record-1",
  vehicle_id: VEHICLE_ID,
  policy_no: "POL-2026-0001",
  coverage_type: "comprehensive",
  valid_from: "2026-01-01",
  valid_to: "2027-01-01",
  claim_notes: "Policy note",
  created_by: "provider-1",
};

const INSPECTION_RECORD = {
  id: "inspection-record-1",
  vehicle_id: VEHICLE_ID,
  inspection_type: "regular",
  inspection_date: "2026-01-01",
  result: "failed",
  valid_until: "2000-01-01",
  notes: "Inspection note",
  created_by: "provider-1",
};

async function loadHistory(page, kind) {
  page.document.getElementById("lookup-vehicle-plate").value = VEHICLE.plate_number;
  await invoke(page.lookupForm, "submit");
  assert.equal(page.history.querySelector("table") !== null, true, `${kind} table should load`);
}

test("insurance tables omit vehicle UUIDs and classify calendar-date boundaries", async () => {
  assert.equal(insurancePolicyStatus({ valid_from: "2026-04-09", valid_to: "2026-04-11" }, "2026-04-10"), "Active");
  assert.equal(insurancePolicyStatus({ valid_from: "2026-04-10", valid_to: "2026-04-10" }, "2026-04-10"), "Active");
  assert.equal(insurancePolicyStatus({ valid_from: "2026-04-09", valid_to: "2026-04-09" }, "2026-04-10"), "Expired");
  assert.equal(insurancePolicyStatus({ valid_from: "2026-04-11", valid_to: "2026-04-12" }, "2026-04-10"), "Upcoming");

  const page = await setupDashboard("insurance", {
    get: (path) => path === "/insurances/my-insurances" ? [POLICY_RECORD] : undefined,
  });
  assert.doesNotMatch(page.document.getElementById("my-policies-state").textContent, new RegExp(VEHICLE_ID));
  assert.doesNotMatch(page.document.getElementById("my-policies-state").textContent, /Vehicle ID/);
  const cells = page.document.getElementById("my-policies-state").querySelector("tbody").querySelector("tr").querySelectorAll("td");
  const statusCell = cells.find((cell) => cell.getAttribute("data-label") === "Status");
  assert.equal(statusCell.textContent, "Active");
  assert.equal(statusCell.querySelector(".badge").classList.contains("badge-success"), true);
});

test("inspection table shows plate caption, result badge, and expired validity", async () => {
  assert.equal(inspectionDateIsExpired("2026-04-09", "2026-04-10"), true);
  assert.equal(inspectionDateIsExpired("2026-04-10", "2026-04-10"), false);
  assert.equal(inspectionDateIsExpired("2026-04-11", "2026-04-10"), false);
  const page = await setupDashboard("inspection", {
    get: (path) => path.startsWith("/inspections/vehicle/") ? [INSPECTION_RECORD] : undefined,
  });
  await loadHistory(page, "inspection");
  assert.doesNotMatch(page.history.textContent, new RegExp(VEHICLE_ID));
  assert.doesNotMatch(page.history.textContent, /Vehicle ID/);
  assert.equal(page.history.querySelector("caption").textContent, "Inspection history for WP CAB-4821");
  const cells = page.history.querySelector("tbody").querySelector("tr").querySelectorAll("td");
  const resultCell = cells.find((cell) => cell.getAttribute("data-label") === "Result");
  assert.equal(resultCell.querySelector(".badge").textContent, "Failed");
  assert.equal(resultCell.querySelector(".badge").classList.contains("badge-danger"), true);
  const validityCell = cells.find((cell) => cell.getAttribute("data-label") === "Valid until");
  assert.match(validityCell.textContent, /expired/);
});

test("refresh failures keep each loaded provider table and skip loading placeholders", async () => {
  let policyReads = 0;
  const insurance = await setupDashboard("insurance", {
    get: (path) => {
      if (path !== "/insurances/my-insurances") return undefined;
      policyReads += 1;
      if (policyReads > 1) throw new Error("refresh unavailable");
      return [POLICY_RECORD];
    },
  });
  await invoke(insurance.document.getElementById("refresh-my-policies"), "click");
  const policyState = insurance.document.getElementById("my-policies-state");
  assert.ok(policyState.querySelector("table"));
  assert.equal(policyState.querySelector(".state-box-loading"), null);
  assert.match(insurance.document.querySelector(".toast").textContent, /could not be refreshed/i);

  let inspectionReads = 0;
  const inspection = await setupDashboard("inspection", {
    get: (path) => {
      if (!path.startsWith("/inspections/vehicle/")) return undefined;
      inspectionReads += 1;
      if (inspectionReads > 1) throw new Error("refresh unavailable");
      return [INSPECTION_RECORD];
    },
  });
  await loadHistory(inspection, "inspection");
  await invoke(inspection.document.getElementById("refresh-vehicle-inspections"), "click");
  assert.ok(inspection.history.querySelector("table"));
  assert.equal(inspection.history.querySelector(".state-box-loading"), null);
  assert.match(inspection.document.querySelector(".toast").textContent, /could not be refreshed/i);
});

test("unverified create and mismatched edit responses show errors and refresh true state", async () => {
  for (const kind of ["insurance", "inspection"]) {
    const record = kind === "insurance" ? POLICY_RECORD : INSPECTION_RECORD;
    const listedPath = kind === "insurance" ? "/insurances/my-insurances" : `/inspections/vehicle/${VEHICLE_ID}`;
    let listReads = 0;
    const page = await setupDashboard(kind, {
      get: (path) => {
        if (path !== listedPath) return undefined;
        listReads += 1;
        return [record];
      },
      post: async (_path, payload) => ({ id: "created-record", vehicle_id: `${payload.vehicle_id}-mismatch` }),
      patch: async () => ({ id: "different-record-id" }),
    });
    if (kind === "inspection") await loadHistory(page, kind);
    page.document.getElementById("vehicle-plate").value = VEHICLE.plate_number;
    await invoke(page.find, "click");
    fillOtherFields(kind, page.document);
    await invoke(page.createForm, "submit");
    const createAlert = page.document.getElementById("create-form-alert");
    assert.match(createAlert.textContent, /did not confirm|temporarily unavailable/i);
    assert.equal(page.document.querySelectorAll(".toast").some((toast) => /created/i.test(toast.textContent)), false);
    assert.ok(listReads >= 2, `${kind} should refresh after an unverified create`);

    const editButton = page.history.querySelectorAll("button").find((candidate) => candidate.textContent === "Edit")
      || page.document.getElementById("my-policies-state").querySelectorAll("button").find((candidate) => candidate.textContent === "Edit");
    await invoke(editButton, "click");
    if (kind === "insurance") {
      page.document.getElementById("edit-policy-no").value = record.policy_no;
      page.document.getElementById("edit-coverage-type").value = record.coverage_type;
      page.document.getElementById("edit-valid-from").value = record.valid_from;
      page.document.getElementById("edit-valid-to").value = record.valid_to;
    } else {
      page.document.getElementById("edit-inspection-type").value = record.inspection_type;
      page.document.getElementById("edit-inspection-date").value = record.inspection_date;
      page.document.getElementById("edit-result").value = record.result;
      page.document.getElementById("edit-valid-until").value = "2027-01-01";
    }
    await invoke(page.document.getElementById(kind === "insurance" ? "edit-policy-form" : "edit-inspection-form"), "submit");
    assert.match(page.document.getElementById("edit-form-alert").textContent, /did not confirm|temporarily unavailable/i);
    assert.ok(listReads >= 3, `${kind} should refresh after an unverified edit`);
  }
});

test("delete confirmation is injectable, names the record, and cancellation makes no DELETE call", async () => {
  for (const kind of ["insurance", "inspection"]) {
    const record = kind === "insurance" ? POLICY_RECORD : INSPECTION_RECORD;
    let confirmation = null;
    const page = await setupDashboard(kind, {
      get: (path) => path === "/insurances/my-insurances" || path.startsWith("/inspections/vehicle/") ? [record] : undefined,
      confirm: async (options) => { confirmation = options; return false; },
    });
    if (kind === "inspection") await loadHistory(page, kind);
    const tableRoot = kind === "insurance" ? page.document.getElementById("my-policies-state") : page.history;
    const deleteButton = tableRoot.querySelectorAll("button").find((candidate) => candidate.textContent === "Delete");
    await invoke(deleteButton, "click");
    assert.ok(confirmation);
    assert.match(confirmation.title, kind === "insurance" ? /POL-2026-0001/ : /Regular/);
    assert.match(confirmation.message, /cannot be undone/i);
    assert.equal(confirmation.confirmLabel, "Delete");
    assert.equal(confirmation.variant, "danger");
    assert.equal(page.calls.some((call) => call.method === "DELETE"), false);
  }
});

test("duplicate create submits issue one request", async () => {
  for (const kind of ["insurance", "inspection"]) {
    let releasePost;
    const page = await setupDashboard(kind, {
      post: () => new Promise((resolve) => { releasePost = resolve; }),
    });
    page.document.getElementById("vehicle-plate").value = VEHICLE.plate_number;
    await invoke(page.find, "click");
    fillOtherFields(kind, page.document);
    const firstSubmit = invoke(page.createForm, "submit");
    const secondSubmit = invoke(page.createForm, "submit");
    const createPath = kind === "insurance" ? "/insurances" : "/inspections";
    assert.equal(page.calls.filter((call) => call.method === "POST" && call.path === createPath).length, 1);
    releasePost({ id: "record-1", vehicle_id: VEHICLE_ID });
    await Promise.all([firstSubmit, secondSubmit]);
  }
});

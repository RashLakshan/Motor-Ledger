import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { resolveVehicleByPlate, vehicleSummaryText } from "../js/pages/vehiclePlateLookup.js";
import { initInsuranceDashboardPage } from "../js/pages/insurance-dashboard.js";
import { initInspectionDashboardPage } from "../js/pages/inspection-dashboard.js";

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

  return { document, createForm, lookupForm, createButton, find, history, resolvedSummary, lookupSummary };
}

async function setupDashboard(kind, overrides = {}) {
  const page = mountDashboard(kind);
  const calls = [];
  const api = {
    async get(path, options) {
      calls.push({ method: "GET", path, options });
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
      return {};
    },
    async patch(path, payload) { calls.push({ method: "PATCH", path, payload }); return {}; },
    async del(path) { calls.push({ method: "DELETE", path }); return {}; },
  };
  const init = kind === "insurance" ? initInsuranceDashboardPage : initInspectionDashboardPage;
  await init({ api, auth: async () => ({ id: "provider-1", role: `${kind}_provider` }) });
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

import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";
import { initServiceDashboardPage } from "../js/pages/serviceDashboard.js";

const VEHICLE_ID = "123e4567-e89b-12d3-a456-426614174000";
const VEHICLE = { id: VEHICLE_ID, plate_number: "WP CAB-4821", make: "Toyota", model: "Aqua", year: 2021, color: "White", reg_status: "active" };
const USER = { id: "provider-1", role: "service_provider" };

function add(document, parent, tag, id, name = "") {
  const element = document.createElement(tag);
  element.id = id;
  if (name) { element.name = name; element.setAttribute("name", name); }
  parent.appendChild(element);
  return element;
}

function mount() {
  const { document } = installDomMock("/service-dashboard.html");
  for (const id of ["navbar-root", "footer-root", "page-header", "page-state", "my-records-state", "vehicle-records-state"]) {
    add(document, document.body, "div", id);
  }
  const create = add(document, document.body, "form", "create-record-form");
  create.className = "hidden";
  for (const [id, name, tag] of [["vehicle-plate", "plate_number", "input"], ["service-date", "service_date", "input"], ["mileage", "mileage", "input"], ["description", "description", "textarea"]]) {
    const group = add(document, create, "div", `${id}-group`);
    group.className = "form-group";
    const field = add(document, group, tag, id, name);
    const error = add(document, group, "p", `${id}-error`);
    error.className = "form-error hidden";
    if (id === "service-date") field.value = "2026-12-01";
    if (id === "description") field.value = "Oil and filter change";
  }
  add(document, create, "button", "find-vehicle-btn").type = "button";
  add(document, create, "div", "resolved-vehicle-summary");
  add(document, create, "div", "create-form-alert");
  const createSubmit = add(document, create, "button", "create-submit-btn");
  createSubmit.type = "submit";
  create.reset = () => {
    for (const id of ["vehicle-plate", "service-date", "mileage", "description"]) document.getElementById(id).value = "";
  };
  const lookup = add(document, document.body, "form", "vehicle-lookup-form");
  lookup.className = "hidden";
  const lookupGroup = add(document, lookup, "div", "lookup-vehicle-group");
  lookupGroup.className = "form-group";
  add(document, lookupGroup, "input", "lookup-vehicle-plate", "plate_number");
  const lookupError = add(document, lookupGroup, "p", "lookup-vehicle-plate-error");
  lookupError.className = "form-error hidden";
  const lookupSubmit = add(document, lookup, "button", "lookup-submit-btn");
  lookupSubmit.type = "submit";
  add(document, document.body, "div", "lookup-vehicle-summary");
  add(document, document.body, "button", "refresh-my-records");
  const modal = add(document, document.body, "div", "edit-record-modal");
  modal.className = "hidden";
  const editForm = add(document, modal, "form", "edit-record-form");
  add(document, editForm, "input", "edit-record-id");
  for (const [id, name, tag] of [["edit-service-date", "service_date", "input"], ["edit-mileage", "mileage", "input"], ["edit-description", "description", "textarea"]]) {
    add(document, editForm, tag, id, name);
  }
  add(document, editForm, "div", "edit-form-alert");
  add(document, editForm, "button", "edit-save-btn").type = "submit";
  add(document, modal, "button", "edit-modal-close");
  add(document, modal, "button", "edit-cancel-btn");
  return { document, create, lookup, createSubmit };
}

async function setup(overrides = {}) {
  const page = mount();
  const calls = [];
  const api = {
    async get(path, options) {
      calls.push({ method: "GET", path, options });
      if (path === "/vehicles/lookup") {
        if (overrides.lookup) return overrides.lookup(options.params.plate_number);
        return VEHICLE;
      }
      if (overrides.get) {
        const value = await overrides.get(path);
        if (value !== undefined) return value;
      }
      if (path === "/service-records/my-records") return [];
      if (path.startsWith("/service-records/vehicle/")) return [];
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
    async del(path) {
      calls.push({ method: "DELETE", path });
      return overrides.del ? overrides.del(path) : null;
    },
  };
  await initServiceDashboardPage({ api, auth: overrides.auth || (async () => USER), confirm: overrides.confirm || (async () => true) });
  return { ...page, calls, api };
}

function invoke(element, eventName, event = {}) {
  const handler = element.listeners.get(eventName)?.[0];
  assert.ok(handler, `Missing ${eventName} handler on #${element.id}`);
  return handler({ preventDefault() {}, ...event });
}

function fillCreate(page) {
  page.document.getElementById("vehicle-plate").value = VEHICLE.plate_number;
  page.document.getElementById("service-date").value = "2026-12-01";
  page.document.getElementById("mileage").value = "12000";
  page.document.getElementById("description").value = "Oil and filter change";
}

test("create flow resolves a plate, shows its summary, then posts the resolved vehicle_id", async () => {
  const page = await setup();
  fillCreate(page);
  await invoke(page.document.getElementById("find-vehicle-btn"), "click");
  assert.match(page.document.getElementById("resolved-vehicle-summary").textContent, /WP CAB-4821.*Toyota Aqua/);
  await invoke(page.create, "submit");
  const post = page.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/service-records");
  assert.deepEqual(post.payload, { vehicle_id: VEHICLE_ID, service_date: "2026-12-01", mileage: 12000, description: "Oil and filter change" });
  assert.equal(page.document.querySelectorAll(".toast").some((toast) => /created/i.test(toast.textContent)), true);
});

test("unknown plate blocks create and editing the plate invalidates a resolved vehicle", async () => {
  const unknown = await setup({ lookup: async () => { throw Object.assign(new Error("missing"), { status: 404 }); } });
  fillCreate(unknown);
  await invoke(unknown.document.getElementById("find-vehicle-btn"), "click");
  assert.match(unknown.document.getElementById("vehicle-plate-error").textContent, /No vehicle found/i);
  await invoke(unknown.create, "submit");
  assert.equal(unknown.calls.some((call) => call.method === "POST"), false);
  assert.match(unknown.document.getElementById("create-form-alert").textContent, /Find and confirm/i);

  const changed = await setup();
  fillCreate(changed);
  await invoke(changed.document.getElementById("find-vehicle-btn"), "click");
  changed.document.getElementById("vehicle-plate").value = "WP CAB-9999";
  await invoke(changed.document.getElementById("vehicle-plate"), "input");
  await invoke(changed.create, "submit");
  assert.equal(changed.calls.some((call) => call.method === "POST"), false);
  assert.match(changed.document.getElementById("vehicle-plate-error").textContent, /Find and confirm/i);
});

test("history lookup resolves plate and captions the plate without rendering a vehicle UUID", async () => {
  const record = { id: "record-2", vehicle_id: VEHICLE_ID, service_date: "2026-11-15", mileage: 9000, description: "Repair", created_at: "2026-11-16T10:00:00Z", created_by: USER.id };
  const page = await setup({ get: (path) => path.startsWith("/service-records/vehicle/") ? [record] : undefined });
  page.document.getElementById("lookup-vehicle-plate").value = "wp cab-4821";
  await invoke(page.lookup, "submit");
  assert.match(page.document.getElementById("lookup-vehicle-summary").textContent, /WP CAB-4821/);
  assert.match(page.document.getElementById("vehicle-records-state").textContent, /Service records for WP CAB-4821/);
  assert.doesNotMatch(page.document.getElementById("vehicle-records-state").textContent, new RegExp(VEHICLE_ID));
  assert.ok(page.calls.some((call) => call.path === `/service-records/vehicle/${VEHICLE_ID}`));
});

test("refresh failure retains the last good table and does not replace it with loading", async () => {
  const record = { id: "record-3", vehicle_id: VEHICLE_ID, plate_number: VEHICLE.plate_number, service_date: "2026-11-15", mileage: 9000, description: "Repair", created_at: "2026-11-16T10:00:00Z", created_by: USER.id };
  let fail = false;
  const page = await setup({ get: (path) => {
    if (path !== "/service-records/my-records") return undefined;
    if (fail) throw new Error("Unavailable");
    return [record];
  } });
  const state = page.document.getElementById("my-records-state");
  const table = state.querySelector("table");
  assert.ok(table);
  assert.doesNotMatch(state.textContent, new RegExp(VEHICLE_ID));
  fail = true;
  await invoke(page.document.getElementById("refresh-my-records"), "click");
  assert.equal(state.querySelector("table"), table);
  assert.equal(state.querySelector(".state-box-loading"), null);
  assert.match(page.document.querySelector(".toast").textContent, /could not be refreshed/i);
});

test("unverified create response refreshes current state and never reports success", async () => {
  let reads = 0;
  const page = await setup({
    get: (path) => { if (path === "/service-records/my-records") { reads += 1; return []; } return undefined; },
    post: async () => ({ id: "created", vehicle_id: "wrong-vehicle" }),
  });
  fillCreate(page);
  await invoke(page.document.getElementById("find-vehicle-btn"), "click");
  await invoke(page.create, "submit");
  assert.equal(page.document.querySelectorAll(".toast").some((toast) => /created/i.test(toast.textContent)), false);
  assert.match(page.document.getElementById("create-form-alert").textContent, /did not confirm/i);
  assert.ok(reads >= 2);
});

test("mismatched edit response refreshes records and does not report success", async () => {
  const record = { id: "record-edit", vehicle_id: VEHICLE_ID, service_date: "2026-11-15", mileage: 9000, description: "Repair", created_at: "2026-11-16T10:00:00Z", created_by: USER.id };
  let reads = 0;
  const page = await setup({
    get: (path) => { if (path === "/service-records/my-records") { reads += 1; return [record]; } return undefined; },
    patch: async () => ({ id: "another-record", vehicle_id: VEHICLE_ID }),
  });
  const editButton = page.document.getElementById("my-records-state").querySelectorAll("button").find((button) => button.textContent === "Edit");
  await invoke(editButton, "click");
  page.document.getElementById("edit-service-date").value = "2026-11-15";
  page.document.getElementById("edit-mileage").value = "9001";
  page.document.getElementById("edit-description").value = "Updated repair";
  await invoke(page.document.getElementById("edit-record-form"), "submit");
  assert.match(page.document.getElementById("edit-form-alert").textContent, /did not confirm/i);
  assert.equal(page.document.querySelectorAll(".toast").some((toast) => /updated/i.test(toast.textContent)), false);
  assert.ok(reads >= 2);
});

test("delete dialog names the date and plate, cancellation skips DELETE, confirmation deletes", async () => {
  const record = { id: "record-4", vehicle_id: VEHICLE_ID, plate_number: VEHICLE.plate_number, service_date: "2026-11-15", mileage: 9000, description: "Repair", created_at: "2026-11-16T10:00:00Z", created_by: USER.id };
  let confirmation;
  let approve = false;
  const page = await setup({ get: (path) => path === "/service-records/my-records" ? [record] : undefined, confirm: async (options) => { confirmation = options; return approve; } });
  const delButton = page.document.getElementById("my-records-state").querySelectorAll("button").find((button) => button.textContent === "Delete");
  await invoke(delButton, "click");
  assert.match(confirmation.title, /2026|Nov/i);
  assert.match(confirmation.title, /WP CAB-4821/);
  assert.equal(page.calls.some((call) => call.method === "DELETE"), false);
  approve = true;
  await invoke(delButton, "click");
  assert.equal(page.calls.filter((call) => call.method === "DELETE").length, 1);
  assert.ok(page.document.querySelectorAll(".toast").some((toast) => /deleted/i.test(toast.textContent)));
});

test("duplicate create submissions issue one request", async () => {
  let release;
  const page = await setup({ post: () => new Promise((resolve) => { release = resolve; }) });
  fillCreate(page);
  await invoke(page.document.getElementById("find-vehicle-btn"), "click");
  const first = invoke(page.create, "submit");
  const second = invoke(page.create, "submit");
  assert.equal(page.calls.filter((call) => call.method === "POST").length, 1);
  release({ id: "record-5", vehicle_id: VEHICLE_ID });
  await Promise.all([first, second]);
});

test("forms remain hidden if authentication fails", async () => {
  const page = await setup({ auth: async () => null });
  assert.equal(page.create.classList.contains("hidden"), true);
  assert.equal(page.lookup.classList.contains("hidden"), true);
  assert.equal(page.calls.some((call) => call.path === "/service-records/my-records"), false);
});

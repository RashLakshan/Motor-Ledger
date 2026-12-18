import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";

function mount(search = "") {
  const { document, window } = installDomMock("/search.html", search);
  const nav = document.createElement("div"); nav.id = "navbar-root";
  const header = document.createElement("div"); header.id = "page-header-root";
  const heroMark = document.createElement("span"); heroMark.className = "search-hero-mark";
  const hero = document.createElement("section"); hero.className = "search-hero"; hero.appendChild(heroMark);
  const main = document.createElement("main"); main.id = "main-content";
  const form = document.createElement("form"); form.id = "plate-search-form";
  const input = document.createElement("input"); input.id = "plate-number";
  const error = document.createElement("p"); error.id = "plate-error"; error.className = "form-error hidden";
  const group = document.createElement("div"); group.className = "form-group"; group.append(input, error);
  const submit = document.createElement("button"); submit.id = "plate-search-submit"; submit.textContent = "Search vehicle"; form.append(group, submit);
  const result = document.createElement("section"); result.id = "lookup-result";
  const footer = document.createElement("div"); footer.id = "footer-root";
  main.append(header, hero, form, result); document.body.append(nav, main, footer);
  return { document, window, input, form, submit, result, footer };
}

async function page() { return import(`../js/pages/search.js?test=${Math.random()}`); }
const vehicle = (plate_number = "WP CAB-4821") => ({ id: "123e4567-e89b-12d3-a456-426614174000", plate_number, vehicle_type: "car", make: "Sample", model: "Vehicle", year: 2020, color: "Blue", fuel_type: "petrol", reg_status: "active", owner_nic: "PRIVATE-NIC", vin_chassis: "PRIVATE-VIN" });

test("signed-in requester sees only whitelisted summary and request-access action", async () => {
  const dom = mount(); const { initSearchPage } = await page();
  const controller = await initSearchPage({ auth: async () => ({ role: "public_user" }), api: { async get() { return vehicle(); } } });
  assert.ok(dom.result.querySelector(".search-state-empty"));
  assert.equal(dom.result.querySelectorAll(".search-example-chip").length, 3);
  assert.ok(dom.document.querySelector(".search-hero-shield"));
  dom.input.value = " wp   cab-4821 "; await controller.search();
  const card = dom.result.querySelector(".vehicle-result-card");
  assert.ok(card);
  assert.equal(card.querySelector(".vehicle-result-title").textContent, "Sample Vehicle");
  assert.equal(card.querySelector(".vehicle-result-plate").textContent, "WP CAB-4821");
  assert.ok(card.querySelector(".vehicle-result-header").querySelector(".vehicle-result-status"));
  assert.deepEqual(card.querySelector(".vehicle-result-details").querySelectorAll(".vehicle-result-detail").map((row) => row.textContent), [
    "Vehicle typeCar", "Year2020", "ColorBlue", "Fuel typePetrol",
  ]);
  assert.match(dom.result.textContent, /View vehicle and request access/);
  assert.ok(card.querySelector(".vehicle-result-cta").classList.contains("btn-primary"));
  assert.match(card.querySelector(".vehicle-result-access-copy").textContent, /owner must approve.*24 hours/i);
  assert.equal(dom.result.textContent.includes("PRIVATE"), false);
  assert.match(dom.result.querySelector(".vehicle-result-plate").textContent, /WP CAB-4821/);
  assert.match(dom.result.querySelector("a").href, /vehicle-details\.html\?id=.*plate=WP\+CAB-4821/);
});

test("sample plate chip fills the input and starts the existing search", async () => {
  const dom = mount(); const { initSearchPage } = await page(); let calls = 0;
  await initSearchPage({ auth: async () => ({ role: "vehicle_owner" }), api: { async get() { calls += 1; return vehicle(); } } });
  dom.result.querySelectorAll(".search-example-chip")[0].click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dom.input.value, "WP CAB-4821");
  assert.equal(calls, 1);
  assert.ok(dom.result.querySelector(".vehicle-result-card"));
  assert.match(dom.result.textContent, /View vehicle and request access/);
});

test("professional with a direct details permission gets a details link without request access", async () => {
  const dom = mount(); const { initSearchPage } = await page();
  const controller = await initSearchPage({ auth: async () => ({ role: "insurance_provider" }), api: { async get() { return vehicle(); } } });
  dom.input.value = "WP CAB-4821"; await controller.search();
  assert.match(dom.result.querySelector("a").textContent, /View vehicle details/);
  assert.doesNotMatch(dom.result.textContent, /request access/i);
  assert.equal(dom.result.querySelector(".vehicle-result-access-copy"), null);
  assert.ok(dom.result.querySelector(".vehicle-result-cta").classList.contains("btn-primary"));
});

test("DMT result links to vehicle details without request-access copy", async () => {
  const dom = mount(); const { initSearchPage } = await page();
  const controller = await initSearchPage({ auth: async () => ({ role: "dmt_admin" }), api: { async get() { return vehicle(); } } });
  dom.input.value = "WP CAB-4821";
  await controller.search();
  assert.equal(dom.result.querySelector(".vehicle-result-cta").textContent, "View vehicle details");
  assert.equal(dom.result.querySelector(".vehicle-result-access-copy"), null);
});

test("portal result omits optional detail cells when registry values are missing", async () => {
  const dom = mount(); const { initSearchPage } = await page();
  const controller = await initSearchPage({
    auth: async () => ({ role: "public_user" }),
    api: { async get() { return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });
  dom.input.value = "WP CAB-4821";
  await controller.search();
  const details = dom.result.querySelector(".vehicle-result-details");
  assert.equal(details.querySelectorAll(".vehicle-result-detail").length, 0);
  assert.doesNotMatch(details.textContent, /Year|Color|Fuel type|Vehicle type/);
});

test("unknown plate shows not-found and a mismatched response is never rendered", async () => {
  const dom = mount(); const { initSearchPage } = await page();
  const errors = [{ status: 404 }, vehicle("WP CAB-9999")];
  const controller = await initSearchPage({ auth: async () => ({ role: "dmt_admin" }), api: { async get() { const next = errors.shift(); if (next?.status) throw next; return next; } } });
  dom.input.value = "WP CAB-4821"; await controller.search(); assert.match(dom.result.textContent, /No matching vehicle found/);
  assert.ok(dom.result.querySelector(".state-box-not-found"));
  await controller.search(); assert.doesNotMatch(dom.result.textContent, /Sample Vehicle|WP CAB-9999/);
  assert.match(dom.result.textContent, /Search temporarily unavailable/);
});

test("editing clears stale results and duplicate submits send one request", async () => {
  const dom = mount(); const { initSearchPage } = await page(); let resolve; let calls = 0;
  const controller = await initSearchPage({ auth: async () => ({ role: "vehicle_owner" }), api: { get() { calls += 1; return new Promise((r) => { resolve = r; }); } } });
  dom.input.value = "WP CAB-4821"; const first = controller.search(); const second = controller.search(); assert.equal(calls, 1);
  assert.ok(dom.result.querySelector(".search-state-loading"));
  assert.match(dom.result.textContent, /Searching registry/);
  dom.input.value = "WP CAB-4822"; dom.input.dispatchEvent({ type: "input" });
  assert.ok(dom.result.querySelector(".search-state-empty"));
  resolve(vehicle()); await Promise.all([first, second]);
  assert.doesNotMatch(dom.result.textContent, /Sample Vehicle/);
});

test("valid plate deep link auto-searches", async () => {
  const dom = mount("?plate=WP%20CAB-4821"); const { initSearchPage } = await page(); let calls = 0;
  await initSearchPage({ auth: async () => ({ role: "police_officer" }), api: { async get() { calls += 1; return vehicle(); } } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dom.input.value, "WP CAB-4821"); assert.equal(calls, 1);
  assert.match(dom.result.textContent, /Sample Vehicle/);
});

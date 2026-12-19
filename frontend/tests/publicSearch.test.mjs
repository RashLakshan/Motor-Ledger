import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { installDomMock } from "./domMock.mjs";

function mountSearchPage(search = "") {
  const { document, window } = installDomMock("/index.html", search);
  const navbar = document.createElement("div");
  navbar.id = "navbar-root";
  const main = document.createElement("main");
  main.id = "main-content";
  const form = document.createElement("form");
  form.id = "plate-search-form";
  const group = document.createElement("div");
  group.className = "form-group";
  const input = document.createElement("input");
  input.id = "plate-number";
  input.name = "plate_number";
  input.className = "form-control";
  const error = document.createElement("p");
  error.id = "plate-error";
  error.className = "form-error hidden";
  group.append(input, error);
  const submit = document.createElement("button");
  submit.id = "plate-search-submit";
  submit.textContent = "Search vehicle";
  form.append(group, submit);
  const result = document.createElement("section");
  result.id = "lookup-result";
  result.className = "home-search-result";
  const example = document.createElement("button");
  example.className = "home-example-chip";
  example.setAttribute("type", "button");
  example.setAttribute("data-plate", "WP CAB-4821");
  example.textContent = "WP CAB-4821";
  const trust = document.createElement("section");
  trust.className = "home-trust-strip";
  const formWrap = document.createElement("section");
  formWrap.className = "home-hero";
  formWrap.append(form, example);
  const footer = document.createElement("div");
  footer.id = "footer-root";
  document.body.append(navbar, main, footer);
  main.append(formWrap, result, trust);
  return { document, window, form, input, submit, result, example, trust };
}

async function loadPage() {
  const module = await import(`../js/pages/index.js?test=${Math.random()}`);
  return module;
}

test("landing page puts plate search in the hero and keeps concise trust and account links", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<section class="home-hero"[\s\S]*?<form id="plate-search-form"/);
  assert.match(html, /class="home-example-chip"[^>]*data-plate="WP CAB-4821"/);
  assert.match(html, /class="home-trust-strip"/);
  assert.doesNotMatch(html, /What this search shows|public-safe details|role-scoped records|institutional staff/i);
  assert.match(html, /class="home-cta-band"[\s\S]*?href="\.\/login\.html">Sign in/);
  assert.match(html, /class="home-cta-band"[\s\S]*?href="\.\/signup\.html">Create account/);
});

test("example plate chip fills the input and starts a lookup", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const calls = [];
  initPublicSearchPage({
    session: async () => null,
    api: { async get(path, options) { calls.push({ path, options }); return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });

  assert.ok(page.result.querySelector(".vehicle-result-state"));
  page.example.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(page.input.value, "WP CAB-4821");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/vehicles/lookup");
});

test("public search normalizes the plate and calls the anonymous lookup endpoint", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const calls = [];
  const controller = initPublicSearchPage({
    session: async () => null,
    api: {
      async get(path, options) {
        calls.push({ path, options });
        return {
          id: "123e4567-e89b-12d3-a456-426614174000",
          plate_number: "WP CAB-4821",
          vehicle_type: "car",
          make: "Sample make",
          model: "Sample model",
          year: 2020,
          color: "Blue",
          fuel_type: "petrol",
          reg_status: "active",
          owner_nic: "PRIVATE-NIC",
          owner_phone: "PRIVATE-PHONE",
          vin_chassis: "PRIVATE-VIN",
          engine_no: "PRIVATE-ENGINE",
        };
      },
    },
  });

  page.input.value = "  wp   cab-4821  ";
  await controller.search();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/vehicles/lookup");
  assert.deepEqual(calls[0].options, {
    auth: false,
    params: { plate_number: "WP CAB-4821" },
  });
  assert.equal(page.input.value, "  wp   cab-4821  ");
  const card = page.result.querySelector(".vehicle-result-card");
  assert.ok(card);
  assert.match(card.querySelector(".vehicle-result-title").textContent, /Sample make Sample model/);
  assert.equal(card.querySelector(".vehicle-result-plate")?.textContent, "WP CAB-4821");
  assert.ok(card.querySelector(".vehicle-result-header").querySelector(".vehicle-result-status"));
  const details = card.querySelector(".vehicle-result-details");
  assert.deepEqual(details.querySelectorAll(".vehicle-result-detail").map((row) => row.textContent), [
    "Vehicle typeCar", "Year2020", "ColorBlue", "Fuel typePetrol",
  ]);
  assert.doesNotMatch(details.textContent, /Make|Model|Registration status/);
  assert.match(page.result.textContent, /Sign in to request access/);
  assert.match(card.querySelector(".vehicle-result-status").textContent, /Active/);
  for (const privateValue of ["PRIVATE-NIC", "PRIVATE-PHONE", "PRIVATE-VIN", "PRIVATE-ENGINE"]) {
    assert.equal(page.result.textContent.includes(privateValue), false);
  }

  const links = page.result.querySelectorAll("a");
  assert.equal(links.length, 1);
  assert.ok(links[0].classList.contains("vehicle-result-cta"));
  assert.ok(links[0].classList.contains("btn-primary"));
  const href = new URL(links[0].href, "http://127.0.0.1:5500/");
  assert.equal(href.origin, "http://127.0.0.1:5500");
  assert.equal(href.pathname, "/login.html");
  const next = new URL(href.searchParams.get("next"), href.origin).searchParams;
  assert.equal(next.get("id"), "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(next.get("plate"), "WP CAB-4821");
  assert.equal([...next.keys()].sort().join(","), "id,plate");
});

test("public result omits missing optional detail cells", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const controller = initPublicSearchPage({
    session: async () => null,
    api: { async get() { return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });

  page.input.value = "WP CAB-4821";
  await controller.search();
  const details = page.result.querySelector(".vehicle-result-details");
  assert.equal(details.querySelectorAll(".vehicle-result-detail").length, 0);
  assert.doesNotMatch(details.textContent, /Year|Color|Fuel type|Vehicle type/);
});

test("invalid plate does not call the API and preserves the entered value", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let calls = 0;
  const controller = initPublicSearchPage({
    session: async () => null,
    api: { async get() { calls += 1; } },
  });

  page.input.value = "   ";
  await controller.search();

  assert.equal(calls, 0);
  assert.equal(page.input.value, "   ");
  assert.match(page.result.textContent, /Enter a registration plate/);
  assert.equal(page.input.getAttribute("aria-invalid"), "true");
});

test("not-found and server errors use safe messages without backend details", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const errors = [
    { status: 404, detail: "Vehicle not found; owner NIC PRIVATE-NIC" },
    { status: 503, detail: "Internal stack trace PRIVATE-PHONE" },
  ];
  const controller = initPublicSearchPage({
    session: async () => null,
    api: {
      async get() {
        throw errors.shift();
      },
    },
  });

  page.input.value = "WP CAB-4821";
  await controller.search();
  assert.match(page.result.textContent, /No matching vehicle found/);
  assert.ok(page.result.querySelector(".state-box-not-found"));
  assert.ok(page.result.querySelector(".vehicle-result-state"));
  assert.equal(page.result.textContent.includes("PRIVATE-NIC"), false);
  assert.equal(page.input.value, "WP CAB-4821");

  await controller.search();
  assert.match(page.result.textContent, /Search temporarily unavailable/);
  assert.ok(page.result.querySelector(".state-box-network-error"));
  assert.equal(page.result.textContent.includes("PRIVATE-PHONE"), false);
  assert.equal(page.result.textContent.includes("Internal stack trace"), false);
});

test("duplicate submissions are ignored while a lookup is pending", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let resolveLookup;
  let calls = 0;
  const controller = initPublicSearchPage({
    session: async () => null,
    api: {
      get() {
        calls += 1;
        return new Promise((resolve) => { resolveLookup = resolve; });
      },
    },
  });

  page.input.value = "WP CAB-4821";
  const first = controller.search();
  assert.ok(page.result.querySelector(".state-box-loading"));
  assert.ok(page.result.querySelector(".vehicle-result-state"));
  const second = controller.search();
  assert.equal(calls, 1);
  assert.equal(page.submit.disabled, true);
  resolveLookup({
    id: "123e4567-e89b-12d3-a456-426614174000",
    plate_number: "WP CAB-4821",
    make: "Sample",
    model: "Vehicle",
    year: 2020,
  });
  await Promise.all([first, second]);
  assert.equal(page.submit.disabled, false);
});

test("signed-in result links directly to vehicle details and updates if session resolves later", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let resolveSession;
  const controller = initPublicSearchPage({
    session: () => new Promise((resolve) => { resolveSession = resolve; }),
    api: { async get() { return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });
  page.input.value = "WP CAB-4821";
  await controller.search();
  assert.match(page.result.textContent, /Sign in to request access/);
  resolveSession({ access_token: "token" });
  await new Promise((resolve) => setImmediate(resolve));
  const link = page.result.querySelector("a");
  assert.match(link.textContent, /View vehicle and request access/);
  const href = new URL(link.href, "http://127.0.0.1:5500/");
  assert.equal(href.pathname, "/vehicle-details.html");
  assert.equal(href.searchParams.get("plate"), "WP CAB-4821");
});

test("session-check failure keeps the validated login return path", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const controller = initPublicSearchPage({
    session: async () => { throw new Error("session unavailable"); },
    api: { async get() { return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });
  page.input.value = "WP CAB-4821";
  await controller.search();
  await new Promise((resolve) => setImmediate(resolve));
  const href = new URL(page.result.querySelector("a").href, "http://127.0.0.1:5500/");
  assert.equal(href.pathname, "/login.html");
  const next = new URL(href.searchParams.get("next"), href.origin).searchParams;
  assert.equal(next.get("id"), "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(next.get("plate"), "WP CAB-4821");
});

test("editing the plate clears the result and ignores a late lookup response", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let resolveLookup;
  const controller = initPublicSearchPage({
    session: async () => null,
    api: { get() { return new Promise((resolve) => { resolveLookup = resolve; }); } },
  });
  page.input.value = "WP CAB-4821";
  const pending = controller.search();
  page.input.value = "CP ABC-1234";
  page.input.dispatchEvent({ type: "input" });
  assert.match(page.result.textContent, /Ready to search/);
  resolveLookup({ id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Old", model: "Vehicle" });
  await pending;
  assert.doesNotMatch(page.result.textContent, /Old/);
});

test("mismatched response is safe server error with retry; retry searches current plate", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let calls = 0;
  const controller = initPublicSearchPage({
    session: async () => null,
    api: { async get() { calls += 1; if (calls === 1) return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "XX OTHER-1", make: "Wrong", model: "Vehicle" }; return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Right", model: "Vehicle" }; } },
  });
  page.input.value = "WP CAB-4821";
  await controller.search();
  assert.match(page.result.textContent, /Search temporarily unavailable/);
  assert.doesNotMatch(page.result.textContent, /Wrong/);
  page.result.querySelector("button").click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(page.result.textContent, /Right Vehicle/);
  assert.equal(calls, 2);
});

test("valid plate deep link searches and replaces the URL after success; invalid plate is ignored", async () => {
  const page = mountSearchPage("?plate=wp%20cab-4821");
  const replaceCalls = [];
  page.window.history = { replaceState: (...args) => replaceCalls.push(args) };
  const { initPublicSearchPage } = await loadPage();
  let calls = 0;
  initPublicSearchPage({
    session: async () => null,
    api: { async get() { calls += 1; return { id: "123e4567-e89b-12d3-a456-426614174000", plate_number: "WP CAB-4821", make: "Sample", model: "Vehicle" }; } },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(page.input.value, "WP CAB-4821");
  assert.match(replaceCalls[0][2], /\?plate=WP%20CAB-4821/);

  const invalid = mountSearchPage("?plate=   ");
  let invalidCalls = 0;
  initPublicSearchPage({ session: async () => null, api: { async get() { invalidCalls += 1; } } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(invalidCalls, 0);
});

test("plate_number query parameter restores and searches a submitted plate", async () => {
  const page = mountSearchPage("?plate_number=DEMO-PLATE-003");
  const { initPublicSearchPage } = await loadPage();
  const calls = [];
  initPublicSearchPage({
    session: async () => null,
    api: {
      async get(path, options) {
        calls.push({ path, options });
        return {
          id: "123e4567-e89b-12d3-a456-426614174000",
          plate_number: "DEMO-PLATE-003",
          make: "Sample",
          model: "Vehicle",
        };
      },
    },
  });

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(page.input.value, "DEMO-PLATE-003");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    path: "/vehicles/lookup",
    options: { auth: false, params: { plate_number: "DEMO-PLATE-003" } },
  });
  assert.match(page.result.textContent, /Sample Vehicle/);
});

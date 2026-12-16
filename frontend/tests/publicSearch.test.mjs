import test from "node:test";
import assert from "node:assert/strict";
import { installDomMock } from "./domMock.mjs";

function mountSearchPage() {
  const { document } = installDomMock("/index.html");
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
  const footer = document.createElement("div");
  footer.id = "footer-root";
  document.body.append(navbar, main, footer);
  main.append(form, result);
  return { document, form, input, submit, result };
}

async function loadPage() {
  const module = await import(`../js/pages/index.js?test=${Math.random()}`);
  return module;
}

test("public search normalizes the plate and calls the anonymous lookup endpoint", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  const calls = [];
  const controller = initPublicSearchPage({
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
  assert.match(page.result.textContent, /Sample make Sample model/);
  assert.match(page.result.textContent, /Registration statusActive/);
  for (const privateValue of ["PRIVATE-NIC", "PRIVATE-PHONE", "PRIVATE-VIN", "PRIVATE-ENGINE"]) {
    assert.equal(page.result.textContent.includes(privateValue), false);
  }

  const links = page.result.querySelectorAll("a");
  assert.equal(links.length, 1);
  const href = new URL(links[0].href, "http://127.0.0.1:5500/");
  assert.equal(href.origin, "http://127.0.0.1:5500");
  assert.equal(href.pathname, "/login.html");
  const next = new URL(href.searchParams.get("next"), href.origin).searchParams;
  assert.equal(next.get("id"), "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(next.get("plate"), "WP CAB-4821");
  assert.equal([...next.keys()].sort().join(","), "id,plate");
});

test("invalid plate does not call the API and preserves the entered value", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let calls = 0;
  const controller = initPublicSearchPage({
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
    api: {
      async get() {
        throw errors.shift();
      },
    },
  });

  page.input.value = "WP CAB-4821";
  await controller.search();
  assert.match(page.result.textContent, /No matching vehicle found/);
  assert.equal(page.result.textContent.includes("PRIVATE-NIC"), false);
  assert.equal(page.input.value, "WP CAB-4821");

  await controller.search();
  assert.match(page.result.textContent, /Search temporarily unavailable/);
  assert.equal(page.result.textContent.includes("PRIVATE-PHONE"), false);
  assert.equal(page.result.textContent.includes("Internal stack trace"), false);
});

test("duplicate submissions are ignored while a lookup is pending", async () => {
  const page = mountSearchPage();
  const { initPublicSearchPage } = await loadPage();
  let resolveLookup;
  let calls = 0;
  const controller = initPublicSearchPage({
    api: {
      get() {
        calls += 1;
        return new Promise((resolve) => { resolveLookup = resolve; });
      },
    },
  });

  page.input.value = "WP CAB-4821";
  const first = controller.search();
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

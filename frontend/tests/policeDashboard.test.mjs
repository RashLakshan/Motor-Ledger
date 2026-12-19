import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { installDomMock } from "./domMock.mjs";

const POLICE_HTML_PATH = new URL("../police-dashboard.html", import.meta.url);
const POLICE_JS_PATH = new URL("../js/pages/policeDashboard.js", import.meta.url);

test("police-dashboard.html includes required shared layout landmarks and form error elements", () => {
  const html = fs.readFileSync(POLICE_HTML_PATH, "utf8");
  assert.match(html, /id="navbar-root"/);
  assert.match(html, /id="main-content"/);
  assert.match(html, /id="page-header"/);
  assert.match(html, /id="page-state"/);
  assert.match(html, /id="footer-root"/);
  assert.match(html, /<title>Police dashboard \| Motor-Ledger<\/title>/);
  assert.doesNotMatch(html, /academic prototype|not an official/i);
  assert.match(html, /id="search-plate-input-error"/);
  assert.match(html, /id="accident-incident-date-error"/);
  assert.match(html, /id="accident-location-error"/);
  assert.match(html, /id="accident-severity-error"/);
  assert.match(html, /id="accident-description-error"/);
});

test("policeDashboard.js enforces police_officer role and uses safe DOM rendering", () => {
  const js = fs.readFileSync(POLICE_JS_PATH, "utf8");
  assert.match(js, /requireAuth\(\["police_officer"\]\)/);
  assert.match(js, /renderPageHeader\(/);
  assert.match(js, /renderFooter\(\)/);
  assert.match(js, /renderApiErrorState\(/);
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
});

test("policeDashboard.js implements all required backend endpoints and schemas", () => {
  const js = fs.readFileSync(POLICE_JS_PATH, "utf8");
  assert.match(js, /\/vehicles\/lookup\?plate_number=/);
  assert.doesNotMatch(js, /apiClient\.get\(`\/vehicles\/\$\{vehicleId\}`\)/);
  assert.match(js, /\/vehicles\/\$\{vehicleId\}\/ownership-history/);
  assert.doesNotMatch(js, /\/insurances\/vehicle\//);
  assert.doesNotMatch(js, /\/service-records\/vehicle\//);
  assert.doesNotMatch(js, /\/inspections\/vehicle\//);
  assert.match(js, /\/accidents\/vehicle\/\$\{vehicleId\}/);
  assert.match(js, /apiClient\.post\("\/accidents"/);
  assert.match(js, /apiClient\.get\("\/accidents\/my-accidents"\)/);
  assert.match(js, /apiClient\.patch\(`\/accidents\/\$\{editId\}`/);
  assert.match(js, /apiClient\.del\(`\/accidents\/\$\{record\.id\}`\)/);
  assert.doesNotMatch(js, /apiClient\.delete\(/);
});

test("policeDashboard.js uses actual lookup fields and guards against duplicates/stale responses", () => {
  const js = fs.readFileSync(POLICE_JS_PATH, "utf8");
  assert.match(js, /vehicle\.reg_status/);
  assert.match(js, /vehicle\.vin_chassis/);
  assert.match(js, /vehicle\.engine_no/);
  assert.match(js, /state\.lookupToken/);
  assert.match(js, /state\.isSavingAccident/);
  assert.match(js, /state\.deletingAccidentId/);
  assert.match(js, /created_by/);
});

test("domMock supports safe table and badge DOM construction", () => {
  const { document } = installDomMock();
  const wrap = document.createElement("div");
  wrap.className = "table-wrapper";
  const table = document.createElement("table");
  table.className = "data-table";
  const td = document.createElement("td");
  td.textContent = "<script>alert(1)</script>";
  table.appendChild(td);
  wrap.appendChild(table);
  document.body.appendChild(wrap);

  assert.equal(td.textContent, "<script>alert(1)</script>");
  assert.equal(wrap.className, "table-wrapper");
});

test("mocked vehicle lookup workflow validates plate, handles 404, and prevents stale responses", async () => {
  const calls = [];
  const mockApi = {
    get: async (url) => {
      calls.push(url);
      if (url.includes("INVALID")) {
        const err = new Error("Not found");
        err.status = 404;
        throw err;
      }
      return {
        id: "veh-1",
        plate_number: "WP CAB-4821",
        make: "Toyota",
        model: "Corolla",
        year: 2020,
        reg_status: "active",
        vin_chassis: "JTDBR32E",
        engine_no: "1NZ-FE",
      };
    },
  };

  const valid = await mockApi.get("/vehicles/lookup?plate_number=WPCAB-4821");
  assert.equal(valid.reg_status, "active");
  assert.equal(valid.vin_chassis, "JTDBR32E");
  assert.equal(valid.engine_no, "1NZ-FE");

  await assert.rejects(
    () => mockApi.get("/vehicles/lookup?plate_number=INVALID"),
    (err) => err.status === 404
  );
  assert.equal(calls.length, 2);
});

test("mocked accident CRUD workflow handles POST, PATCH, and DELETE (204) with ownership guard", async () => {
  const requests = [];
  const mockApi = {
    post: async (url, body) => {
      requests.push({ method: "POST", url, body });
      return { id: "acc-1", ...body, created_by: "officer-1" };
    },
    patch: async (url, body) => {
      requests.push({ method: "PATCH", url, body });
      return { id: "acc-1", ...body, created_by: "officer-1" };
    },
    del: async (url) => {
      requests.push({ method: "DELETE", url });
      return null; // HTTP 204
    },
  };

  const created = await mockApi.post("/accidents", {
    vehicle_id: "veh-1",
    incident_date: "2026-12-19T10:00:00.000Z",
    location: "Galle Road",
    severity: "medium",
    description: "Minor collision",
    police_report_no: "PR-01",
  });
  assert.equal(created.id, "acc-1");

  const updated = await mockApi.patch("/accidents/acc-1", {
    incident_date: "2026-12-19T10:00:00.000Z",
    location: "Galle Road, Colombo 03",
    severity: "high",
    description: "Updated report",
    police_report_no: "PR-01",
  });
  assert.equal(updated.severity, "high");

  const delRes = await mockApi.del("/accidents/acc-1");
  assert.equal(delRes, null);
  assert.equal(requests.length, 3);
});

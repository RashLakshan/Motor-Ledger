import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installDomMock } from "./domMock.mjs";
import { ApiError } from "../js/core/apiClient.js";

test("ui.js renders XSS payloads safely via textContent, pairs icons with text, and handles states/dialogs", async () => {
  const { document } = installDomMock("/my-requests.html");
  const ui = await import("../js/core/ui.js");

  const navRoot = document.createElement("div");
  navRoot.id = "navbar-root";
  const main = document.createElement("main");
  const footerRoot = document.createElement("div");
  footerRoot.id = "footer-root";
  document.body.append(navRoot, main, footerRoot);

  const xssPayload = '<img src=x onerror="alert(1)"><script>evil()</script>';
  ui.renderNavbar({ role: "public_user", full_name: xssPayload });
  ui.renderFooter();

  const brandLink = navRoot.querySelector(".navbar-brand");
  assert.equal(brandLink.getAttribute("aria-label"), "Motor-Ledger");
  assert.equal(brandLink.querySelector(".navbar-brand-mark").querySelector("svg").getAttribute("aria-hidden"), "true");
  assert.equal(brandLink.querySelector(".navbar-brand-wordmark").textContent, "Motor-Ledger");

  // No injected <script> or <img> elements
  assert.equal(document.querySelectorAll("script").length, 0);
  assert.equal(document.querySelectorAll("img").length, 0);
  assert.ok(navRoot.textContent.includes(xssPayload));
  assert.match(footerRoot.textContent, /Motor-Ledger/);
  assert.match(footerRoot.textContent, /Consent-based vehicle history\./);

  // Mobile nav toggle + Escape keyboard handling
  const toggleBtn = navRoot.querySelector(".navbar-toggle");
  const navLinks = navRoot.querySelector(".navbar-links");
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
  toggleBtn.click();
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(navLinks.classList.contains("is-open"), true);
  navRoot.querySelector(".navbar").dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
  assert.equal(navLinks.classList.contains("is-open"), false);

  // Badges and alerts pair icon + explicit text
  const badge = ui.createStatusBadge("approved");
  assert.equal(badge.querySelectorAll("svg").length, 1);
  assert.equal(badge.querySelector("svg").getAttribute("aria-hidden"), "true");
  assert.match(badge.textContent, /Approved/);

  const alertEl = document.createElement("div");
  ui.showAlert(alertEl, xssPayload, "error");
  assert.equal(alertEl.getAttribute("role"), "alert");
  assert.equal(alertEl.querySelectorAll("svg").length, 1);
  assert.equal(alertEl.querySelectorAll("img").length, 0);
  assert.ok(alertEl.textContent.includes(xssPayload));

  // All 8 reusable states render cleanly
  const stateBoxContainer = document.createElement("div");
  for (const state of [
    "loading",
    "empty",
    "success",
    "validation",
    "permission-denied",
    "not-found",
    "expired-access",
    "network-error",
  ]) {
    ui.renderStateBox(stateBoxContainer, { state, message: `msg-${state}` });
    assert.ok(stateBoxContainer.querySelector(`.state-box-${state}`));
  }

  // API error state maps 403 to permission-denied
  ui.renderApiErrorState(stateBoxContainer, new ApiError("Forbidden", 403));
  assert.ok(stateBoxContainer.querySelector(".state-box-permission-denied"));

  // Form field + 422 validation error mapping
  const form = document.createElement("form");
  const { group, control } = ui.createFormField({
    name: "nic",
    label: "National Identity Card",
    required: true,
  });
  form.appendChild(group);
  ui.applyApiValidationErrors(
    form,
    new ApiError("Validation failed", 422, null, { nic: "Invalid NIC format" }),
    alertEl
  );
  assert.equal(control.getAttribute("aria-invalid"), "true");
  assert.match(group.querySelector(".form-error").textContent, /Invalid NIC format/);

  // Data table renders accessible headers, caption, keyboard-focusable scroll region, and XSS-safe cells
  const tableContainer = document.createElement("div");
  ui.renderDataTable(tableContainer, {
    caption: "Service records",
    columns: [{ key: "description", label: "Description" }],
    rows: [{ description: xssPayload }],
    mobileStack: true,
  });
  assert.equal(tableContainer.querySelectorAll("script").length, 0);
  assert.equal(tableContainer.querySelector(".table-wrapper").getAttribute("tabindex"), "0");
  assert.equal(tableContainer.querySelector("th").getAttribute("scope"), "col");
  assert.equal(tableContainer.querySelector("td").getAttribute("data-label"), "Description");

  // Render page header with breadcrumbs and actions
  const headerMount = document.createElement("div");
  main.appendChild(headerMount);
  ui.renderPageHeader(headerMount, {
    title: "Vehicle details",
    subtitle: "Inspect verified vehicle history",
    breadcrumbs: [
      { label: "Public search", href: "index.html" },
      { label: "WP CAB-4821" },
    ],
    actions: [{ label: "Request access", variant: "primary" }],
  });
  assert.match(headerMount.querySelector("h1").textContent, /Vehicle details/);
  assert.equal(headerMount.querySelector(".breadcrumbs-current").getAttribute("aria-current"), "page");

  // Toast pairs icon + text + accessible dismiss button
  const toast = ui.showToast("Saved successfully", "success", 0);
  assert.equal(toast.getAttribute("role"), "status");
  assert.ok(toast.querySelector(".toast-dismiss").getAttribute("aria-label"));
  toast.querySelector(".toast-dismiss").click();
  assert.equal(document.querySelectorAll(".toast").length, 0);

  // Role nav links check for logged-out and all 7 roles
  assert.equal(ui.getNavLinksForUser(null).length, 5);
  assert.deepEqual(ui.getNavLinksForUser(null).slice(0, 3).map(({ label, href }) => [label, href]), [
    ["Public search", "index.html"],
    ["About", "about.html"],
    ["Contact", "contact.html"],
  ]);
  assert.equal(ui.getNavLinksForUser({ role: "vehicle_owner" }).length, 4);
  assert.equal(ui.getNavLinksForUser({ role: "dmt_admin" })[0].href, "dmt-dashboard.html");
  assert.equal(ui.getNavLinksForUser({ role: "police_officer" })[0].href, "police-dashboard.html");
  for (const role of ["public_user", "vehicle_owner", "police_officer", "insurance_provider", "service_provider", "inspection_provider", "dmt_admin"]) {
    const links = ui.getNavLinksForUser({ role });
    assert.ok(links.some(({ label, href }) => label === "Search vehicles" && href === "search.html"));
    assert.equal(links.some(({ href }) => href === "index.html"), false);
  }
  assert.deepEqual(ui.getNavLinksForUser(null).slice(0, 3).map(({ label, href }) => [label, href]), [
    ["Public search", "index.html"], ["About", "about.html"], ["Contact", "contact.html"],
  ]);

  // Confirmation dialog supports Escape keyboard close and restores focus
  const triggerBtn = document.createElement("button");
  document.body.appendChild(triggerBtn);
  triggerBtn.focus();
  const confirmPromise = ui.showConfirmDialog({
    title: "Delete record",
    message: "This cannot be undone.",
    variant: "danger",
  });
  const dialog = document.querySelector(".modal-dialog");
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  document.dispatchEvent({ type: "keydown", key: "Escape" });
  const confirmed = await confirmPromise;
  assert.equal(confirmed, false);
  assert.equal(document.activeElement, triggerBtn);
});

test("footer renders the cleaned brand, safe links, dynamic year, and tagline", async () => {
  const { document } = installDomMock("/index.html");
  const root = document.createElement("div");
  root.id = "footer-root";
  document.body.appendChild(root);
  const ui = await import("../js/core/ui.js");

  const footer = ui.renderFooter();
  assert.equal(footer.tagName, "footer");
  assert.equal(footer.getAttribute("aria-label"), "Site footer");
  assert.equal(footer.querySelector(".site-footer-brand-name").textContent, "Motor-Ledger");
  assert.equal(footer.querySelector(".site-footer-description").textContent, "Digital vehicle identity and consent-based history.");
  assert.equal(footer.querySelector(".site-footer-copyright").textContent, `© ${new Date().getFullYear()} Motor-Ledger.`);
  assert.equal(footer.querySelector(".site-footer-tagline").textContent, "Consent-based vehicle history.");
  for (const removedText of ["SVRSS", "Academic prototype", "Not an official", "fictional", "Moter-Ledger"]) {
    assert.equal(footer.textContent.includes(removedText), false, `Footer still contains ${removedText}`);
  }

  const nav = footer.querySelector("nav");
  assert.equal(nav?.getAttribute("aria-label"), "Footer");
  assert.deepEqual(nav.querySelectorAll("a").map((link) => [link.textContent.replace(/\s+/g, " ").trim(), link.href]), [
    ["Search a vehicle", "index.html"],
    ["About", "about.html"],
    ["Contact", "contact.html"],
    ["Sign in", "login.html"],
    ["Create an account", "signup.html"],
  ]);
  const signedIn = ui.renderFooter({ role: "insurance_provider" });
  const signedInLinks = signedIn.querySelectorAll("a").map((link) => [link.textContent.replace(/\s+/g, " ").trim(), link.href]);
  assert.ok(signedInLinks.some(([label, href]) => label === "Search vehicles" && href === "search.html"));
  assert.ok(signedInLinks.some(([label, href]) => label === "Profile" && href === "profile.html"));
  assert.equal(signedInLinks.some(([label]) => label === "Sign in" || label === "Create an account"), false);
  assert.equal(signedInLinks.some(([label]) => label === "My requests"), false);
  const requesterFooter = ui.renderFooter({ role: "public_user" });
  assert.ok(requesterFooter.textContent.includes("My requests"));
  assert.match(footer.textContent, /Consent-based access/);
  assert.match(footer.textContent, /Privacy by design/);
  assert.match(footer.textContent, /Role accountability/);
  assert.equal(footer.querySelectorAll("svg").length, 9);
  for (const icon of footer.querySelectorAll("svg")) assert.equal(icon.getAttribute("aria-hidden"), "true");
});

test("footer replaces mount content, does not duplicate, and tolerates a missing mount", async () => {
  const { document } = installDomMock("/login.html");
  const root = document.createElement("div");
  root.id = "footer-root";
  const previous = document.createElement("p");
  previous.textContent = "stale mount content";
  root.appendChild(previous);
  document.body.appendChild(root);
  const ui = await import("../js/core/ui.js");

  ui.renderFooter();
  ui.renderFooter();
  assert.equal(root.querySelectorAll("footer").length, 1);
  assert.equal(root.querySelector("footer").classList.contains("site-footer"), true);
  assert.equal(root.textContent.includes("stale mount content"), false);
  root.remove();
  assert.doesNotThrow(() => ui.renderFooter());

  const explicitMount = document.createElement("div");
  const returned = ui.renderFooter(explicitMount);
  assert.equal(explicitMount.querySelectorAll("footer").length, 1);
  assert.equal(returned, explicitMount.querySelector("footer"));
});

test("footer rendering code contains no unsafe HTML sinks", () => {
  const uiSource = fs.readFileSync(path.resolve(process.cwd(), "frontend/js/core/ui.js"), "utf8");
  const start = uiSource.indexOf("export function renderFooter(");
  const end = uiSource.indexOf("\n/**", start);
  assert.ok(start >= 0 && end > start);
  const footerSource = uiSource.slice(start, end);
  assert.equal(/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(footerSource), false);
  assert.match(footerSource, /createEl\("footer"/);
  assert.match(footerSource, /createIcon\(/);
});

test("frontend pages and test guards use the production brand and renamed flag", () => {
  const frontendDir = path.resolve(process.cwd(), "frontend");
  const htmlFiles = fs.readdirSync(frontendDir).filter((file) => file.endsWith(".html"));
  for (const file of htmlFiles) {
    const source = fs.readFileSync(path.join(frontendDir, file), "utf8");
    assert.doesNotMatch(source, /Moter-Ledger|SVRSS|Academic prototype|not an official|fictional/i, file);
  }

  const pageDir = path.join(frontendDir, "js", "pages");
  const testDir = path.join(frontendDir, "tests");
  const pageFiles = fs.readdirSync(pageDir).filter((file) => file.endsWith(".js"));
  const testFiles = fs.readdirSync(testDir).filter((file) => file.endsWith(".mjs"));
  const pageSources = pageFiles.map((file) => fs.readFileSync(path.join(pageDir, file), "utf8"));
  const testSources = testFiles.map((file) => fs.readFileSync(path.join(testDir, file), "utf8"));
  assert.ok(pageSources.some((source) => source.includes("__MOTOR_LEDGER_TEST__")));
  assert.ok(testSources.some((source) => source.includes("__MOTOR_LEDGER_TEST__")));
  for (const source of [...pageSources, ...testSources]) {
    assert.equal(source.includes(["__", "MOTER_LEDGER_TEST__"].join("")), false);
  }
});

test("static security & CSS accessibility audit (excluding DMT dashboard files)", () => {
  const frontendDir = path.resolve(process.cwd(), "frontend");
  const excluded = new Set(["dmt-dashboard.html", "dmtDashboard.js"]);

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    let files = [];
    for (const entry of entries) {
      if (entry.name === "tests") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files = files.concat(walk(full));
      else if (!excluded.has(entry.name)) files.push(full);
    }
    return files;
  }

  const targetFiles = walk(frontendDir).filter((f) => /\.(js|html|css)$/.test(f));
  assert.ok(targetFiles.length > 0);

  for (const file of targetFiles) {
    const content = fs.readFileSync(file, "utf8");
    // No secrets or service-role keys
    assert.equal(/\bSUPABASE_SERVICE_ROLE_KEY\b/.test(content) && !file.endsWith("config.example.js"), false, `Unexpected secret ref in ${file}`);
    assert.equal(/postgres(ql)?:\/\/[^/\s]+:[^@\s]+@/i.test(content), false, `DB credentials found in ${file}`);

    if (file.endsWith(".js")) {
      // No direct Supabase table queries
      assert.equal(/supabase\s*\.\s*from\s*\(/.test(content), false, `Direct DB table query in ${file}`);
      // No unsafe HTML/eval sinks
      assert.equal(/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(/.test(content), false, `Unsafe DOM/eval sink in ${file}`);
      // No console logging of tokens/PII
      assert.equal(/console\.(log|info|debug|warn|error)\s*\([^)]*(token|password|nic|access_token)/i.test(content), false, `Sensitive console log in ${file}`);
    }
  }

  const varsCss = fs.readFileSync(path.join(frontendDir, "css", "variables.css"), "utf8");
  const baseCss = fs.readFileSync(path.join(frontendDir, "css", "base.css"), "utf8");
  const compCss = fs.readFileSync(path.join(frontendDir, "css", "components.css"), "utf8");

  assert.match(varsCss, /--color-navy-900:\s*#10243a/i);
  assert.match(varsCss, /--color-primary:\s*#176b87/i);
  assert.match(varsCss, /--touch-target-min:\s*44px/);
  assert.match(baseCss, /:focus-visible/);
  assert.match(baseCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(baseCss, /@media\s*\(max-width:\s*900px\)/);
  assert.match(baseCss, /@media\s*\(max-width:\s*640px\)/);
  assert.match(compCss, /min-height:\s*var\(--touch-target-min\)/);
  assert.match(compCss, /\.data-table-stacked/);
  assert.match(compCss, /\.table-scroll-hint/);
});

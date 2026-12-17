import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installDomMock } from "./domMock.mjs";

function mountShell(document) {
  const nav = document.createElement("div");
  nav.id = "navbar-root";
  const main = document.createElement("main");
  main.id = "main-content";
  const footer = document.createElement("div");
  footer.id = "footer-root";
  document.body.append(nav, main, footer);
  return { nav, main, footer };
}

function source(file) {
  return fs.readFileSync(path.resolve(process.cwd(), `frontend/${file}`), "utf8");
}

test("About and Contact pages render the shared shell and signed-out links", async () => {
  for (const [pageName, pageFile, scriptFile] of [
    ["About", "about.html", "about.js"],
    ["Contact", "contact.html", "contact.js"],
  ]) {
    const { document, window } = installDomMock(`/${pageFile}`);
    window.__MOTOR_LEDGER_TEST__ = true;
    const { nav, footer } = mountShell(document);
    const page = await import(`../js/pages/${scriptFile}?${pageName.toLowerCase()}-shell-test`);
    if (pageName === "About") page.initAboutPage();
    else page.initContactPage({ documentRef: document, navigate: () => {} });

    assert.ok(nav.querySelector(".navbar"), `${pageName} navbar should render`);
    assert.ok(footer.querySelector(".site-footer"), `${pageName} footer should render`);
    const links = nav.querySelectorAll(".nav-link");
    assert.ok(links.some((link) => link.textContent === "About" && link.href === "about.html"));
    assert.ok(links.some((link) => link.textContent === "Contact" && link.href === "contact.html"));
    assert.ok(links.some((link) => link.getAttribute("aria-current") === "page" && link.href === pageFile));
    assert.ok(footer.querySelectorAll("a").some((link) => link.textContent.includes("About") && link.href === "about.html"));
    assert.ok(footer.querySelectorAll("a").some((link) => link.textContent.includes("Contact") && link.href === "contact.html"));
  }
});

test("both new pages use Motor-Ledger branding without prototype claims", () => {
  for (const file of ["about.html", "contact.html"]) {
    const html = source(file);
    assert.match(html, /<title>(?:About|Contact) \| Motor-Ledger<\/title>/);
    assert.doesNotMatch(html, /Moter-Ledger|SVRSS|academic prototype/i);
  }
});

test("Contact page shows only the provided hotline, email, and Maps location", () => {
  const html = source("contact.html");
  assert.match(html, /href="tel:1919"/);
  assert.match(html, />1919<\/p>/);
  assert.match(html, /href="mailto:motorledger@gmail\.com"/);
  assert.match(html, />motorledger@gmail\.com<\/p>/);
  assert.match(html, /href="https:\/\/maps\.app\.goo\.gl\/963pqP7caa5mRt4n8\?g_st=ic" target="_blank" rel="noopener"/);
  assert.match(html, />Open in Google Maps<\/a>/);
  assert.doesNotMatch(html, /\b(?:Colombo|Kandy|Street|Road|Lane|Avenue|Opening hours)\b/i);
});

test("contact mailto encodes the selected topic and message content", async () => {
  const { buildContactMailto } = await import("../js/pages/contact.js?mailto-helper-test");
  const url = buildContactMailto({
    name: "Asha Perera",
    email: "asha+ledger@example.com",
    topic: "Vehicle record correction",
    message: "Please review plate WP AB-1234 & update the note.\nThank you!",
  });
  const [address, query] = url.split("?");
  const params = new URLSearchParams(query);
  assert.equal(address, "mailto:motorledger@gmail.com");
  assert.equal(params.get("subject"), "[Motor-Ledger] Vehicle record correction");
  assert.equal(params.get("body"), "Name: Asha Perera\nEmail: asha+ledger@example.com\n\nMessage:\nPlease review plate WP AB-1234 & update the note.\nThank you!");
  assert.match(url, /%5BMotor-Ledger%5D/);
  assert.match(url, /%26/);
});

test("contact form blocks empty and invalid values, then navigates to an email draft", async () => {
  const { document, window } = installDomMock("/contact.html");
  window.__MOTOR_LEDGER_TEST__ = true;
  mountShell(document);

  const form = document.createElement("form");
  form.id = "contact-form";
  const controls = {};
  for (const [name, tagName] of [["name", "input"], ["email", "input"], ["topic", "select"], ["message", "textarea"]]) {
    const group = document.createElement("div");
    group.className = "form-group";
    const control = document.createElement(tagName);
    control.name = name;
    control.setAttribute("name", name);
    control.className = "form-control";
    const error = document.createElement("p");
    error.className = "form-error hidden";
    error.id = `${name}-error`;
    group.append(control, error);
    form.appendChild(group);
    controls[name] = { control, error };
  }
  document.body.appendChild(form);

  const navigations = [];
  const page = await import("../js/pages/contact.js?contact-form-test");
  page.initContactPage({ documentRef: document, navigate: (url) => navigations.push(url) });

  let prevented = false;
  form.dispatchEvent({ type: "submit", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(navigations.length, 0);
  for (const field of ["name", "email", "topic", "message"]) {
    assert.equal(controls[field].control.getAttribute("aria-invalid"), "true");
    assert.notEqual(controls[field].error.textContent, "");
  }

  controls.name.control.value = "Asha Perera";
  controls.email.control.value = "not-an-email";
  controls.topic.control.value = "Account help";
  controls.message.control.value = "Please help with my account.";
  form.dispatchEvent({ type: "submit", preventDefault() {} });
  assert.equal(navigations.length, 0);
  assert.equal(controls.email.control.getAttribute("aria-invalid"), "true");

  controls.email.control.value = "asha@example.com";
  form.dispatchEvent({ type: "submit", preventDefault() {} });
  assert.equal(navigations.length, 1);
  assert.match(navigations[0], /^mailto:motorledger@gmail\.com\?/);
});

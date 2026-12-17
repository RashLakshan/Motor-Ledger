import { renderNavbar, renderFooter, createIcon } from "../core/ui.js";

export function initAboutPage({ renderNavbarFn = renderNavbar, renderFooterFn = renderFooter, documentRef = document } = {}) {
  renderNavbarFn(null, { layout: "top" });
  renderFooterFn();
  const mark = documentRef.getElementById("about-shield-icon");
  if (mark) {
    mark.textContent = "";
    mark.appendChild(createIcon("shield", "about-hero-icon"));
  }
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) initAboutPage();

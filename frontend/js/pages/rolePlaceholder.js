import { requireAuth, getHomeUrlForRole } from "../core/authGuard.js";
import { renderNavbar, renderFooter, renderPageHeader, renderApiErrorState } from "../core/ui.js";

const ROLE_BY_PAGE = {
  "police-dashboard.html": ["police_officer"],
  "insurance-dashboard.html": ["insurance_provider"],
  "service-dashboard.html": ["service_provider"],
  "inspection-dashboard.html": ["inspection_provider"],
};

function currentPage() {
  return (window.location.pathname || "").split("/").pop() || "";
}

export async function initRolePlaceholderPage() {
  const page = currentPage();
  const roles = ROLE_BY_PAGE[page] || [];
  const user = await requireAuth(roles, {
    onForbidden: (err) => renderApiErrorState(document.getElementById("page-state"), err, { contextLabel: "dashboard" }),
    onError: (err) => renderApiErrorState(document.getElementById("page-state"), err, { contextLabel: "dashboard", onRetry: () => window.location.reload() }),
  });
  if (!user) return;
  renderNavbar(user);
  renderFooter();
  const titleMap = {
    police_officer: "Police dashboard",
    insurance_provider: "Insurance dashboard",
    service_provider: "Service dashboard",
    inspection_provider: "Inspection dashboard",
  };
  renderPageHeader(document.getElementById("page-header"), {
    title: titleMap[user.role] || "Dashboard",
    subtitle: "Authenticated portal placeholder. Core role workflows will be added in Phase 2.",
    breadcrumbs: [{ label: "Home", href: getHomeUrlForRole(user.role) }, { label: "Dashboard" }],
  });
}

if (typeof window !== "undefined" && !window.__MOTER_LEDGER_TEST__) {
  initRolePlaceholderPage();
}

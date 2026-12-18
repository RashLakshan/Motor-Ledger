import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole, isValidUuid } from "../core/authGuard.js";
import { formatDateTimeSL, formatRemainingTime, getEffectiveAccessStatus } from "../core/formatters.js";
import { createEl, createStatusBadge, renderApiErrorState, renderFooter, renderNavbar, renderPageHeader, renderStateBox, setButtonLoading } from "../core/ui.js";

function q(id) { return document.getElementById(id); }
function text(v, fallback = "—") { return (v === null || v === undefined || v === "") ? fallback : String(v); }

function buildVehicleLink(vehicleId, plate) {
  const params = new URLSearchParams();
  if (isValidUuid(String(vehicleId || ""))) params.set("id", vehicleId);
  if (plate) params.set("plate", plate);
  const qs = params.toString();
  return qs ? `vehicle-details.html?${qs}` : "vehicle-details.html";
}

function renderTable(container, requests) {
  container.textContent = "";
  if (!requests.length) {
    renderStateBox(container, {
      state: "empty",
      title: "No access requests yet",
      message: "When you request access to a vehicle's history, it will appear here.",
      actionLabel: "Search a vehicle",
      actionHref: "index.html",
    });
    return;
  }

  const wrap = createEl("div", "table-wrapper");
  wrap.setAttribute("tabindex", "0");
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", "My access requests");
  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", "My access requests"));
  const thead = createEl("thead");
  const hr = createEl("tr");
  ["Vehicle", "Status", "Requested", "Access/expiry", "Action"].forEach((label) => {
    const th = createEl("th", "", label); th.scope = "col"; hr.appendChild(th);
  });
  thead.appendChild(hr);
  const tbody = createEl("tbody");

  for (const req of requests) {
    const tr = createEl("tr");
    const plate = typeof req.plate_number === "string" ? req.plate_number : "";
    const vehicleLabel = plate || "Vehicle plate unavailable";
    const status = getEffectiveAccessStatus(req.status, req.expires_at);

    const tdVehicle = createEl("td"); tdVehicle.setAttribute("data-label", "Vehicle"); tdVehicle.textContent = vehicleLabel;
    const tdStatus = createEl("td"); tdStatus.setAttribute("data-label", "Status"); tdStatus.appendChild(createStatusBadge(status));
    const tdCreated = createEl("td", "", formatDateTimeSL(req.created_at)); tdCreated.setAttribute("data-label", "Requested");
    const tdExpiry = createEl("td");
    tdExpiry.setAttribute("data-label", "Access/expiry");
    if (status === "pending" && req.expires_at) {
      tdExpiry.textContent = `Request expires ${formatDateTimeSL(req.expires_at)} (${formatRemainingTime(req.expires_at)})`;
    } else if (status === "approved" && req.expires_at) {
      tdExpiry.textContent = `Access ends ${formatDateTimeSL(req.expires_at)} (${formatRemainingTime(req.expires_at)})`;
    } else if (status === "expired") {
      tdExpiry.textContent = "Expired";
    } else {
      tdExpiry.textContent = "—";
    }

    const tdAction = createEl("td"); tdAction.setAttribute("data-label", "Action");
    const link = createEl("a", "btn btn-secondary btn-sm", status === "approved" ? "View history" : "View vehicle");
    link.href = buildVehicleLink(req.vehicle_id, plate);
    tdAction.appendChild(link);

    tr.append(tdVehicle, tdStatus, tdCreated, tdExpiry, tdAction);
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

export async function initMyRequestsPage({ api = apiClient, auth = requireAuth } = {}) {
  const user = await auth(["public_user", "vehicle_owner"], {
    onForbidden: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "my requests" }),
    onError: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "my requests", onRetry: () => window.location.reload() }),
  });
  if (!user) return;
  renderNavbar(user);
  renderFooter(user);
  renderPageHeader(q("page-header"), {
    title: "My access requests",
    subtitle: "Track the status of vehicle history access requests you have submitted.",
    breadcrumbs: [{ label: "Home", href: getHomeUrlForRole(user.role) }, { label: "My requests" }],
  });

  const container = q("requests-state");
  const refreshBtn = q("refresh-btn");
  let loadRevision = 0;
  let refreshLoadCount = 0;
  let hasLoadedData = false;

  async function load({ fromRefresh = false } = {}) {
    const revision = ++loadRevision;
    if (fromRefresh) {
      refreshLoadCount += 1;
      if (refreshLoadCount === 1) setButtonLoading(refreshBtn, true, "Refreshing...");
    }
    if (!hasLoadedData) {
      renderStateBox(container, { state: "loading", title: "Loading requests", message: "Fetching your access requests..." });
    }
    try {
      const requests = await api.get("/access-requests/my-requests");
      if (revision !== loadRevision) return;
      if (!Array.isArray(requests)) {
        throw new ApiError("The access request response was not in the expected format.", 500);
      }
      const list = requests;
      list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      renderTable(container, list);
      hasLoadedData = true;
    } catch (err) {
      if (revision === loadRevision) {
        renderApiErrorState(container, err, { contextLabel: "access requests", onRetry: () => load() });
      }
    } finally {
      if (fromRefresh) {
        refreshLoadCount -= 1;
        if (refreshLoadCount === 0) setButtonLoading(refreshBtn, false);
      }
    }
  }

  refreshBtn?.addEventListener("click", () => load({ fromRefresh: true }));

  await load();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initMyRequestsPage();
}

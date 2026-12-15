import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole } from "../core/authGuard.js";
import { formatDateTimeSL, formatRemainingTime, getEffectiveAccessStatus, isValidUuid } from "../core/formatters.js";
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

async function fetchVehicleMap(requests) {
  const ids = [...new Set((requests || []).map((r) => r.vehicle_id).filter((id) => isValidUuid(String(id || ""))))];
  const entries = await Promise.all(ids.map(async (id) => {
    try {
      const v = await apiClient.get(`/vehicles/${id}`);
      return [String(id), v];
    } catch {
      return [String(id), null];
    }
  }));
  return new Map(entries);
}

function renderTable(container, requests, vehicleMap) {
  container.textContent = "";
  if (!requests.length) {
    renderStateBox(container, { state: "empty", title: "No access requests yet", message: "When you request access to a vehicle's history, it will appear here." });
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
    const vehicle = vehicleMap.get(String(req.vehicle_id));
    const plate = vehicle?.plate_number || "";
    const vehicleLabel = plate ? `${plate}${vehicle?.make ? ` (${vehicle.make} ${vehicle.model || ""})` : ""}` : `Vehicle ID: ${req.vehicle_id}`;
    const status = getEffectiveAccessStatus(req.status, req.expires_at);

    const tdVehicle = createEl("td"); tdVehicle.setAttribute("data-label", "Vehicle"); tdVehicle.textContent = vehicleLabel;
    const tdStatus = createEl("td"); tdStatus.setAttribute("data-label", "Status"); tdStatus.appendChild(createStatusBadge(status));
    const tdCreated = createEl("td", "", formatDateTimeSL(req.created_at)); tdCreated.setAttribute("data-label", "Requested");
    const tdExpiry = createEl("td");
    tdExpiry.setAttribute("data-label", "Access/expiry");
    tdExpiry.textContent = req.expires_at
      ? `${formatDateTimeSL(req.expires_at)} (${formatRemainingTime(req.expires_at)})`
      : (status === "pending" ? "Pending" : "—");

    const tdAction = createEl("td"); tdAction.setAttribute("data-label", "Action");
    const link = createEl("a", "btn btn-secondary btn-sm", "View vehicle");
    link.href = buildVehicleLink(req.vehicle_id, plate);
    tdAction.appendChild(link);

    tr.append(tdVehicle, tdStatus, tdCreated, tdExpiry, tdAction);
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

export async function initMyRequestsPage() {
  const user = await requireAuth(["public_user", "vehicle_owner"], {
    onForbidden: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "my requests" }),
    onError: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "my requests", onRetry: () => window.location.reload() }),
  });
  if (!user) return;
  renderNavbar(user);
  renderFooter();
  renderPageHeader(q("page-header"), {
    title: "My access requests",
    subtitle: "Track the status of vehicle history access requests you have submitted.",
    breadcrumbs: [{ label: "Home", href: getHomeUrlForRole(user.role) }, { label: "My requests" }],
  });

  const container = q("requests-state");
  const refreshBtn = q("refresh-btn");

  async function load() {
    renderStateBox(container, { state: "loading", title: "Loading requests", message: "Fetching your access requests..." });
    try {
      const requests = await apiClient.get("/access-requests/my-requests");
      const list = Array.isArray(requests) ? requests : [];
      list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      const vehicleMap = await fetchVehicleMap(list);
      renderTable(container, list, vehicleMap);
    } catch (err) {
      renderApiErrorState(container, err, { contextLabel: "access requests", onRetry: load });
    }
  }

  refreshBtn?.addEventListener("click", async () => {
    setButtonLoading(refreshBtn, true, "Refreshing...");
    try { await load(); } finally { setButtonLoading(refreshBtn, false); }
  });

  await load();
}

if (typeof window !== "undefined" && !window.__MOTER_LEDGER_TEST__) {
  initMyRequestsPage();
}

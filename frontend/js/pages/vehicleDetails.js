import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole, getRequestedReturnPath, isValidUuid } from "../core/authGuard.js";
import {
  cleanPlate,
  formatDateTimeSL,
  formatDateSL,
  formatEnum,
  formatFuelType,
  formatRemainingTime,
  formatVehicleType,
  getEffectiveAccessStatus,
  isValidPlateNumber,
} from "../core/formatters.js";
import {
  createEl,
  createStatusBadge,
  renderApiErrorState,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  setButtonLoading,
  showToast,
} from "../core/ui.js";

const REQUESTER_ROLES = new Set(["public_user", "vehicle_owner"]);

function q(id) { return document.getElementById(id); }
function text(v, fallback = "—") {
  if (v === null || v === undefined || v === "") return fallback;
  return String(v);
}

function initializeHistoryTabs() {
  const tablist = q("history-tabs");
  const tabs = Array.from(tablist?.querySelectorAll('[role="tab"]') || []);
  if (!tablist || tabs.length === 0) return;

  function activate(tab, moveFocus = false) {
    for (const candidate of tabs) {
      const selected = candidate === tab;
      candidate.setAttribute("aria-selected", String(selected));
      candidate.setAttribute("tabindex", selected ? "0" : "-1");
      const panel = document.getElementById(candidate.getAttribute("aria-controls"));
      panel?.classList.toggle("hidden", !selected);
    }
    if (moveFocus) tab.focus();
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => activate(tab));
  }

  tablist.addEventListener("keydown", (event) => {
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;

    event.preventDefault();
    activate(tabs[nextIndex], true);
  });
}

function readContext() {
  const params = new URLSearchParams(window.location.search || "");
  const id = (params.get("id") || "").trim();
  const plate = cleanPlate(params.get("plate") || "");
  return {
    id: isValidUuid(id) ? id : "",
    plate: isValidPlateNumber(plate) ? plate : "",
  };
}

function renderSummary(container, vehicle) {
  container.textContent = "";
  const grid = createEl("div", "detail-grid");
  const fields = [
    ["Plate number", vehicle.plate_number],
    ["Make", vehicle.make],
    ["Model", vehicle.model],
    ["Year", vehicle.year],
    ["Color", vehicle.color],
    ["Vehicle type", formatVehicleType(vehicle.vehicle_type)],
    ["Fuel type", formatFuelType(vehicle.fuel_type)],
    ["Registration status", formatEnum(vehicle.reg_status)],
  ];
  for (const [label, value] of fields) {
    const item = createEl("div", "detail-item");
    item.append(createEl("div", "detail-label", label), createEl("div", "detail-value", text(value)));
    grid.appendChild(item);
  }
  container.appendChild(grid);
}

function renderTable(container, { caption, columns, rows, emptyTitle, emptyMessage }) {
  container.textContent = "";
  if (!rows.length) {
    renderStateBox(container, { state: "empty", title: emptyTitle, message: emptyMessage });
    return;
  }
  const wrap = createEl("div", "table-wrapper");
  wrap.setAttribute("tabindex", "0");
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", caption);
  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", caption));
  const thead = createEl("thead");
  const hr = createEl("tr");
  for (const c of columns) {
    const th = createEl("th", "", c.label);
    th.scope = "col";
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  const tbody = createEl("tbody");
  for (const row of rows) {
    const tr = createEl("tr");
    for (const c of columns) {
      const td = createEl("td");
      const v = row[c.key];
      if (v instanceof Node) td.appendChild(v);
      else td.textContent = text(v);
      td.setAttribute("data-label", c.label);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

function getErrorState(err, fallbackTitle) {
  const status = Number(err?.status || 0);
  if (status === 403) return { state: "permission-denied", title: "Access not available", message: "You do not have permission to view this information. If you requested access, it may still be pending or expired." };
  if (status === 404) return { state: "not-found", title: "Not found", message: "The requested information was not found." };
  if (status === 401) return { state: "permission-denied", title: "Session expired", message: "Please sign in again." };
  if (status === 400 || status === 422 || status === 409) return { state: "validation", title: "Could not complete request", message: err?.message || "Please check the current state and try again." };
  if (status >= 500 || status === 0) return { state: "network-error", title: fallbackTitle || "Service unavailable", message: err?.message || "Please try again." };
  return { state: "network-error", title: fallbackTitle || "Something went wrong", message: err?.message || "Please try again." };
}

function maskNic(value) {
  const nic = String(value ?? "");
  return nic.length <= 4 ? "****" : `${nic.slice(0, 2)}${"*".repeat(nic.length - 4)}${nic.slice(-2)}`;
}

async function loadPublicVehicle(context, api) {
  // Prefer lookup by plate (public, no auth). Fallback to GET /vehicles/{id} if logged in.
  if (context.plate) {
    return await api.get("/vehicles/lookup", { auth: false, params: { plate_number: context.plate } });
  }
  if (context.id) {
    return await api.get(`/vehicles/${context.id}`);
  }
  throw new ApiError("Missing vehicle identifier", 400);
}

function findRelevantRequest(requests, vehicleId) {
  const matches = (Array.isArray(requests) ? requests : []).filter((r) => String(r.vehicle_id) === String(vehicleId));
  // Prefer active approved, then pending, then most recent.
  const rank = (r) => {
    const s = getEffectiveAccessStatus(r.status, r.expires_at);
    if (s === "approved") return 0;
    if (s === "pending") return 1;
    if (s === "rejected") return 2;
    return 3;
  };
  matches.sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra - rb;
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });
  return matches[0] || null;
}

function renderAccessState(container, actions, { user, request, isCurrentOwner, onRequest }) {
  container.textContent = "";
  actions.textContent = "";
  const role = user?.role;
  const canRequest = REQUESTER_ROLES.has(role);

  if (isCurrentOwner) {
    renderStateBox(container, { state: "success", title: "You own this vehicle", message: "You can view all history sections for this vehicle." });
    return;
  }

  if (request) {
    const status = getEffectiveAccessStatus(request.status, request.expires_at);
    const badgeRow = createEl("div", "badge-row");
    badgeRow.appendChild(createStatusBadge(status));
    container.appendChild(badgeRow);
    const meta = createEl("p", "text-sm mt-2", `Request status: ${formatEnum(status)}.`);
    container.appendChild(meta);
    if (request.created_at) container.appendChild(createEl("p", "text-sm text-muted", `Requested: ${formatDateTimeSL(request.created_at)}`));
    if (request.expires_at) {
      const label = status === "approved" ? "Access ends" : "Expires";
      container.appendChild(createEl("p", "text-sm text-muted", `${label}: ${formatDateTimeSL(request.expires_at)} (${formatRemainingTime(request.expires_at)})`));
    }
    if (status === "approved") {
      renderStateBox(container, { state: "success", title: "Access approved", message: "You have active access. History sections below will load when available." });
      // keep badge/meta above? we replaced; re-render compactly
      container.textContent = "";
      const row = createEl("div", "badge-row"); row.appendChild(createStatusBadge("approved")); container.appendChild(row);
      container.appendChild(createEl("p", "text-sm mt-2", "Your access request is approved."));
      container.appendChild(createEl("p", "text-sm text-muted", `Access ends: ${formatDateTimeSL(request.expires_at)} (${formatRemainingTime(request.expires_at)})`));
      return;
    }
    if (status === "pending") {
      container.textContent = "";
      const row = createEl("div", "badge-row"); row.appendChild(createStatusBadge("pending")); container.appendChild(row);
      container.appendChild(createEl("p", "text-sm mt-2", "Your request is pending owner approval."));
      if (request.expires_at) container.appendChild(createEl("p", "text-sm text-muted", `Request expires: ${formatDateTimeSL(request.expires_at)} (${formatRemainingTime(request.expires_at)})`));
      return;
    }
    if (status === "rejected" || status === "expired") {
      container.textContent = "";
      const row = createEl("div", "badge-row"); row.appendChild(createStatusBadge(status)); container.appendChild(row);
      container.appendChild(createEl("p", "text-sm mt-2", status === "rejected" ? "Your previous request was rejected." : "Your previous request/access has expired."));
      container.appendChild(createEl("p", "text-sm text-muted mt-2", "You can submit a new request if you still need access."));
      if (canRequest) {
        const btn = createEl("button", "btn btn-primary mt-3", "Request access again");
        btn.type = "button";
        btn.addEventListener("click", () => onRequest(btn));
        actions.appendChild(btn);
      }
      return;
    }
  }

  if (!canRequest) {
    const directSections = {
      dmt_admin: "Ownership history",
      police_officer: "Ownership history and accident records",
      insurance_provider: "Insurance records",
      service_provider: "Service records",
      inspection_provider: "Inspection records",
    };
    const sections = directSections[role];
    renderStateBox(container, {
      state: "info",
      title: sections ? "Direct section access" : "History access unavailable",
      message: sections
        ? `Your role can directly view ${sections.toLowerCase()}. Other sections require current ownership or an approved access request.`
        : "Your role cannot submit history access requests or directly view these sections.",
    });
    return;
  }

  renderStateBox(container, { state: "empty", title: "No active access request", message: "Request access to view this vehicle's full history. The owner will need to approve your request." });
  const btn = createEl("button", "btn btn-primary", "Request history access");
  btn.type = "button";
  btn.addEventListener("click", () => onRequest(btn));
  actions.appendChild(btn);
}

async function loadHistorySection({ container, title, loader, columns, mapRow, emptyMessage }) {
  renderStateBox(container, { state: "loading", title: `Loading ${title.toLowerCase()}`, message: "Please wait..." });
  try {
    const data = await loader();
    const rows = (Array.isArray(data) ? data : []).map(mapRow);
    renderTable(container, { caption: title, columns, rows, emptyTitle: `No ${title.toLowerCase()} found`, emptyMessage });
  } catch (err) {
    const s = getErrorState(err, `Could not load ${title.toLowerCase()}`);
    const canRetry = Number(err?.status || 0) === 0 || Number(err?.status || 0) >= 500;
    renderStateBox(container, {
      ...s,
      actionLabel: canRetry ? "Try again" : "",
      onAction: canRetry
        ? () => loadHistorySection({ container, title, loader, columns, mapRow, emptyMessage })
        : null,
    });
  }
}

export async function initVehicleDetailsPage({ api = apiClient, auth = requireAuth } = {}) {
  initializeHistoryTabs();
  const user = await auth([], {
    onForbidden: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "vehicle details" }),
    onError: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "vehicle details", onRetry: () => window.location.reload() }),
  });
  if (!user) return;

  renderNavbar(user);
  renderFooter(user);

  const context = readContext();
  const header = q("page-header");
  renderPageHeader(header, {
    title: "Vehicle details",
    subtitle: "Review vehicle information and request access to history records.",
    breadcrumbs: [
      { label: "Home", href: getHomeUrlForRole(user.role) },
      { label: "Vehicle details" },
    ],
  });

  if (!context.id && !context.plate) {
    renderStateBox(q("page-state"), { state: "validation", title: "Missing vehicle reference", message: "Open this page from a vehicle search or dashboard link.", actionLabel: "Go to search", actionHref: "index.html" });
    return;
  }

  renderStateBox(q("vehicle-summary"), { state: "loading", title: "Loading vehicle", message: "Fetching vehicle summary..." });
  let vehicle;
  try {
    vehicle = await loadPublicVehicle(context, api);
  } catch (err) {
    const status = Number(err?.status || 0);
    if (!context.plate && context.id && status === 403) {
      renderStateBox(q("vehicle-summary"), {
        state: "permission-denied",
        title: "Vehicle summary unavailable",
        message: "This link cannot show the vehicle summary for your account. Open the vehicle by its registration plate from public search.",
        actionLabel: "Go to search",
        actionHref: "index.html",
      });
    } else if (status === 404) {
      renderStateBox(q("vehicle-summary"), {
        state: "not-found",
        title: "Vehicle not found",
        message: "The requested vehicle could not be found.",
        actionLabel: "Go to search",
        actionHref: "index.html",
      });
    } else if (status === 0 || status >= 500) {
      renderStateBox(q("vehicle-summary"), {
        state: "network-error",
        title: "Could not load vehicle summary",
        message: "The vehicle summary could not be loaded. Please try again.",
        actionLabel: "Try again",
        onAction: () => initVehicleDetailsPage({ api, auth }),
      });
    } else {
      renderApiErrorState(q("vehicle-summary"), err, { contextLabel: "vehicle" });
    }
    return;
  }

  if (
    context.id && context.plate &&
    String(vehicle?.id || "").trim().toLowerCase() !== context.id.toLowerCase()
  ) {
    renderStateBox(q("vehicle-summary"), {
      state: "validation",
      title: "Vehicle link does not match",
      message: "This link does not match the vehicle plate. Search again to open the correct vehicle.",
      actionLabel: "Go to search",
      actionHref: "index.html",
    });
    return;
  }
  if (context.plate && cleanPlate(vehicle?.plate_number) !== context.plate) {
    renderStateBox(q("vehicle-summary"), {
      state: "network-error",
      title: "Could not load vehicle summary",
      message: "The returned vehicle did not match the requested plate. Please try again.",
      actionLabel: "Try again",
      onAction: () => initVehicleDetailsPage({ api, auth }),
    });
    return;
  }

  // If we only had plate, capture id for subsequent calls.
  const vehicleId = vehicle?.id || context.id;
  const plate = vehicle?.plate_number || context.plate;
  if (!isValidUuid(String(vehicleId || ""))) {
    renderStateBox(q("vehicle-summary"), { state: "not-found", title: "Vehicle not found", message: "The vehicle identifier was invalid." });
    return;
  }

  renderSummary(q("vehicle-summary"), vehicle);

  let accessRevision = 0;
  let requestInFlight = false;

  async function refreshAccess() {
    const revision = ++accessRevision;
    const container = q("access-state");
    const actions = q("access-actions");
    renderStateBox(container, { state: "loading", title: "Checking access", message: "Checking your access request status..." });
    let myRequest = null;
    let isCurrentOwner = false;
    try {
      if (user.role === "vehicle_owner") {
        const vehicles = await api.get("/vehicles/my-vehicles");
        isCurrentOwner = (Array.isArray(vehicles) ? vehicles : []).some((ownedVehicle) => String(ownedVehicle?.id) === String(vehicleId));
      }
      if (REQUESTER_ROLES.has(user.role)) {
        const mine = await api.get("/access-requests/my-requests");
        myRequest = findRelevantRequest(mine, vehicleId);
      }
    } catch (err) {
      const state = getErrorState(err, "Could not verify history access");
      if (revision === accessRevision) {
        renderStateBox(container, {
          ...state,
          actionLabel: "Try again",
          onAction: () => refreshAndLoadHistory(),
        });
        actions.textContent = "";
      }
      return { ok: false, isCurrentOwner: false, myRequest: null, hasApprovedAccess: false, revision };
    }

    const onRequest = async (btn) => {
      if (requestInFlight) return;
      requestInFlight = true;
      setButtonLoading(btn, true, "Requesting...");
      try {
        const response = await api.post("/access-requests", { vehicle_id: vehicleId });
        if (
          !response || typeof response !== "object" || Array.isArray(response) ||
          String(response.vehicle_id || "") !== String(vehicleId) || response.status !== "pending"
        ) {
          throw new Error("The access request response could not be verified. Please check the current access status.");
        }
        showToast("Access request submitted. The owner will need to approve it.", "success");
        await refreshAndLoadHistory();
      } catch (err) {
        const s = getErrorState(err, "Could not submit request");
        showToast(s.message, "error");
        await refreshAndLoadHistory();
      } finally {
        requestInFlight = false;
        setButtonLoading(btn, false);
      }
    };

    const hasApprovedAccess = Boolean(myRequest && getEffectiveAccessStatus(myRequest.status, myRequest.expires_at) === "approved");
    if (revision === accessRevision) {
      renderAccessState(container, actions, { user, request: myRequest, isCurrentOwner, onRequest });
    }
    return { ok: true, isCurrentOwner, myRequest, hasApprovedAccess, revision };
  }

  async function loadAllHistory(access) {
    const vid = vehicleId;
    const canViewAll = access.isCurrentOwner || access.hasApprovedAccess;
    const canView = {
      ownership: canViewAll || user.role === "dmt_admin" || user.role === "police_officer",
      accidents: canViewAll || user.role === "police_officer",
      insurance: canViewAll || user.role === "insurance_provider",
      services: canViewAll || user.role === "service_provider",
      inspections: canViewAll || user.role === "inspection_provider",
    };
    const sections = [
      {
        key: "ownership",
        container: q("ownership-state"),
        title: "Ownership history",
        loader: () => api.get(`/vehicles/${vid}/ownership-history`),
        columns: [
          { key: "owner_nic", label: "Owner NIC" },
          { key: "start_date", label: "Start date" },
          { key: "end_date", label: "End date" },
        ],
        mapRow: (r) => ({
          owner_nic: access.isCurrentOwner || user.role === "dmt_admin" ? r.owner_nic : maskNic(r.owner_nic),
          start_date: formatDateSL(r.start_date),
          end_date: r.end_date ? formatDateSL(r.end_date) : "Current",
        }),
        emptyMessage: "No ownership history records were found.",
      },

      {
        key: "accidents",
        container: q("accidents-state"),
        title: "Accident records",
        loader: () => api.get(`/accidents/vehicle/${vid}`),
        columns: [
          { key: "incident_date", label: "Incident date" },
          { key: "location", label: "Location" },
          { key: "severity", label: "Severity" },
          { key: "description", label: "Description" },
        ],
        mapRow: (r) => ({
          incident_date: formatDateSL(r.incident_date),
          location: r.location,
          severity: formatEnum(r.severity),
          description: r.description,
        }),
        emptyMessage: "No accident records were found for this vehicle.",
      },

      {
        key: "insurance",
        container: q("insurance-state"),
        title: "Insurance records",
        loader: () => api.get(`/insurances/vehicle/${vid}`),
        columns: [
          { key: "policy_no", label: "Policy no" },
          { key: "coverage_type", label: "Coverage" },
          { key: "valid_from", label: "Valid from" },
          { key: "valid_to", label: "Valid to" },
        ],
        mapRow: (r) => ({
          policy_no: r.policy_no,
          coverage_type: formatEnum(r.coverage_type),
          valid_from: formatDateSL(r.valid_from),
          valid_to: formatDateSL(r.valid_to),
        }),
        emptyMessage: "No insurance records were found for this vehicle.",
      },

      {
        key: "services",
        container: q("services-state"),
        title: "Service records",
        loader: () => api.get(`/service-records/vehicle/${vid}`),
        columns: [
          { key: "service_date", label: "Service date" },
          { key: "mileage", label: "Mileage" },
          { key: "description", label: "Description" },
        ],
        mapRow: (r) => ({
          service_date: formatDateSL(r.service_date),
          mileage: r.mileage ?? "—",
          description: r.description,
        }),
        emptyMessage: "No service records were found for this vehicle.",
      },

      {
        key: "inspections",
        container: q("inspections-state"),
        title: "Inspection records",
        loader: () => api.get(`/inspections/vehicle/${vid}`),
        columns: [
          { key: "inspection_date", label: "Inspection date" },
          { key: "inspection_type", label: "Type" },
          { key: "result", label: "Result" },
          { key: "valid_until", label: "Valid until" },
        ],
        mapRow: (r) => ({
          inspection_date: formatDateSL(r.inspection_date),
          inspection_type: formatEnum(r.inspection_type),
          result: createStatusBadge(r.result),
          valid_until: formatDateSL(r.valid_until),
        }),
        emptyMessage: "No inspection records were found for this vehicle.",
      },
    ];

    await Promise.all(sections.map((section) => {
      if (canView[section.key]) return loadHistorySection(section);
      renderStateBox(section.container, {
        state: "permission-denied",
        title: "History unavailable",
        message: access.ok
          ? "This section requires current ownership, an approved request, or direct role permission."
          : "History access could not be verified. Retry the access check above.",
      });
      return Promise.resolve();
    }));
  }

  async function refreshAndLoadHistory() {
    const access = await refreshAccess();
    if (access.revision !== accessRevision) return;
    await loadAllHistory(access);
  }

  await refreshAndLoadHistory();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initVehicleDetailsPage();
}

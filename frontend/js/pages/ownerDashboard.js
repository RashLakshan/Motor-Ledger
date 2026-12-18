import { apiClient } from "../core/apiClient.js";
import { ApiError } from "../core/apiClient.js";
import { requireAuth } from "../core/authGuard.js";
import {
  formatDateTimeSL,
  formatRemainingTime,
  getEffectiveAccessStatus,
} from "../core/formatters.js";
import {
  createEl,
  createStatusBadge,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  setButtonLoading,
  showToast,
} from "../core/ui.js";

const REFRESH_INTERVAL_MS = 60_000;

export function effectiveRequestStatus(request, now = new Date()) {
  return getEffectiveAccessStatus(request?.status, request?.expires_at, now);
}

export function errorPresentation(error) {
  const status = Number(error?.status || 0);
  if (status === 401) {
    return {
      state: "permission-denied",
      title: "Your session has expired",
      message: "Sign in again to load your owner dashboard.",
    };
  }
  if (status === 403) {
    return {
      state: "permission-denied",
      title: "Access denied",
      message: "Your account is not permitted to view this owner information.",
    };
  }
  if (status === 404) {
    return {
      state: "not-found",
      title: "Owner information not found",
      message: "The requested owner information could not be found. Refresh to check again.",
    };
  }
  if (status === 409) {
    return {
      state: "validation",
      title: "The information changed",
      message: "Refresh the dashboard and check the current request state.",
    };
  }
  if (status === 400 || status === 422) {
    return {
      state: "validation",
      title: "The request could not be processed",
      message: "Check that your owner profile is complete, then refresh or contact the project administrator.",
    };
  }
  if (status >= 500) {
    return {
      state: "network-error",
      title: "The service is temporarily unavailable",
      message: "Try again in a moment. Your account details have not been displayed in this error.",
    };
  }
  if (status === 0 || error?.kind === "network") {
    return {
      state: "network-error",
      title: "Connection problem",
      message: "The dashboard could not reach the service. Check your connection and try again.",
    };
  }
  return {
    state: "network-error",
    title: "Could not load this section",
    message: "Try refreshing the dashboard. No private account details are included here.",
  };
}

function renderError(container, error, retry) {
  const content = errorPresentation(error);
  renderStateBox(container, {
    ...content,
    actionLabel: "Try again",
    onAction: retry,
  });
}

function renderTable(container, { caption, columns, rows }) {
  container.textContent = "";
  const section = createEl("div", "table-section");
  const wrapper = createEl("div", "table-wrapper");
  wrapper.setAttribute("tabindex", "0");
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", caption);
  const table = createEl("table", "data-table");
  const tableCaption = createEl("caption", "sr-only", caption);
  const thead = createEl("thead");
  const headerRow = createEl("tr");

  for (const column of columns) {
    const th = createEl("th", "", column.label);
    th.setAttribute("scope", "col");
    headerRow.appendChild(th);
  }

  thead.appendChild(headerRow);
  const tbody = createEl("tbody");
  for (const row of rows) {
    const tr = createEl("tr");
    for (const column of columns) {
      const td = createEl("td");
      const value = row[column.key];
      if (typeof Node !== "undefined" && value instanceof Node) {
        td.appendChild(value);
      } else {
        td.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
      }
      td.setAttribute("data-label", column.label);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  table.append(tableCaption, thead, tbody);
  wrapper.appendChild(table);
  section.appendChild(wrapper);
  container.appendChild(section);
}

function validArrayOrThrow(value, label) {
  if (!Array.isArray(value)) {
    throw new ApiError(`The ${label} response was not in the expected format.`, 500);
  }
  return value;
}

function vehicleRows(vehicles) {
  return vehicles.map((vehicle) => ({
    plate: (() => {
      const link = createEl("a", "vehicle-record-link", vehicle.plate_number || "Plate unavailable");
      const query = new URLSearchParams({ id: String(vehicle.id || "") });
      if (vehicle.plate_number) query.set("plate", vehicle.plate_number);
      link.href = `vehicle-details.html?${query.toString()}`;
      return link;
    })(),
    vehicle: [vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Vehicle details unavailable",
    year: vehicle.year,
    status: createStatusBadge(vehicle.reg_status),
  }));
}

function requestRows(requests, vehicles, now = new Date(), onRespond = null) {
  const vehiclesById = new Map(vehicles.map((vehicle) => [String(vehicle.id), vehicle]));
  return requests.map((request) => {
    const vehicle = vehiclesById.get(String(request.vehicle_id));
    const status = effectiveRequestStatus(request, now);
    const expiryType = status === "pending"
      ? "Request expires"
      : status === "approved"
        ? "Access ends"
        : status === "rejected"
          ? "No access granted"
          : "Expired";
    const expiry = request.expires_at ? formatDateTimeSL(request.expires_at) : "No expiry provided";
    const expiryDetail = status === "pending" || status === "approved"
      ? `${expiry} (${formatRemainingTime(request.expires_at, now)})`
      : status === "rejected"
        ? "—"
        : expiry;

    let action = "?";
    if (status === "pending" && typeof onRespond === "function") {
      const wrap = document.createElement("div");
      wrap.className = "table-actions";
      const approve = document.createElement("button");
      approve.type = "button";
      approve.className = "btn btn-primary btn-sm";
      approve.textContent = "Approve";
      approve.addEventListener("click", () => onRespond(request, "approve", approve, reject));
      const reject = document.createElement("button");
      reject.type = "button";
      reject.className = "btn btn-danger btn-sm";
      reject.textContent = "Reject";
      reject.addEventListener("click", () => onRespond(request, "reject", reject, approve));
      wrap.append(approve, reject);
      action = wrap;
    } else if (status === "approved") {
      action = "Access granted";
    } else if (status === "rejected") {
      action = "Rejected";
    } else if (status === "expired") {
      action = "Expired";
    }

    return {
      plate: request.plate_number || vehicle?.plate_number || "Vehicle plate unavailable",
      requester: createEl("span", "requester-name", request.requester_name || "Requester name unavailable"),
      created: formatDateTimeSL(request.created_at),
      status: createStatusBadge(status),
      expiry: `${expiryType}: ${expiryDetail}`,
      action,
    };
  });
}

export function createOwnerDashboardController(deps = {}) {
  const client = deps.apiClient || apiClient;
  const auth = deps.requireAuth || requireAuth;
  const ui = {
    createEl: deps.createEl || createEl,
    createStatusBadge: deps.createStatusBadge || createStatusBadge,
    renderFooter: deps.renderFooter || renderFooter,
    renderNavbar: deps.renderNavbar || renderNavbar,
    renderPageHeader: deps.renderPageHeader || renderPageHeader,
    renderStateBox: deps.renderStateBox || renderStateBox,
    setButtonLoading: deps.setButtonLoading || setButtonLoading,
    showToast: deps.showToast || showToast,
  };
  const doc = deps.document || document;
  let refreshInFlight = false;
  let vehicles = [];
  let requests = [];
  let vehiclesLoaded = false;
  let requestsLoaded = false;
  let ownerAuthorized = false;
  let refreshQueued = false;
  const decisionsInFlight = new Set();
  const decisionUpdates = new Map();

  const el = (id) => doc.getElementById(id);
  const setCount = (id, value) => {
    const target = el(id);
    if (target) target.textContent = String(value);
  };

  function showAccessError(error) {
    renderError(el("access-state"), error, () => initialize());
  }

  function renderVehicles() {
    const target = el("vehicles-state");
    if (!target) return;
    if (!vehiclesLoaded) return;
    if (vehicles.length === 0) {
      ui.renderStateBox(target, {
        state: "empty",
        title: "No linked vehicles found",
        message: "Vehicles appear here when the active ownership record matches your account NIC. Contact the project administrator if you expect a vehicle to be listed.",
      });
      setCount("vehicle-count", 0);
      return;
    }
    renderTable(target, {
      caption: "Vehicles linked to your owner account",
      columns: [
        { key: "plate", label: "Plate number" },
        { key: "vehicle", label: "Vehicle" },
        { key: "year", label: "Year" },
        { key: "status", label: "Registration status" },
      ],
      rows: vehicleRows(vehicles),
    });
    setCount("vehicle-count", vehicles.length);
  }

  async function handleRequestDecision(request, decision, clickedBtn, otherBtn) {
    const requestId = String(request.id);
    if (decisionsInFlight.has(requestId)) return;
    const label = decision === "approve" ? "approve" : "reject";
    const ok = window.confirm(`Are you sure you want to ${label} this access request?${decision === "approve" ? " Approval grants 24-hour history access." : ""}`);
    if (!ok) return;
    decisionsInFlight.add(requestId);
    ui.setButtonLoading(clickedBtn, true, label === "approve" ? "Approving..." : "Rejecting...");
    if (otherBtn) otherBtn.disabled = true;
    let refreshAfterDecision = false;
    try {
      const updated = await client.patch(`/access-requests/${request.id}`, { decision });
      const expectedStatus = decision === "approve" ? "approved" : "rejected";
      if (!updated || typeof updated !== "object" || String(updated.id) !== requestId || updated.status !== expectedStatus) {
        refreshAfterDecision = true;
        throw new Error("The server response did not confirm this request decision. The request will be refreshed.");
      }
      decisionUpdates.set(requestId, updated);
      requests = requests.map((item) => String(item.id) === requestId ? { ...item, ...updated } : item);
      ui.setButtonLoading(clickedBtn, false);
      if (otherBtn) otherBtn.disabled = false;
      renderRequests();
      ui.showToast(decision === "approve" ? "Access request approved (24-hour access granted)." : "Access request rejected.", "success");
      refreshAfterDecision = true;
    } catch (error) {
      const alreadyAnswered = Number(error?.status) === 400 && /cannot respond to a request with status/i.test(String(error?.message || ""));
      const message = alreadyAnswered ? error.message : errorPresentation(error).message;
      ui.showToast(message || "Could not update the request.", "error");
      ui.setButtonLoading(clickedBtn, false);
      if (otherBtn) otherBtn.disabled = false;
      if (alreadyAnswered) refreshAfterDecision = true;
    } finally {
      decisionsInFlight.delete(requestId);
    }
    if (refreshAfterDecision) {
      // A refresh already in flight may contain pre-decision data; queue a fresh read.
      void refresh({ queueIfBusy: true });
    }
  }

  function renderRequests() {
    const target = el("requests-state");
    if (!target || !requestsLoaded) return;
    if (requests.length === 0) {
      ui.renderStateBox(target, {
        state: "empty",
        title: "No incoming requests",
        message: "New history requests for your linked vehicles will appear here.",
      });
      setCount("request-count", 0);
      setCount("pending-count", 0);
      return;
    }
    const now = new Date();
    const rows = requestRows(requests, vehicles, now, handleRequestDecision);
    renderTable(target, {
      caption: "Incoming history access requests",
      columns: [
        { key: "plate", label: "Vehicle plate" },
        { key: "requester", label: "Requester" },
        { key: "created", label: "Requested" },
        { key: "status", label: "Status" },
        { key: "expiry", label: "Expiry" },
        { key: "action", label: "Action" },
      ],
      rows,
    });
    setCount("request-count", requests.length);
    setCount("pending-count", requests.filter((request) => effectiveRequestStatus(request, now) === "pending").length);
  }

  async function loadSection(path, target, onSuccess, label, isLoaded) {
    const wasLoaded = isLoaded();
    if (!wasLoaded) {
      ui.renderStateBox(target, {
        state: "loading",
        title: `Loading ${label}`,
        message: "Please wait while the latest information is checked.",
      });
    }
    try {
      let data = validArrayOrThrow(await client.get(path), label);
      if (label === "incoming requests") {
        data = data.map((request) => {
          const update = decisionUpdates.get(String(request.id));
          return update ? { ...request, ...update } : request;
        });
      }
      onSuccess(data);
      return { ok: true, wasLoaded };
    } catch (error) {
      if (!wasLoaded) renderError(target, error, () => refresh());
      return { ok: false, error, wasLoaded };
    }
  }

  async function refresh({ background = false, queueIfBusy = false } = {}) {
    if (!ownerAuthorized || (background && decisionsInFlight.size > 0)) return;
    if (refreshInFlight) {
      if (queueIfBusy) refreshQueued = true;
      return;
    }
    refreshInFlight = true;
    const refreshStatus = el("refresh-status");
    if (refreshStatus) refreshStatus.textContent = "Refreshing owner information…";
    try {
      const vehicleTask = loadSection("/vehicles/my-vehicles", el("vehicles-state"), (data) => {
        vehicles = data;
        vehiclesLoaded = true;
        renderVehicles();
        if (requestsLoaded) renderRequests();
      }, "vehicles", () => vehiclesLoaded);
      const requestTask = loadSection("/access-requests/incoming", el("requests-state"), (data) => {
        requests = data;
        requestsLoaded = true;
        renderRequests();
      }, "incoming requests", () => requestsLoaded);
      const [vehicleResult, requestResult] = await Promise.all([vehicleTask, requestTask]);
      const errorRoot = el("access-state");
      if (errorRoot) errorRoot.textContent = "";
      if (refreshStatus) {
        if (vehicleResult.ok && requestResult.ok) {
          refreshStatus.textContent = `Information refreshed ${formatDateTimeSL(new Date().toISOString())} Sri Lanka time.`;
        } else {
          const failures = [];
          if (!vehicleResult.ok) failures.push(vehicleResult.wasLoaded ? "Vehicles could not be refreshed." : "Vehicles could not be loaded.");
          if (!requestResult.ok) failures.push(requestResult.wasLoaded ? "Incoming requests could not be refreshed." : "Incoming requests could not be loaded.");
          refreshStatus.textContent = `${failures.join(" ")} Review the affected section and try again.`;
        }
      }
    } finally {
      refreshInFlight = false;
      if (refreshQueued) {
        refreshQueued = false;
        void refresh();
      }
    }
  }

  async function initialize() {
    const header = el("page-header");
    if (!header) return;
    try {
      const user = await auth(["vehicle_owner"], {
        redirectOnWrongRole: false,
        onForbidden: (error) => showAccessError(error),
        onError: (error) => showAccessError(error),
      });
      if (!user) return;
      if (user.role !== "vehicle_owner") {
        showAccessError(new ApiError("This account does not have vehicle owner access.", 403));
        return;
      }
      ownerAuthorized = true;
      ui.renderNavbar(user);
      ui.renderFooter(user);
      ui.renderPageHeader(header, {
        title: "Owner dashboard",
        subtitle: user.full_name ? `Welcome, ${user.full_name}. Review your linked vehicles and incoming history requests.` : "Review your linked vehicles and incoming history requests.",
        breadcrumbs: [{ label: "Owner dashboard" }],
        actions: [{ label: "Refresh information", variant: "secondary", icon: "clock", onClick: refresh }],
      });
      await refresh();
    } catch (error) {
      showAccessError(error);
    }
  }

  return { initialize, refresh };
}

if (typeof document !== "undefined" && document.getElementById("page-header")) {
  const controller = createOwnerDashboardController();
  controller.initialize();

  window.addEventListener("focus", () => controller.refresh({ background: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") controller.refresh({ background: true });
  });
  window.setInterval(() => {
    if (document.visibilityState === "visible") controller.refresh({ background: true });
  }, REFRESH_INTERVAL_MS);
}

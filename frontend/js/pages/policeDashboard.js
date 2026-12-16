/**
 * Police Officer Dashboard Controller
 * Handles authentication, vehicle lookup, 5-tab history viewing,
 * and accident report management (create, list, edit, delete).
 */
import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth } from "../core/authGuard.js";
import {
  createEl,
  createBadge,
  createStatusBadge,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  renderApiErrorState,
  showToast,
  showAlert,
  clearAlert,
  setButtonLoading,
  setFieldError,
  clearFormErrors,
  applyApiValidationErrors,
} from "../core/ui.js";
import {
  formatDateTimeSL,
  formatDateSL,
  formatEnum,
  cleanPlate,
  getBadgeVariant,
} from "../core/formatters.js";

const state = {
  currentUser: null,
  currentVehicle: null,
  activeHistoryTab: "ownership",
  isSearching: false,
  isSavingAccident: false,
  deletingAccidentId: null,
  lookupToken: 0,
  initialized: false,
};

const dom = {};

/**
 * Caches all required DOM element references.
 */
function cacheDom() {
  dom.pageHeader = document.getElementById("page-header");
  dom.pageState = document.getElementById("page-state");
  dom.alertBanner = document.getElementById("police-alert-banner");
  dom.btnRefreshMyAccidents = document.getElementById("btn-refresh-my-accidents");

  // Search
  dom.searchForm = document.getElementById("vehicle-search-form");
  dom.searchPlateInput = document.getElementById("search-plate-input");
  dom.btnSearchVehicle = document.getElementById("btn-search-vehicle");
  dom.btnClearSearch = document.getElementById("btn-clear-search");
  dom.searchLoading = document.getElementById("search-loading");
  dom.searchError = document.getElementById("search-error");

  // Vehicle Details
  dom.vehicleDetailsSection = document.getElementById("vehicle-details-section");
  dom.vehiclePlateSubtitle = document.getElementById("vehicle-plate-subtitle");
  dom.vehicleRegStatusBadge = document.getElementById("vehicle-reg-status-badge");
  dom.vehicleDetailsLoading = document.getElementById("vehicle-details-loading");
  dom.vehicleDetailsError = document.getElementById("vehicle-details-error");
  dom.vehicleDetailsContent = document.getElementById("vehicle-details-content");

  // History Tabs
  dom.vehicleHistorySection = document.getElementById("vehicle-history-section");
  dom.historyTabButtons = document.querySelectorAll("[data-history-tab]");

  // Accident Form
  dom.accidentFormSection = document.getElementById("accident-form-section");
  dom.accidentFormHeading = document.getElementById("accident-form-heading");
  dom.accidentFormBanner = document.getElementById("accident-form-banner");
  dom.accidentForm = document.getElementById("accident-form");
  dom.accidentEditId = document.getElementById("accident-edit-id");
  dom.accidentIncidentDate = document.getElementById("accident-incident-date");
  dom.accidentLocation = document.getElementById("accident-location");
  dom.accidentSeverity = document.getElementById("accident-severity");
  dom.accidentReportNo = document.getElementById("accident-report-no");
  dom.accidentDescription = document.getElementById("accident-description");
  dom.btnSaveAccident = document.getElementById("btn-save-accident");
  dom.btnCancelEdit = document.getElementById("btn-cancel-edit");

  // My Accidents
  dom.myAccidentsCount = document.getElementById("my-accidents-count");
}

/**
 * Toggles loading, empty, error, and list visibility for a section.
 * @param {string} prefix Element ID prefix (e.g. "ownership", "my-accidents")
 * @param {"loading"|"empty"|"error"|"ready"} mode
 * @param {string} errorMessage
 */
function setSectionState(prefix, mode, errorMessage = "") {
  const loadingEl = document.getElementById(`${prefix}-loading`);
  const emptyEl = document.getElementById(`${prefix}-empty`);
  const errorEl = document.getElementById(`${prefix}-error`);
  const listEl = document.getElementById(`${prefix}-list`);

  if (loadingEl) loadingEl.classList.toggle("hidden", mode !== "loading");
  if (emptyEl) emptyEl.classList.toggle("hidden", mode !== "empty");
  if (errorEl) {
    errorEl.classList.toggle("hidden", mode !== "error");
    errorEl.textContent = mode === "error" ? errorMessage : "";
  }
  if (listEl) listEl.classList.toggle("hidden", mode !== "ready");
}

/**
 * Safely builds a responsive HTML table using textContent / DOM nodes.
 * @param {string[]} headers
 * @param {Array<Array<string|Node>>} rows
 * @param {string} [captionText]
 * @returns {HTMLDivElement}
 */
function createSafeTable(headers, rows, captionText = "Police dashboard records") {
  const wrap = createEl("div", "table-wrapper");
  wrap.setAttribute("tabindex", "0");
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", captionText);

  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", captionText));
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");

  headers.forEach((h) => {
    const th = createEl("th", "", h);
    th.scope = "col";
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  rows.forEach((rowCells) => {
    const tr = document.createElement("tr");
    rowCells.forEach((cell) => {
      const td = document.createElement("td");
      if (cell instanceof Node) {
        td.appendChild(cell);
      } else {
        td.textContent = cell !== null && cell !== undefined && cell !== "" ? String(cell) : "—";
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/**
 * Extracts a user-friendly error message from an ApiError or generic Error.
 */
function getErrorMessage(err, fallback = "An unexpected error occurred.") {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Your session has expired. Please sign in again.";
    if (err.status === 403) return "Permission denied.";
    if (err.status === 404) return "Not found.";
    if (err.status >= 500) return "The service is temporarily unavailable. Please try again shortly.";
    if (err.status === 0 || err.kind === "network") {
      return "Could not connect to the service. Check your connection and try again.";
    }
    return err.message || fallback;
  }
  return fallback;
}

/**
 * Switches the active vehicle history tab panel.
 */
function switchHistoryTab(tabName) {
  state.activeHistoryTab = tabName;

  dom.historyTabButtons.forEach((btn) => {
    const isActive = btn.dataset.historyTab === tabName;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });

  const allTabs = ["ownership", "insurance", "service", "inspection", "accidents"];
  allTabs.forEach((name) => {
    const panel = document.getElementById(`tab-panel-${name}`);
    if (panel) {
      panel.classList.toggle("hidden", name !== tabName);
    }
  });
}

/**
 * Binds all UI event listeners once.
 */
function bindEvents() {
  if (state.initialized) return;
  state.initialized = true;

  if (dom.historyTabButtons) {
    dom.historyTabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        switchHistoryTab(btn.dataset.historyTab);
      });
    });
  }

  if (dom.searchForm) {
    dom.searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      handleVehicleSearch();
    });
  }

  if (dom.btnClearSearch) {
    dom.btnClearSearch.addEventListener("click", () => {
      state.lookupToken += 1;
      if (dom.searchPlateInput) dom.searchPlateInput.value = "";
      clearFormErrors(dom.searchForm);
      clearAlert(dom.searchError);
      state.currentVehicle = null;
      resetVehicleSections();
    });
  }

  if (dom.accidentForm) {
    dom.accidentForm.addEventListener("submit", (e) => {
      e.preventDefault();
      handleAccidentSubmit();
    });
  }

  if (dom.btnCancelEdit) {
    dom.btnCancelEdit.addEventListener("click", () => {
      cancelEditAccident();
    });
  }

  if (dom.btnRefreshMyAccidents) {
    dom.btnRefreshMyAccidents.addEventListener("click", () => {
      loadMyAccidents();
    });
  }
}

function setTextById(id, value, fallback = "—") {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = value !== null && value !== undefined && value !== "" ? String(value) : fallback;
}

function resetVehicleSections() {
  if (dom.vehicleDetailsSection) dom.vehicleDetailsSection.classList.add("hidden");
  if (dom.vehicleHistorySection) dom.vehicleHistorySection.classList.add("hidden");
  if (dom.accidentFormSection && !dom.accidentEditId?.value.trim()) {
    dom.accidentFormSection.classList.add("hidden");
  }
  clearAlert(dom.vehicleDetailsError);
  if (dom.vehicleRegStatusBadge) dom.vehicleRegStatusBadge.textContent = "";
  setTextById("vehicle-plate-subtitle", "—");
  [
    "detail-make-model",
    "detail-year",
    "detail-type",
    "detail-color",
    "detail-fuel",
    "detail-vin",
    "detail-engine",
    "detail-owner-name",
    "detail-owner-contact",
  ].forEach((id) => setTextById(id, "—"));

  ["ownership", "insurance", "service", "inspection", "accidents"].forEach((tab) => {
    const listEl = document.getElementById(`${tab}-list`);
    if (listEl) listEl.textContent = "";
    setSectionState(tab, "empty");
  });
}

function renderVehicleDetails(vehicle) {
  setTextById("vehicle-plate-subtitle", vehicle.plate_number || "—");
  if (dom.vehicleRegStatusBadge) {
    dom.vehicleRegStatusBadge.textContent = "";
    if (vehicle.registration_status) {
      dom.vehicleRegStatusBadge.appendChild(createStatusBadge(vehicle.registration_status));
    }
  }

  const makeModel = [vehicle.make, vehicle.model].filter(Boolean).join(" ");
  setTextById("detail-make-model", makeModel);
  setTextById("detail-year", vehicle.year);
  setTextById("detail-type", vehicle.vehicle_type ? formatEnum(vehicle.vehicle_type) : "—");
  setTextById("detail-color", vehicle.color);
  setTextById("detail-fuel", vehicle.fuel_type ? formatEnum(vehicle.fuel_type) : "—");
  setTextById("detail-vin", vehicle.vin);
  setTextById("detail-engine", vehicle.engine_number);

  const ownerName = vehicle.current_owner?.full_name || vehicle.owner_name || vehicle.current_owner?.owner_nic || vehicle.owner_nic;
  const ownerContact = vehicle.current_owner?.phone || vehicle.owner_phone || vehicle.current_owner?.email;
  setTextById("detail-owner-name", ownerName);
  setTextById("detail-owner-contact", ownerContact);
}

async function loadHistoryTab(tabKey, endpoint, headers, mapRow, caption, requestToken) {
  const listEl = document.getElementById(`${tabKey}-list`);
  if (listEl) listEl.textContent = "";
  setSectionState(tabKey, "loading");

  try {
    const records = await apiClient.get(endpoint);
    if (requestToken !== state.lookupToken) return;

    if (!Array.isArray(records) || records.length === 0) {
      setSectionState(tabKey, "empty");
      return;
    }

    const rows = records.map(mapRow);
    if (listEl) {
      listEl.appendChild(createSafeTable(headers, rows, caption));
    }
    setSectionState(tabKey, "ready");
  } catch (err) {
    if (requestToken !== state.lookupToken) return;
    setSectionState(tabKey, "error", getErrorMessage(err, `Failed to load ${tabKey} history.`));
  }
}

async function loadAllHistoryTabs(vehicleId, requestToken) {
  await Promise.all([
    loadHistoryTab(
      "ownership",
      `/vehicles/${vehicleId}/ownership-history`,
      ["Owner NIC", "Start Date", "End Date"],
      (r) => [
        r.owner_nic,
        formatDateSL(r.start_date),
        r.end_date ? formatDateSL(r.end_date) : "Current",
      ],
      "Ownership history",
      requestToken
    ),
    loadHistoryTab(
      "insurance",
      `/insurances/vehicle/${vehicleId}`,
      ["Policy No", "Coverage", "Valid From", "Valid To"],
      (r) => [
        r.policy_no,
        r.coverage_type ? formatEnum(r.coverage_type) : "—",
        formatDateSL(r.valid_from),
        formatDateSL(r.valid_to),
      ],
      "Insurance history",
      requestToken
    ),
    loadHistoryTab(
      "service",
      `/service-records/vehicle/${vehicleId}`,
      ["Service Date", "Mileage (km)", "Description"],
      (r) => [
        formatDateSL(r.service_date),
        r.mileage ?? "—",
        r.description,
      ],
      "Service history",
      requestToken
    ),
    loadHistoryTab(
      "inspection",
      `/inspections/vehicle/${vehicleId}`,
      ["Inspection Date", "Type", "Result", "Valid Until"],
      (r) => [
        formatDateSL(r.inspection_date),
        r.inspection_type ? formatEnum(r.inspection_type) : "—",
        r.result ? createStatusBadge(r.result) : "—",
        formatDateSL(r.valid_until),
      ],
      "Inspection history",
      requestToken
    ),
    loadHistoryTab(
      "accidents",
      `/accidents/vehicle/${vehicleId}`,
      ["Incident Date", "Location", "Severity", "Description"],
      (r) => [
        formatDateSL(r.incident_date),
        r.location,
        r.severity ? createStatusBadge(r.severity) : "—",
        r.description,
      ],
      "Accident history",
      requestToken
    ),
  ]);
}

/**
 * Loads full vehicle details (GET /vehicles/{id}) and all 5 history tabs.
 * @param {string} vehicleId
 */
async function onVehicleFound(vehicleId) {
  const requestToken = ++state.lookupToken;

  if (dom.vehicleDetailsSection) dom.vehicleDetailsSection.classList.remove("hidden");
  if (dom.vehicleHistorySection) dom.vehicleHistorySection.classList.remove("hidden");
  clearAlert(dom.vehicleDetailsError);
  if (dom.vehicleDetailsLoading) dom.vehicleDetailsLoading.classList.remove("hidden");
  if (dom.vehicleDetailsContent) dom.vehicleDetailsContent.classList.add("hidden");

  try {
    const vehicle = await apiClient.get(`/vehicles/${vehicleId}`);
    if (requestToken !== state.lookupToken) return;

    state.currentVehicle = vehicle;
    renderVehicleDetails(vehicle);
    if (dom.vehicleDetailsContent) dom.vehicleDetailsContent.classList.remove("hidden");
    if (dom.accidentFormSection) dom.accidentFormSection.classList.remove("hidden");

    await loadAllHistoryTabs(vehicleId, requestToken);
  } catch (err) {
    if (requestToken !== state.lookupToken) return;
    showAlert(dom.vehicleDetailsError, getErrorMessage(err, "Failed to load vehicle details."), "error");
  } finally {
    if (requestToken === state.lookupToken && dom.vehicleDetailsLoading) {
      dom.vehicleDetailsLoading.classList.add("hidden");
    }
  }
}

/**
 * Handles vehicle registration number search via GET /vehicles/lookup.
 */
async function handleVehicleSearch() {
  if (state.isSearching) return;

  state.lookupToken += 1;
  clearFormErrors(dom.searchForm);
  clearAlert(dom.searchError);
  const rawPlate = dom.searchPlateInput ? dom.searchPlateInput.value : "";
  const plate = cleanPlate(rawPlate);

  if (!plate) {
    setFieldError(dom.searchPlateInput, "Please enter a vehicle registration number.");
    showAlert(dom.searchError, "Please enter a vehicle registration number.", "error");
    return;
  }

  if (plate.length > 20) {
    setFieldError(dom.searchPlateInput, "Registration number must be 20 characters or fewer.");
    showAlert(dom.searchError, "Registration number must be 20 characters or fewer.", "error");
    return;
  }

  state.isSearching = true;
  if (dom.searchLoading) dom.searchLoading.classList.remove("hidden");
  setButtonLoading(dom.btnSearchVehicle, true, "Searching...");

  try {
    const vehicle = await apiClient.get(
      `/vehicles/lookup?plate_number=${encodeURIComponent(plate)}`,
      { auth: false }
    );

    state.currentVehicle = vehicle;
    showToast(`Vehicle found: ${vehicle.plate_number || plate}`, "success");

    if (vehicle && vehicle.id) {
      await onVehicleFound(vehicle.id);
    }
  } catch (err) {
    state.currentVehicle = null;
    if (err instanceof ApiError && err.status === 404) {
      showAlert(dom.searchError, `No vehicle found with plate "${plate}".`, "error");
    } else {
      showAlert(dom.searchError, getErrorMessage(err, "Failed to look up vehicle."), "error");
    }
  } finally {
    state.isSearching = false;
    if (dom.searchLoading) dom.searchLoading.classList.add("hidden");
    setButtonLoading(dom.btnSearchVehicle, false);
  }
}

function toDateTimeLocalValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function startEditAccident(record) {
  if (!dom.accidentForm) return;
  clearFormErrors(dom.accidentForm);
  clearAlert(dom.accidentFormBanner);

  if (dom.accidentEditId) dom.accidentEditId.value = record.id || "";
  if (dom.accidentFormHeading) dom.accidentFormHeading.textContent = "Edit Accident Report";
  if (dom.btnSaveAccident) dom.btnSaveAccident.textContent = "Save Changes";
  if (dom.btnCancelEdit) dom.btnCancelEdit.classList.remove("hidden");

  if (dom.accidentIncidentDate) dom.accidentIncidentDate.value = toDateTimeLocalValue(record.incident_date);
  if (dom.accidentLocation) dom.accidentLocation.value = record.location || "";
  if (dom.accidentSeverity) dom.accidentSeverity.value = record.severity || "";
  if (dom.accidentReportNo) dom.accidentReportNo.value = record.police_report_no || "";
  if (dom.accidentDescription) dom.accidentDescription.value = record.description || "";

  if (dom.accidentFormSection) {
    dom.accidentFormSection.classList.remove("hidden");
    dom.accidentFormSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function cancelEditAccident() {
  if (dom.accidentEditId) dom.accidentEditId.value = "";
  if (dom.accidentForm) {
    dom.accidentForm.reset();
    clearFormErrors(dom.accidentForm);
  }
  clearAlert(dom.accidentFormBanner);
  if (dom.accidentFormHeading) dom.accidentFormHeading.textContent = "Log New Accident";
  if (dom.btnSaveAccident) dom.btnSaveAccident.textContent = "Save Accident";
  if (dom.btnCancelEdit) dom.btnCancelEdit.classList.add("hidden");
  if (!state.currentVehicle && dom.accidentFormSection) {
    dom.accidentFormSection.classList.add("hidden");
  }
}

async function handleDeleteAccident(record, deleteBtn) {
  if (state.deletingAccidentId) return;
  const confirmed = window.confirm("Are you sure you want to delete this accident report? This action cannot be undone.");
  if (!confirmed) return;

  state.deletingAccidentId = record.id;
  setButtonLoading(deleteBtn, true, "Deleting...");

  try {
    await apiClient.delete(`/accidents/${record.id}`);
    showToast("Accident report deleted.", "success");

    if (dom.accidentEditId && dom.accidentEditId.value === record.id) {
      cancelEditAccident();
    }

    const refreshes = [loadMyAccidents()];
    if (state.currentVehicle?.id && state.currentVehicle.id === record.vehicle_id) {
      refreshes.push(
        loadHistoryTab(
          "accidents",
          `/accidents/vehicle/${state.currentVehicle.id}`,
          ["Incident Date", "Location", "Severity", "Description"],
          (r) => [
            formatDateSL(r.incident_date),
            r.location,
            r.severity ? createStatusBadge(r.severity) : "—",
            r.description,
          ],
          "Accident history",
          state.lookupToken
        )
      );
    }
    await Promise.all(refreshes);
  } catch (err) {
    showToast(getErrorMessage(err, "Failed to delete accident report."), "error");
  } finally {
    state.deletingAccidentId = null;
    setButtonLoading(deleteBtn, false);
  }
}

async function handleAccidentSubmit() {
  if (state.isSavingAccident) return;

  clearFormErrors(dom.accidentForm);
  clearAlert(dom.accidentFormBanner);

  const editId = dom.accidentEditId ? dom.accidentEditId.value.trim() : "";
  const isEdit = Boolean(editId);
  const vehicleId = state.currentVehicle?.id;
  if (!isEdit && !vehicleId) {
    showAlert(dom.accidentFormBanner, "Please look up and select a vehicle first.", "error");
    return;
  }

  const incidentDateRaw = dom.accidentIncidentDate ? dom.accidentIncidentDate.value.trim() : "";
  const location = dom.accidentLocation ? dom.accidentLocation.value.trim() : "";
  const severity = dom.accidentSeverity ? dom.accidentSeverity.value.trim() : "";
  const reportNo = dom.accidentReportNo ? dom.accidentReportNo.value.trim() : "";
  const description = dom.accidentDescription ? dom.accidentDescription.value.trim() : "";

  let hasError = false;
  if (!incidentDateRaw || Number.isNaN(Date.parse(incidentDateRaw))) {
    setFieldError(dom.accidentIncidentDate, "Valid incident date and time are required.");
    hasError = true;
  }
  if (!location) {
    setFieldError(dom.accidentLocation, "Location is required.");
    hasError = true;
  }
  if (!severity) {
    setFieldError(dom.accidentSeverity, "Severity is required.");
    hasError = true;
  }
  if (!description) {
    setFieldError(dom.accidentDescription, "Description is required.");
    hasError = true;
  }
  if (hasError) return;

  const basePayload = {
    incident_date: new Date(incidentDateRaw).toISOString(),
    location,
    severity,
    description,
    police_report_no: reportNo || null,
  };

  state.isSavingAccident = true;
  setButtonLoading(dom.btnSaveAccident, true, isEdit ? "Updating..." : "Saving...");

  try {
    if (isEdit) {
      await apiClient.patch(`/accidents/${editId}`, basePayload);
      showToast("Accident report updated successfully.", "success");
      cancelEditAccident();
    } else {
      await apiClient.post("/accidents", { vehicle_id: vehicleId, ...basePayload });
      showToast("Accident report logged successfully.", "success");
      if (dom.accidentForm) dom.accidentForm.reset();
    }

    const refreshes = [loadMyAccidents()];
    if (state.currentVehicle?.id) {
      refreshes.push(
        loadHistoryTab(
          "accidents",
          `/accidents/vehicle/${state.currentVehicle.id}`,
          ["Incident Date", "Location", "Severity", "Description"],
          (r) => [
            formatDateSL(r.incident_date),
            r.location,
            r.severity ? createStatusBadge(r.severity) : "—",
            r.description,
          ],
          "Accident history",
          state.lookupToken
        )
      );
    }
    await Promise.all(refreshes);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 400 || err.status === 422)) {
      applyApiValidationErrors(dom.accidentForm, err);
    }
    showAlert(
      dom.accidentFormBanner,
      getErrorMessage(err, isEdit ? "Failed to update accident report." : "Failed to log accident report."),
      "error"
    );
  } finally {
    state.isSavingAccident = false;
    setButtonLoading(dom.btnSaveAccident, false);
  }
}

async function loadMyAccidents() {
  const listEl = document.getElementById("my-accidents-list");
  if (listEl) listEl.textContent = "";
  setSectionState("my-accidents", "loading");

  try {
    const records = await apiClient.get("/accidents/my-accidents");
    const count = Array.isArray(records) ? records.length : 0;
    if (dom.myAccidentsCount) dom.myAccidentsCount.textContent = String(count);

    if (!Array.isArray(records) || records.length === 0) {
      setSectionState("my-accidents", "empty");
      return;
    }

    const rows = records.map((r) => {
      const isOwner = Boolean(state.currentUser?.id && String(r.created_by) === String(state.currentUser.id));
      const actionsWrap = createEl("div", "flex-gap");
      const editBtn = createEl("button", "btn btn-secondary btn-sm", "Edit");
      editBtn.type = "button";
      editBtn.disabled = !isOwner;
      if (isOwner) {
        editBtn.addEventListener("click", () => startEditAccident(r));
      } else {
        editBtn.title = "Only the reporting officer can edit this record";
      }

      const deleteBtn = createEl("button", "btn btn-danger btn-sm", "Delete");
      deleteBtn.type = "button";
      deleteBtn.disabled = !isOwner;
      if (isOwner) {
        deleteBtn.addEventListener("click", () => handleDeleteAccident(r, deleteBtn));
      } else {
        deleteBtn.title = "Only the reporting officer can delete this record";
      }

      actionsWrap.appendChild(editBtn);
      actionsWrap.appendChild(deleteBtn);

      return [
        formatDateTimeSL(r.incident_date),
        r.vehicle_id,
        r.location,
        r.severity ? createStatusBadge(r.severity) : "—",
        r.police_report_no || "—",
        r.description,
        actionsWrap,
      ];
    });

    if (listEl) {
      listEl.appendChild(
        createSafeTable(
          ["Incident Date", "Vehicle ID", "Location", "Severity", "Report No", "Description", "Actions"],
          rows,
          "My logged accidents"
        )
      );
    }
    setSectionState("my-accidents", "ready");
  } catch (err) {
    setSectionState("my-accidents", "error", getErrorMessage(err, "Failed to load your accident reports."));
  }
}

/**
 * Initializes the Police Dashboard page.
 */
async function init() {
  cacheDom();
  renderPageHeader(dom.pageHeader, {
    title: "Police Officer Portal",
    subtitle: "Look up any registered vehicle, inspect full compliance and ownership history, and log or manage official accident reports.",
    actions: [
      {
        id: "btn-refresh-my-accidents",
        label: "Refresh My Accidents",
        variant: "secondary",
      },
    ],
  });
  dom.btnRefreshMyAccidents = document.getElementById("btn-refresh-my-accidents");
  renderFooter();
  bindEvents();

  try {
    const user = await requireAuth(["police_officer"]);
    if (!user) return;

    state.currentUser = user;
    renderNavbar(user);
    await loadMyAccidents();
  } catch (err) {
    renderApiErrorState(dom.pageState, err, {
      onAction: () => init(),
    });
    showAlert(
      dom.alertBanner,
      getErrorMessage(err, "Unable to verify your session. Please try again."),
      "error"
    );
  }
}

document.addEventListener("DOMContentLoaded", init);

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
    if (err.status === 403) return "Permission denied.";
    if (err.status === 404) return "Not found.";
    return err.message || fallback;
  }
  return err?.message || fallback;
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
      if (dom.searchPlateInput) dom.searchPlateInput.value = "";
      clearFormErrors(dom.searchForm);
      clearAlert(dom.searchError);
      state.currentVehicle = null;
      if (dom.vehicleDetailsSection) dom.vehicleDetailsSection.classList.add("hidden");
      if (dom.vehicleHistorySection) dom.vehicleHistorySection.classList.add("hidden");
      if (dom.accidentFormSection) dom.accidentFormSection.classList.add("hidden");
    });
  }

  if (dom.accidentForm) {
    dom.accidentForm.addEventListener("submit", (e) => {
      e.preventDefault();
      // Accident create/edit will be implemented in PART 08 & PART 10
    });
  }

  if (dom.btnCancelEdit) {
    dom.btnCancelEdit.addEventListener("click", () => {
      // Cancel edit will be implemented in PART 10
    });
  }

  if (dom.btnRefreshMyAccidents) {
    dom.btnRefreshMyAccidents.addEventListener("click", () => {
      // My accidents refresh will be implemented in PART 09
    });
  }
}

/**
 * Hook for PART 06: loads full vehicle details by ID.
 * @param {string} vehicleId
 */
async function onVehicleFound(vehicleId) {
  // Full vehicle details (GET /vehicles/{id}) will be implemented in PART 06
  void vehicleId;
}

/**
 * Handles vehicle registration number search via GET /vehicles/lookup.
 */
async function handleVehicleSearch() {
  if (state.isSearching) return;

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

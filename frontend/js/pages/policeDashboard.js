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
  renderNavbar,
  showToast,
  showAlert,
  clearAlert,
  setButtonLoading,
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
 * @returns {HTMLTableElement}
 */
function createSafeTable(headers, rows) {
  const table = createEl("table", "data-table");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");

  headers.forEach((h) => {
    headRow.appendChild(createEl("th", "", h));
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
  return table;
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
      // Vehicle lookup will be implemented in PART 05
    });
  }

  if (dom.btnClearSearch) {
    dom.btnClearSearch.addEventListener("click", () => {
      if (dom.searchPlateInput) dom.searchPlateInput.value = "";
      clearAlert(dom.searchError);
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
 * Initializes the Police Dashboard page.
 */
async function init() {
  cacheDom();
  bindEvents();
  // Auth & role protection will be wired in PART 04
}

document.addEventListener("DOMContentLoaded", init);

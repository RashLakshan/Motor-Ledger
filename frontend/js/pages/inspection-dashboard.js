import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole } from "../core/authGuard.js";
import { cleanPlate, formatDateSL, formatDateTimeSL, formatEnum, isValidPlateNumber } from "../core/formatters.js";
import {
  CONFIRM_PLATE_MESSAGE,
  INVALID_PLATE_MESSAGE,
  UNKNOWN_PLATE_MESSAGE,
  plateLookupError,
  renderVehiclePlateSummary,
  resolveVehicleByPlate,
} from "./vehiclePlateLookup.js";
import {
  applyApiValidationErrors,
  clearAlert,
  clearFormErrors,
  createEl,
  renderApiErrorState,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  setButtonLoading,
  setFieldError,
  showAlert,
  showToast,
} from "../core/ui.js";

const INSPECTION_TYPES = new Set(["regular", "annual", "emission"]);
const INSPECTION_RESULTS = new Set(["passed", "failed", "conditional"]);

function q(id) {
  return document.getElementById(id);
}

function text(value, fallback = "—") {
  return value === null || value === undefined || value === ""
    ? fallback
    : String(value);
}

function toDateInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function validateInspectionFields({
  inspectionType,
  inspectionDate,
  result,
  validUntil,
}) {
  const errors = {};
  if (!inspectionType || !INSPECTION_TYPES.has(inspectionType)) {
    errors.inspection_type = "Select a valid inspection type.";
  }
  if (!inspectionDate) errors.inspection_date = "Inspection date is required.";
  if (!result || !INSPECTION_RESULTS.has(result)) {
    errors.result = "Select a valid inspection result.";
  }
  if (!validUntil) errors.valid_until = "Valid until date is required.";
  if (inspectionDate && validUntil && validUntil < inspectionDate) {
    errors.valid_until = "Valid until must be on or after the inspection date.";
  }
  return errors;
}

function errorMessage(error, fallback) {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 0) return "Could not connect to the inspection service. Check your connection and try again.";
  if (error.status >= 500) return "The inspection service is temporarily unavailable. Please try again shortly.";
  if (error.status === 403) return "You do not have permission to perform this action.";
  if (error.status === 404) return "The requested vehicle or inspection record could not be found.";
  return error.message || fallback;
}

function showMutationError(form, alert, error, fallback) {
  if (error instanceof ApiError && error.status === 422 && Object.keys(error.fieldErrors || {}).length > 0) {
    applyApiValidationErrors(form, error, alert);
    return;
  }
  showAlert(alert, errorMessage(error, fallback), "error");
}

function assertRecordList(value) {
  if (!Array.isArray(value)) {
    throw new ApiError("The inspection response was not in the expected format.", 500);
  }
  return value;
}

function renderRecordsTable(container, records, { currentUserId, onEdit, onDelete }) {
  container.textContent = "";
  if (records.length === 0) {
    renderStateBox(container, {
      state: "empty",
      title: "No inspection records found",
      message: "No inspection records are available for this vehicle.",
    });
    return;
  }

  const wrapper = createEl("div", "table-wrapper");
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("tabindex", "0");
  wrapper.setAttribute("aria-label", "Vehicle inspection records");

  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", "Vehicle inspection records"));
  const thead = createEl("thead");
  const headerRow = createEl("tr");
  const columns = ["Inspection date", "Type", "Result", "Valid until", "Vehicle ID", "Notes", "Created", "Actions"];
  for (const label of columns) {
    const th = createEl("th", "", label);
    th.scope = "col";
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);

  const tbody = createEl("tbody");
  for (const record of records) {
    const row = createEl("tr");
    const values = [
      ["Inspection date", formatDateSL(record.inspection_date)],
      ["Type", formatEnum(record.inspection_type)],
      ["Result", formatEnum(record.result)],
      ["Valid until", formatDateSL(record.valid_until)],
      ["Vehicle ID", text(record.vehicle_id)],
      ["Notes", text(record.notes)],
      ["Created", record.created_at ? formatDateTimeSL(record.created_at) : "—"],
    ];
    for (const [label, value] of values) {
      const cell = createEl("td", "", value);
      cell.setAttribute("data-label", label);
      row.appendChild(cell);
    }

    const actionsCell = createEl("td");
    actionsCell.setAttribute("data-label", "Actions");
    if (currentUserId && record.created_by && String(record.created_by) === String(currentUserId)) {
      const actions = createEl("div", "table-actions");
      const editButton = createEl("button", "btn btn-secondary btn-sm", "Edit");
      editButton.type = "button";
      editButton.addEventListener("click", () => onEdit(record, editButton));
      const deleteButton = createEl("button", "btn btn-danger btn-sm", "Delete");
      deleteButton.type = "button";
      deleteButton.addEventListener("click", () => onDelete(record, deleteButton));
      actions.append(editButton, deleteButton);
      actionsCell.appendChild(actions);
    } else {
      actionsCell.appendChild(createEl("span", "text-sm text-muted", "View only"));
    }
    row.appendChild(actionsCell);
    tbody.appendChild(row);
  }

  table.append(thead, tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);
}

function focusableElements(container) {
  return Array.from(container.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'
  )).filter((element) => !element.closest(".hidden"));
}

export async function initInspectionDashboardPage({ api = apiClient, auth = requireAuth } = {}) {
  const user = await auth(["inspection_provider"], {
    onForbidden: (error) => renderApiErrorState(q("page-state"), error, { contextLabel: "inspection dashboard" }),
    onError: (error) => renderApiErrorState(q("page-state"), error, {
      contextLabel: "inspection dashboard",
      onRetry: () => window.location.reload(),
    }),
  });
  if (!user) return;

  renderNavbar(user);
  renderFooter();
  renderPageHeader(q("page-header"), {
    title: "Inspection dashboard",
    subtitle: "Create inspection records and review inspection history for vehicles.",
    breadcrumbs: [
      { label: "Home", href: getHomeUrlForRole(user.role) },
      { label: "Inspection dashboard" },
    ],
  });

  const createForm = q("create-inspection-form");
  const lookupForm = q("vehicle-lookup-form");
  const inspectionState = q("vehicle-inspections-state");
  const modal = q("edit-inspection-modal");
  let currentVehicleLookupId = "";
  let currentVehicleLookupRevision = 0;
  let resolvedCreateVehicle = null;
  let createPlateRevision = 0;
  let createLookupInFlight = false;
  let editTrigger = null;

  async function loadVehicleInspections(vehicleId, requestRevision = null) {
    if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
    currentVehicleLookupId = vehicleId;
    renderStateBox(inspectionState, {
      state: "loading",
      title: "Loading inspections",
      message: "Fetching inspection records for this vehicle…",
    });
    try {
      const records = assertRecordList(await api.get("/inspections/vehicle/" + encodeURIComponent(vehicleId)));
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      renderRecordsTable(inspectionState, records, {
        currentUserId: user.id,
        onEdit: openEditModal,
        onDelete: handleDelete,
      });
    } catch (error) {
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      renderApiErrorState(inspectionState, error, {
        contextLabel: "vehicle inspection records",
        onRetry: () => loadVehicleInspections(vehicleId, requestRevision),
      });
    }
  }

  async function handleDelete(record, button) {
    if (!window.confirm("Delete this inspection record? This action cannot be undone.")) return;
    setButtonLoading(button, true, "Deleting…");
    try {
      await api.del("/inspections/" + encodeURIComponent(record.id));
      showToast("Inspection record deleted.", "success");
      if (currentVehicleLookupId) await loadVehicleInspections(currentVehicleLookupId);
    } catch (error) {
      showToast(errorMessage(error, "Could not delete the inspection record."), "error");
      setButtonLoading(button, false);
    }
  }

  function closeEditModal() {
    modal?.classList.add("hidden");
    clearAlert(q("edit-form-alert"));
    if (editTrigger?.isConnected) editTrigger.focus();
    editTrigger = null;
  }

  function openEditModal(record, trigger = null) {
    editTrigger = trigger;
    q("edit-record-id").value = record.id;
    q("edit-inspection-type").value = record.inspection_type || "";
    q("edit-inspection-date").value = toDateInputValue(record.inspection_date);
    q("edit-result").value = record.result || "";
    q("edit-valid-until").value = toDateInputValue(record.valid_until);
    q("edit-notes").value = record.notes || "";
    clearFormErrors(q("edit-inspection-form"));
    clearAlert(q("edit-form-alert"));
    modal?.classList.remove("hidden");
    q("edit-inspection-type")?.focus();
  }

  q("edit-modal-close")?.addEventListener("click", closeEditModal);
  q("edit-cancel-btn")?.addEventListener("click", closeEditModal);
  modal?.addEventListener("click", (event) => {
    if (event.target === modal) closeEditModal();
  });
  modal?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeEditModal();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = focusableElements(modal);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  q("edit-inspection-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = q("edit-inspection-form");
    const alert = q("edit-form-alert");
    clearAlert(alert);
    clearFormErrors(form);

    const inspectionType = q("edit-inspection-type").value;
    const inspectionDate = q("edit-inspection-date").value;
    const result = q("edit-result").value;
    const validUntil = q("edit-valid-until").value;
    const notes = q("edit-notes").value.trim();
    const errors = validateInspectionFields({ inspectionType, inspectionDate, result, validUntil });
    if (Object.keys(errors).length > 0) {
      for (const [field, message] of Object.entries(errors)) {
        const control = form.querySelector('[name="' + field + '"]');
        if (control) setFieldError(control, message);
      }
      showAlert(alert, "Please correct the highlighted fields and try again.", "error");
      return;
    }

    const button = q("edit-save-btn");
    setButtonLoading(button, true, "Saving…");
    try {
      await api.patch("/inspections/" + encodeURIComponent(q("edit-record-id").value), {
        inspection_type: inspectionType,
        inspection_date: inspectionDate,
        result,
        valid_until: validUntil,
        notes: notes || null,
      });
      showToast("Inspection record updated.", "success");
      closeEditModal();
      if (currentVehicleLookupId) await loadVehicleInspections(currentVehicleLookupId);
    } catch (error) {
      showMutationError(form, alert, error, "Could not update the inspection record.");
    } finally {
      setButtonLoading(button, false);
    }
  });

  createForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const alert = q("create-form-alert");
    clearAlert(alert);
    clearFormErrors(createForm);

    const plateInput = q("vehicle-plate");
    const plate = cleanPlate(plateInput.value);
    const inspectionType = q("inspection-type").value;
    const inspectionDate = q("inspection-date").value;
    const result = q("result").value;
    const validUntil = q("valid-until").value;
    const notes = q("notes").value.trim();
    const errors = validateInspectionFields({
      inspectionType,
      inspectionDate,
      result,
      validUntil,
    });
    if (!isValidPlateNumber(plate)) {
      setFieldError(plateInput, INVALID_PLATE_MESSAGE);
    } else if (!resolvedCreateVehicle || cleanPlate(resolvedCreateVehicle.plate_number) !== plate) {
      setFieldError(plateInput, CONFIRM_PLATE_MESSAGE);
    }
    if (Object.keys(errors).length > 0) {
      for (const [field, message] of Object.entries(errors)) {
        const control = createForm.querySelector('[name="' + field + '"]');
        if (control) setFieldError(control, message);
      }
      showAlert(alert, "Please correct the highlighted fields and try again.", "error");
      return;
    }
    if (!isValidPlateNumber(plate) || !resolvedCreateVehicle || cleanPlate(resolvedCreateVehicle.plate_number) !== plate) {
      showAlert(alert, "Please find and confirm the vehicle before creating the inspection record.", "error");
      return;
    }

    const button = q("create-submit-btn");
    const createdVehicle = resolvedCreateVehicle;
    setButtonLoading(button, true, "Creating…");
    try {
      await api.post("/inspections", {
        vehicle_id: createdVehicle.id,
        inspection_type: inspectionType,
        inspection_date: inspectionDate,
        result,
        valid_until: validUntil,
        notes: notes || null,
      });
      showToast("Inspection record created.", "success");
      createForm.reset();
      resolvedCreateVehicle = null;
      renderVehiclePlateSummary(q("resolved-vehicle-summary"));
      q("lookup-vehicle-plate").value = createdVehicle.plate_number;
      currentVehicleLookupRevision += 1;
      renderVehiclePlateSummary(q("lookup-vehicle-summary"), createdVehicle);
      await loadVehicleInspections(createdVehicle.id, currentVehicleLookupRevision);
    } catch (error) {
      showMutationError(createForm, alert, error, "Could not create the inspection record.");
    } finally {
      setButtonLoading(button, false);
    }
  });

  q("refresh-vehicle-inspections")?.addEventListener("click", async () => {
    if (!currentVehicleLookupId) return;
    const button = q("refresh-vehicle-inspections");
    setButtonLoading(button, true, "Refreshing…");
    try {
      await loadVehicleInspections(currentVehicleLookupId);
    } finally {
      setButtonLoading(button, false);
    }
  });

  async function findCreateVehicle() {
    if (createLookupInFlight) return;
    const input = q("vehicle-plate");
    const alert = q("create-form-alert");
    const plate = cleanPlate(input.value);
    const revision = createPlateRevision;
    resolvedCreateVehicle = null;
    renderVehiclePlateSummary(q("resolved-vehicle-summary"));
    clearAlert(alert);
    if (!isValidPlateNumber(plate)) {
      setFieldError(input, INVALID_PLATE_MESSAGE);
      return;
    }
    setFieldError(input, "");
    createLookupInFlight = true;
    setButtonLoading(q("find-vehicle-btn"), true, "Finding…");
    try {
      const { vehicle } = await resolveVehicleByPlate(api, plate);
      if (revision !== createPlateRevision || cleanPlate(input.value) !== plate) return;
      resolvedCreateVehicle = vehicle;
      renderVehiclePlateSummary(q("resolved-vehicle-summary"), vehicle);
    } catch (error) {
      if (revision !== createPlateRevision || cleanPlate(input.value) !== plate) return;
      const kind = plateLookupError(error);
      if (kind === "not-found") setFieldError(input, UNKNOWN_PLATE_MESSAGE);
      else if (kind === "invalid") setFieldError(input, "Check the registration plate and try again.");
      else showAlert(alert, errorMessage(error, "Vehicle lookup is temporarily unavailable. Please try again."), "error");
    } finally {
      createLookupInFlight = false;
      setButtonLoading(q("find-vehicle-btn"), false);
    }
  }

  q("find-vehicle-btn")?.addEventListener("click", () => findCreateVehicle());
  q("vehicle-plate")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      return findCreateVehicle();
    }
  });
  q("vehicle-plate")?.addEventListener("input", () => {
    createPlateRevision += 1;
    resolvedCreateVehicle = null;
    renderVehiclePlateSummary(q("resolved-vehicle-summary"));
    setFieldError(q("vehicle-plate"), "");
    clearAlert(q("create-form-alert"));
  });

  lookupForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormErrors(lookupForm);
    const input = q("lookup-vehicle-plate");
    const plate = cleanPlate(input.value);
    currentVehicleLookupRevision += 1;
    const revision = currentVehicleLookupRevision;
    currentVehicleLookupId = "";
    renderVehiclePlateSummary(q("lookup-vehicle-summary"));
    if (!isValidPlateNumber(plate)) {
      setFieldError(input, INVALID_PLATE_MESSAGE);
      return;
    }
    setFieldError(input, "");
    const button = q("lookup-submit-btn");
    setButtonLoading(button, true, "Loading…");
    try {
      const { vehicle } = await resolveVehicleByPlate(api, plate);
      if (revision !== currentVehicleLookupRevision || cleanPlate(input.value) !== plate) return;
      renderVehiclePlateSummary(q("lookup-vehicle-summary"), vehicle);
      await loadVehicleInspections(vehicle.id, revision);
    } catch (error) {
      if (revision !== currentVehicleLookupRevision || cleanPlate(input.value) !== plate) return;
      const kind = plateLookupError(error);
      if (kind === "not-found") {
        setFieldError(input, UNKNOWN_PLATE_MESSAGE);
        renderStateBox(inspectionState, {
          state: "not-found",
          title: "No matching vehicle found",
          message: "No inspection history is available for this registration plate.",
        });
      } else if (kind === "invalid") {
        setFieldError(input, "Check the registration plate and try again.");
      } else {
        renderStateBox(inspectionState, {
          state: "network-error",
          title: "Could not look up this vehicle",
          message: errorMessage(error, "Vehicle lookup is temporarily unavailable. Please try again."),
          actionLabel: "Try again",
          onAction: () => lookupForm.requestSubmit(),
        });
      }
    } finally {
      setButtonLoading(button, false);
    }
  });

  q("lookup-vehicle-plate")?.addEventListener("input", () => {
    currentVehicleLookupRevision += 1;
    currentVehicleLookupId = "";
    renderVehiclePlateSummary(q("lookup-vehicle-summary"));
    setFieldError(q("lookup-vehicle-plate"), "");
    renderStateBox(inspectionState, {
      state: "empty",
      title: "Enter a registration plate",
      message: "Load inspection history for a vehicle you are authorized to review.",
    });
  });

  for (const input of createForm?.querySelectorAll("input, select, textarea") || []) {
    const clearError = () => {
      setFieldError(input, "");
      clearAlert(q("create-form-alert"));
    };
    input.addEventListener("input", clearError);
    input.addEventListener("change", clearError);
  }
  for (const input of lookupForm?.querySelectorAll("input") || []) {
    input.addEventListener("input", () => setFieldError(input, ""));
  }
  for (const input of q("edit-inspection-form")?.querySelectorAll("input, select, textarea") || []) {
    const clearError = () => {
      setFieldError(input, "");
      clearAlert(q("edit-form-alert"));
    };
    input.addEventListener("input", clearError);
    input.addEventListener("change", clearError);
  }

  createForm?.classList.remove("hidden");
  lookupForm?.classList.remove("hidden");
  if (q("find-vehicle-btn")) q("find-vehicle-btn").disabled = false;
  if (q("create-submit-btn")) q("create-submit-btn").disabled = false;
  if (q("lookup-submit-btn")) q("lookup-submit-btn").disabled = false;
  if (q("refresh-vehicle-inspections")) q("refresh-vehicle-inspections").disabled = false;

  renderStateBox(inspectionState, {
    state: "empty",
    title: "Enter a registration plate",
    message: "Load inspection history for a vehicle you are authorized to review.",
  });
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initInspectionDashboardPage();
}

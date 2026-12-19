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
  createBadge,
  createEl,
  renderApiErrorState,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  setButtonLoading,
  setFieldError,
  showConfirmDialog,
  showAlert,
  showToast,
} from "../core/ui.js";

const COVERAGE_TYPES = new Set([
  "third_party",
  "comprehensive",
  "third_party_fire_theft",
]);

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

function localCalendarDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function dateOnly(value) {
  return value ? String(value).slice(0, 10) : "";
}

export function insurancePolicyStatus(record, today = localCalendarDate()) {
  const validFrom = dateOnly(record?.valid_from);
  const validTo = dateOnly(record?.valid_to);
  if (!validFrom || !validTo) return "Unknown";
  if (validTo < today) return "Expired";
  if (validFrom > today) return "Upcoming";
  return "Active";
}

function badgeTone(label) {
  if (label === "Active") return "success";
  if (label === "Expired") return "danger";
  if (label === "Upcoming") return "warning";
  return "neutral";
}

function verifyMutationRecord(value, { expectedId = null, vehicleId = null, message }) {
  const validObject = value && typeof value === "object" && !Array.isArray(value);
  const hasId = validObject && value.id !== undefined && value.id !== null && String(value.id).trim() !== "";
  const idMatches = expectedId === null || (hasId && String(value.id) === String(expectedId));
  const vehicleMatches = vehicleId === null || (validObject && String(value.vehicle_id) === String(vehicleId));
  if (!validObject || !hasId || !idMatches || !vehicleMatches) {
    const error = new ApiError(message, 502);
    error.unverifiedMutation = true;
    throw error;
  }
  return value;
}

function validatePolicyFields({ policyNo, coverageType, validFrom, validTo }) {
  const errors = {};
  if (!policyNo) errors.policy_no = "Policy number is required.";
  if (!coverageType || !COVERAGE_TYPES.has(coverageType)) {
    errors.coverage_type = "Select a valid coverage type.";
  }
  if (!validFrom) errors.valid_from = "Valid from date is required.";
  if (!validTo) errors.valid_to = "Valid to date is required.";
  if (validFrom && validTo && validTo <= validFrom) {
    errors.valid_to = "Valid to must be later than valid from.";
  }
  return errors;
}

function errorMessage(error, fallback) {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 0) return "Could not connect to the insurance service. Check your connection and try again.";
  if (error.status >= 500) return "The insurance service is temporarily unavailable. Please try again shortly.";
  if (error.status === 403) return "You do not have permission to perform this action.";
  if (error.status === 404) return "The requested vehicle or policy could not be found.";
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
    throw new ApiError("The insurance response was not in the expected format.", 500);
  }
  return value;
}

function renderRecordsTable(container, records, { currentUserId, onEdit, onDelete, caption }) {
  container.textContent = "";
  if (records.length === 0) {
    renderStateBox(container, {
      state: "empty",
      title: "No insurance policies found",
      message: caption === "My insurance policies"
        ? "Policies created by your account will appear here."
        : "No policies are available for this vehicle.",
    });
    return;
  }

  const wrapper = createEl("div", "table-wrapper");
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("tabindex", "0");
  wrapper.setAttribute("aria-label", caption);

  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", caption));
  const thead = createEl("thead");
  const headerRow = createEl("tr");
  const columns = ["Policy number", "Coverage", "Status", "Valid from", "Valid to", "Claim notes", "Created"];
  columns.push("Actions");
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
      ["Policy number", text(record.policy_no)],
      ["Coverage", formatEnum(record.coverage_type)],
      ["Status", createBadge(insurancePolicyStatus(record), badgeTone(insurancePolicyStatus(record)))],
      ["Valid from", formatDateSL(record.valid_from)],
      ["Valid to", formatDateSL(record.valid_to)],
      ["Claim notes", text(record.claim_notes)],
      ["Created", record.created_at ? formatDateTimeSL(record.created_at) : "—"],
    ];
    for (const [label, value] of values) {
      const cell = createEl("td");
      cell.setAttribute("data-label", label);
      if (value instanceof Node) cell.appendChild(value);
      else cell.textContent = value;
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

export async function initInsuranceDashboardPage({ api = apiClient, auth = requireAuth, confirm = showConfirmDialog } = {}) {
  const user = await auth(["insurance_provider"], {
    onForbidden: (error) => renderApiErrorState(q("page-state"), error, { contextLabel: "insurance dashboard" }),
    onError: (error) => renderApiErrorState(q("page-state"), error, {
      contextLabel: "insurance dashboard",
      onRetry: () => window.location.reload(),
    }),
  });
  if (!user) return;

  renderNavbar(user);
  renderFooter(user);
  renderPageHeader(q("page-header"), {
    title: "Insurance dashboard",
    subtitle: "Create policies, review your policies, and inspect a vehicle’s insurance history.",
    breadcrumbs: [
      { label: "Home", href: getHomeUrlForRole(user.role) },
      { label: "Insurance dashboard" },
    ],
  });

  const myPoliciesState = q("my-policies-state");
  const vehiclePoliciesState = q("vehicle-policies-state");
  const createForm = q("create-policy-form");
  const lookupForm = q("vehicle-lookup-form");
  const modal = q("edit-policy-modal");
  let currentVehicleLookupId = "";
  let currentVehiclePlate = "";
  let currentVehicleLookupRevision = 0;
  let myPoliciesLoaded = false;
  let vehiclePoliciesLoaded = false;
  let resolvedCreateVehicle = null;
  let createPlateRevision = 0;
  let createLookupInFlight = false;
  let editTrigger = null;
  let createInFlight = false;
  let editSaveInFlight = false;
  let deleteInFlight = false;

  async function loadMyPolicies() {
    if (!myPoliciesLoaded) {
      renderStateBox(myPoliciesState, {
        state: "loading",
        title: "Loading policies",
        message: "Fetching policies created by your account…",
      });
    }
    try {
      const records = assertRecordList(await api.get("/insurances/my-insurances"));
      renderRecordsTable(myPoliciesState, records, {
        currentUserId: user.id,
        onEdit: openEditModal,
        onDelete: handleDelete,
        caption: "My insurance policies",
      });
      myPoliciesLoaded = true;
    } catch (error) {
      if (!myPoliciesLoaded) {
        renderApiErrorState(myPoliciesState, error, {
          contextLabel: "insurance policies",
          onRetry: loadMyPolicies,
        });
      } else {
        showToast(`Policies could not be refreshed. ${errorMessage(error, "Try again shortly.")}`, "error");
      }
    }
  }

  async function loadVehiclePolicies(vehicleId, requestRevision = null) {
    if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
    currentVehicleLookupId = vehicleId;
    if (!vehiclePoliciesLoaded) {
      renderStateBox(vehiclePoliciesState, {
        state: "loading",
        title: "Loading vehicle policies",
        message: "Fetching insurance policies for this vehicle…",
      });
    }
    try {
      const records = assertRecordList(await api.get("/insurances/vehicle/" + encodeURIComponent(vehicleId)));
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      renderRecordsTable(vehiclePoliciesState, records, {
        currentUserId: user.id,
        onEdit: openEditModal,
        onDelete: handleDelete,
        caption: currentVehiclePlate ? `Insurance policies for ${currentVehiclePlate}` : "Vehicle insurance policies",
      });
      vehiclePoliciesLoaded = true;
    } catch (error) {
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      if (!vehiclePoliciesLoaded) {
        renderApiErrorState(vehiclePoliciesState, error, {
          contextLabel: "vehicle insurance policies",
          onRetry: () => loadVehiclePolicies(vehicleId, requestRevision),
        });
      } else {
        showToast(`Insurance history could not be refreshed. ${errorMessage(error, "Try again shortly.")}`, "error");
      }
    }
  }

  async function refreshVisibleLists() {
    const tasks = [loadMyPolicies()];
    if (currentVehicleLookupId) tasks.push(loadVehiclePolicies(currentVehicleLookupId));
    await Promise.all(tasks);
  }

  async function handleDelete(record, button) {
    if (deleteInFlight) return;
    deleteInFlight = true;
    setButtonLoading(button, true, "Deleting…");
    try {
      const confirmed = await confirm({
        title: `Delete policy ${text(record.policy_no, "record")}?`,
        message: "This insurance policy cannot be undone once deleted.",
        confirmLabel: "Delete",
        variant: "danger",
      });
      if (!confirmed) return;
      const response = await api.del("/insurances/" + encodeURIComponent(record.id));
      if (response !== null && response !== undefined) {
        const error = new ApiError("The server did not confirm that the insurance policy was deleted.", 502);
        error.unverifiedMutation = true;
        throw error;
      }
      await refreshVisibleLists();
      showToast("Insurance policy deleted.", "success");
    } catch (error) {
      if (error?.unverifiedMutation) await refreshVisibleLists();
      showToast(errorMessage(error, "Could not delete the insurance policy."), "error");
    } finally {
      setButtonLoading(button, false);
      deleteInFlight = false;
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
    q("edit-policy-no").value = record.policy_no || "";
    q("edit-coverage-type").value = record.coverage_type || "";
    q("edit-valid-from").value = toDateInputValue(record.valid_from);
    q("edit-valid-to").value = toDateInputValue(record.valid_to);
    q("edit-claim-notes").value = record.claim_notes || "";
    clearFormErrors(q("edit-policy-form"));
    clearAlert(q("edit-form-alert"));
    modal?.classList.remove("hidden");
    q("edit-policy-no")?.focus();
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

  q("edit-policy-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (editSaveInFlight) return;
    const form = q("edit-policy-form");
    const alert = q("edit-form-alert");
    clearAlert(alert);
    clearFormErrors(form);

    const policyNo = q("edit-policy-no").value.trim();
    const coverageType = q("edit-coverage-type").value;
    const validFrom = q("edit-valid-from").value;
    const validTo = q("edit-valid-to").value;
    const claimNotes = q("edit-claim-notes").value.trim();
    const errors = validatePolicyFields({ policyNo, coverageType, validFrom, validTo });
    if (Object.keys(errors).length > 0) {
      for (const [field, message] of Object.entries(errors)) {
        const control = form.querySelector('[name="' + field + '"]');
        if (control) setFieldError(control, message);
      }
      showAlert(alert, "Please correct the highlighted fields and try again.", "error");
      return;
    }

    const button = q("edit-save-btn");
    editSaveInFlight = true;
    setButtonLoading(button, true, "Saving…");
    try {
      const recordId = q("edit-record-id").value;
      const response = await api.patch("/insurances/" + encodeURIComponent(recordId), {
        policy_no: policyNo,
        coverage_type: coverageType,
        valid_from: validFrom,
        valid_to: validTo,
        claim_notes: claimNotes || null,
      });
      verifyMutationRecord(response, {
        expectedId: recordId,
        message: "The server did not confirm that the insurance policy was updated.",
      });
      closeEditModal();
      await refreshVisibleLists();
      showToast("Insurance policy updated.", "success");
    } catch (error) {
      if (error?.unverifiedMutation) await refreshVisibleLists();
      showMutationError(form, alert, error, "Could not update the insurance policy.");
    } finally {
      setButtonLoading(button, false);
      editSaveInFlight = false;
    }
  });

  createForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (createInFlight) return;
    const alert = q("create-form-alert");
    clearAlert(alert);
    clearFormErrors(createForm);

    const plateInput = q("vehicle-plate");
    const plate = cleanPlate(plateInput.value);
    const policyNo = q("policy-no").value.trim();
    const coverageType = q("coverage-type").value;
    const validFrom = q("valid-from").value;
    const validTo = q("valid-to").value;
    const claimNotes = q("claim-notes").value.trim();
    const errors = validatePolicyFields({ policyNo, coverageType, validFrom, validTo });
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
      showAlert(alert, "Please find and confirm the vehicle before creating the policy.", "error");
      return;
    }

    const button = q("create-submit-btn");
    const createdVehicle = resolvedCreateVehicle;
    createInFlight = true;
    setButtonLoading(button, true, "Creating…");
    try {
      const response = await api.post("/insurances", {
        vehicle_id: createdVehicle.id,
        policy_no: policyNo,
        coverage_type: coverageType,
        valid_from: validFrom,
        valid_to: validTo,
        claim_notes: claimNotes || null,
      });
      verifyMutationRecord(response, {
        vehicleId: createdVehicle.id,
        message: "The server did not confirm that the insurance policy was created.",
      });
      createForm.reset();
      resolvedCreateVehicle = null;
      renderVehiclePlateSummary(q("resolved-vehicle-summary"));
      await refreshVisibleLists();
      showToast("Insurance policy created.", "success");
    } catch (error) {
      if (error?.unverifiedMutation) await refreshVisibleLists();
      showMutationError(createForm, alert, error, "Could not create the insurance policy.");
    } finally {
      setButtonLoading(button, false);
      createInFlight = false;
    }
  });

  q("refresh-my-policies")?.addEventListener("click", async () => {
    const button = q("refresh-my-policies");
    setButtonLoading(button, true, "Refreshing…");
    try {
      await loadMyPolicies();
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
    currentVehiclePlate = "";
    vehiclePoliciesLoaded = false;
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
      currentVehiclePlate = vehicle.plate_number;
      renderVehiclePlateSummary(q("lookup-vehicle-summary"), vehicle);
      await loadVehiclePolicies(vehicle.id, revision);
    } catch (error) {
      if (revision !== currentVehicleLookupRevision || cleanPlate(input.value) !== plate) return;
      const kind = plateLookupError(error);
      if (kind === "not-found") {
        setFieldError(input, UNKNOWN_PLATE_MESSAGE);
        renderStateBox(vehiclePoliciesState, {
          state: "not-found",
          title: "No matching vehicle found",
          message: "No insurance history is available for this registration plate.",
        });
      } else if (kind === "invalid") {
        setFieldError(input, "Check the registration plate and try again.");
      } else {
        renderStateBox(vehiclePoliciesState, {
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
    currentVehiclePlate = "";
    vehiclePoliciesLoaded = false;
    renderVehiclePlateSummary(q("lookup-vehicle-summary"));
    setFieldError(q("lookup-vehicle-plate"), "");
    renderStateBox(vehiclePoliciesState, {
      state: "empty",
      title: "Enter a registration plate",
      message: "Load policies for a vehicle you are authorized to review.",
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
  for (const input of q("edit-policy-form")?.querySelectorAll("input, select, textarea") || []) {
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
  if (q("refresh-my-policies")) q("refresh-my-policies").disabled = false;

  renderStateBox(vehiclePoliciesState, {
    state: "empty",
    title: "Enter a registration plate",
    message: "Load policies for a vehicle you are authorized to review.",
  });
  await loadMyPolicies();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initInsuranceDashboardPage();
}

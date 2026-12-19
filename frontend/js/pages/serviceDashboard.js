import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole } from "../core/authGuard.js";
import { cleanPlate, formatDateSL, formatDateTimeSL, isValidPlateNumber } from "../core/formatters.js";
import {
  CONFIRM_PLATE_MESSAGE,
  INVALID_PLATE_MESSAGE,
  UNKNOWN_PLATE_MESSAGE,
  plateLookupError,
  renderVehiclePlateSummary,
  resolveVehicleByPlate,
} from "./vehiclePlateLookup.js";
import {
  createEl,
  renderApiErrorState,
  renderFooter,
  renderNavbar,
  renderPageHeader,
  renderStateBox,
  setButtonLoading,
  setFieldError,
  clearFormErrors,
  applyApiValidationErrors,
  showConfirmDialog,
  showAlert,
  clearAlert,
  showToast,
} from "../core/ui.js";

function q(id) { return document.getElementById(id); }
function text(v, fallback = "—") { return v === null || v === undefined || v === "" ? fallback : String(v); }

function toDateInputValue(value) {
  if (!value) return "";
  const s = String(value);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function parseMileage(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return { value: null, error: "" };
  if (!/^\d+$/.test(raw)) return { value: null, error: "Mileage must be a whole number (0 or greater)." };
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0 || n > 2_147_483_647) {
    return { value: null, error: "Mileage must be a whole number between 0 and 2,147,483,647." };
  }
  return { value: n, error: "" };
}

function validateCreatePayload({ serviceDate, mileageRaw, description }) {
  const errors = {};
  if (!serviceDate) errors.service_date = "Service date is required.";
  const mileage = parseMileage(mileageRaw);
  if (mileage.error) errors.mileage = mileage.error;
  if (!description.trim()) errors.description = "Description is required.";
  return { ok: Object.keys(errors).length === 0, errors, mileage: mileage.value, description: description.trim() };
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

function errorMessage(err, fallback) {
  if (err?.unverifiedMutation && err.message) return err.message;
  if (err instanceof ApiError && err.status >= 500) {
    return "The service record service is temporarily unavailable. Please try again shortly.";
  }
  if (err instanceof ApiError && err.status === 0) {
    return "Could not connect to the service. Check your connection and try again.";
  }
  if (err instanceof ApiError) return err.message || fallback;
  return fallback;
}

function renderRecordsTable(container, records, { onEdit, onDelete, emptyTitle, emptyMessage, currentUserId = null, caption = "Service records", vehiclePlate = "" }) {
  container.textContent = "";
  if (!Array.isArray(records) || records.length === 0) {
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
  const hasPlate = Boolean(vehiclePlate) || records.some((record) => record.plate_number);
  const cols = ["Service date"];
  if (hasPlate) cols.push("Registration plate");
  cols.push("Mileage (km)", "Description", "Created", "Actions");
  for (const label of cols) { const th = createEl("th", "", label); th.scope = "col"; hr.appendChild(th); }
  thead.appendChild(hr);
  const tbody = createEl("tbody");

  for (const rec of records) {
    const tr = createEl("tr");
    const cells = [
      ["Service date", formatDateSL(rec.service_date)],
      ...(hasPlate ? [["Registration plate", rec.plate_number || vehiclePlate || "—"]] : []),
      ["Mileage (km)", rec.mileage ?? "—"],
      ["Description", rec.description],
      ["Created", formatDateTimeSL(rec.created_at)],
    ];
    for (const [label, value] of cells) {
      const td = createEl("td", "", text(value));
      td.setAttribute("data-label", label);
      tr.appendChild(td);
    }
    {
      const td = createEl("td");
      td.setAttribute("data-label", "Actions");
      const canManage = !currentUserId || String(rec.created_by) === String(currentUserId);
      if (canManage) {
        const actions = createEl("div", "table-actions");
        const editBtn = createEl("button", "btn btn-secondary btn-sm", "Edit");
        editBtn.type = "button";
        editBtn.addEventListener("click", () => onEdit(rec, editBtn));
        const delBtn = createEl("button", "btn btn-danger btn-sm", "Delete");
        delBtn.type = "button";
        delBtn.addEventListener("click", () => onDelete(rec, delBtn));
        actions.append(editBtn, delBtn);
        td.appendChild(actions);
      } else {
        td.textContent = "View only";
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  container.appendChild(wrap);
}

export async function initServiceDashboardPage({ api = apiClient, auth = requireAuth, confirm = showConfirmDialog } = {}) {
  const user = await auth(["service_provider"], {
    onForbidden: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "service dashboard" }),
    onError: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "service dashboard", onRetry: () => window.location.reload() }),
  });
  if (!user) return;

  renderNavbar(user);
  renderFooter(user);
  renderPageHeader(q("page-header"), {
    title: "Service dashboard",
    subtitle: "Create and manage vehicle service records.",
    breadcrumbs: [{ label: "Home", href: getHomeUrlForRole(user.role) }, { label: "Service dashboard" }],
  });

  const myState = q("my-records-state");
  const vehicleState = q("vehicle-records-state");
  let myRecords = [];
  let vehicleRecords = [];
  let currentVehicleLookupId = "";
  let currentVehiclePlate = "";
  let currentVehicleLookupRevision = 0;
  let myRecordsLoaded = false;
  let vehicleRecordsLoaded = false;
  let resolvedCreateVehicle = null;
  let createPlateRevision = 0;
  let createLookupInFlight = false;
  let createInFlight = false;
  let editSaveInFlight = false;
  let deleteInFlight = false;

  async function loadMyRecords() {
    if (!myRecordsLoaded) renderStateBox(myState, { state: "loading", title: "Loading records", message: "Fetching your service records..." });
    try {
      const data = await api.get("/service-records/my-records");
      if (!Array.isArray(data)) throw new ApiError("The service record response was not in the expected format.", 500);
      myRecords = data;
      renderRecordsTable(myState, myRecords, {
        onEdit: openEditModal,
        onDelete: handleDelete,
        emptyTitle: "No service records yet",
        emptyMessage: "Service records you create will appear here.",
        currentUserId: user.id,
        caption: "My service records",
      });
      myRecordsLoaded = true;
    } catch (err) {
      if (!myRecordsLoaded) renderApiErrorState(myState, err, { contextLabel: "service records", onRetry: loadMyRecords });
      else showToast(`Service records could not be refreshed. ${errorMessage(err, "Try again shortly.")}`, "error");
    }
  }

  async function loadVehicleRecords(vehicleId, requestRevision = null) {
    if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
    currentVehicleLookupId = vehicleId;
    if (!vehicleRecordsLoaded) renderStateBox(vehicleState, { state: "loading", title: "Loading vehicle records", message: "Fetching service records for this vehicle..." });
    try {
      const data = await api.get(`/service-records/vehicle/${encodeURIComponent(vehicleId)}`);
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      if (!Array.isArray(data)) throw new ApiError("The service record response was not in the expected format.", 500);
      vehicleRecords = data;
      renderRecordsTable(vehicleState, vehicleRecords, {
        onEdit: openEditModal,
        onDelete: handleDelete,
        emptyTitle: "No records found for this vehicle",
        emptyMessage: "No service records were found for the specified vehicle.",
        currentUserId: user.id,
        caption: currentVehiclePlate ? `Service records for ${currentVehiclePlate}` : "Vehicle service records",
        vehiclePlate: currentVehiclePlate,
      });
      vehicleRecordsLoaded = true;
    } catch (err) {
      if (requestRevision !== null && requestRevision !== currentVehicleLookupRevision) return;
      if (vehicleRecordsLoaded) {
        showToast(`Service history could not be refreshed. ${errorMessage(err, "Try again shortly.")}`, "error");
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        renderStateBox(vehicleState, { state: "permission-denied", title: "Access denied", message: "You do not have permission to view service records for this vehicle." });
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        renderStateBox(vehicleState, { state: "not-found", title: "Vehicle not found", message: "No vehicle was found for the provided registration plate." });
        return;
      }
      renderApiErrorState(vehicleState, err, { contextLabel: "vehicle service records", onRetry: () => loadVehicleRecords(vehicleId, requestRevision) });
    }
  }

  // Create
  const createForm = q("create-record-form");
  [q("vehicle-plate"), q("service-date"), q("mileage"), q("description")].forEach((input) => {
    input?.addEventListener("input", () => {
      setFieldError(input, "");
      clearAlert(q("create-form-alert"));
    });
  });
  createForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (createInFlight) return;
    clearAlert(q("create-form-alert"));
    clearFormErrors(createForm);

    const plateInput = q("vehicle-plate");
    const plate = cleanPlate(plateInput.value);
    const serviceDate = q("service-date").value;
    const mileageRaw = q("mileage").value;
    const description = q("description").value;
    const v = validateCreatePayload({ serviceDate, mileageRaw, description });

    if (!v.ok) {
      if (v.errors.service_date) setFieldError(q("service-date"), v.errors.service_date);
      if (v.errors.mileage) setFieldError(q("mileage"), v.errors.mileage);
      if (v.errors.description) setFieldError(q("description"), v.errors.description);
      return;
    }
    if (!isValidPlateNumber(plate)) setFieldError(plateInput, INVALID_PLATE_MESSAGE);
    else if (!resolvedCreateVehicle || cleanPlate(resolvedCreateVehicle.plate_number) !== plate) setFieldError(plateInput, CONFIRM_PLATE_MESSAGE);
    if (!isValidPlateNumber(plate) || !resolvedCreateVehicle || cleanPlate(resolvedCreateVehicle.plate_number) !== plate) {
      showAlert(q("create-form-alert"), "Please find and confirm the vehicle before creating the record.", "error");
      return;
    }

    const submitBtn = q("create-submit-btn");
    const createdVehicle = resolvedCreateVehicle;
    createInFlight = true;
    setButtonLoading(submitBtn, true, "Creating...");
    try {
      const response = await api.post("/service-records", {
        vehicle_id: createdVehicle.id,
        service_date: serviceDate,
        mileage: v.mileage,
        description: v.description,
      });
      verifyMutationRecord(response, {
        vehicleId: createdVehicle.id,
        message: "The server did not confirm that the service record was created.",
      });
      createForm.reset();
      resolvedCreateVehicle = null;
      renderVehiclePlateSummary(q("resolved-vehicle-summary"));
      if (String(currentVehicleLookupId) !== String(createdVehicle.id)) vehicleRecordsLoaded = false;
      currentVehiclePlate = createdVehicle.plate_number;
      currentVehicleLookupRevision += 1;
      q("lookup-vehicle-plate").value = createdVehicle.plate_number;
      renderVehiclePlateSummary(q("lookup-vehicle-summary"), createdVehicle);
      await loadMyRecords();
      await loadVehicleRecords(createdVehicle.id, currentVehicleLookupRevision);
      showToast("Service record created.", "success");
    } catch (err) {
      if (err?.unverifiedMutation) {
        if (String(currentVehicleLookupId) !== String(createdVehicle.id)) vehicleRecordsLoaded = false;
        currentVehiclePlate = createdVehicle.plate_number;
        currentVehicleLookupRevision += 1;
        q("lookup-vehicle-plate").value = createdVehicle.plate_number;
        renderVehiclePlateSummary(q("lookup-vehicle-summary"), createdVehicle);
        await loadMyRecords();
        await loadVehicleRecords(createdVehicle.id, currentVehicleLookupRevision);
      }
      if (err instanceof ApiError && err.fieldErrors) {
        if (err.fieldErrors.vehicle_id || err.fieldErrors.plate_number) setFieldError(plateInput, err.fieldErrors.vehicle_id || err.fieldErrors.plate_number);
        if (err.fieldErrors.service_date) setFieldError(q("service-date"), err.fieldErrors.service_date);
        if (err.fieldErrors.mileage) setFieldError(q("mileage"), err.fieldErrors.mileage);
        if (err.fieldErrors.description) setFieldError(q("description"), err.fieldErrors.description);
      }
      showAlert(q("create-form-alert"), errorMessage(err, "Could not create the service record."), "error");
    } finally {
      setButtonLoading(submitBtn, false);
      createInFlight = false;
    }
  });

  // My records refresh
  q("refresh-my-records")?.addEventListener("click", async () => {
    const btn = q("refresh-my-records");
    setButtonLoading(btn, true, "Refreshing...");
    try { await loadMyRecords(); } finally { setButtonLoading(btn, false); }
  });

  // Vehicle lookup
  q("vehicle-lookup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFormErrors(q("vehicle-lookup-form"));
    const input = q("lookup-vehicle-plate");
    const plate = cleanPlate(input.value);
    currentVehicleLookupRevision += 1;
    const revision = currentVehicleLookupRevision;
    currentVehicleLookupId = "";
    currentVehiclePlate = "";
    vehicleRecordsLoaded = false;
    renderVehiclePlateSummary(q("lookup-vehicle-summary"));
    if (!isValidPlateNumber(plate)) {
      setFieldError(input, INVALID_PLATE_MESSAGE);
      return;
    }
    setFieldError(input, "");
    const btn = q("lookup-submit-btn");
    setButtonLoading(btn, true, "Loading...");
    try {
      const { vehicle } = await resolveVehicleByPlate(api, plate);
      if (revision !== currentVehicleLookupRevision || cleanPlate(input.value) !== plate) return;
      currentVehiclePlate = vehicle.plate_number;
      renderVehiclePlateSummary(q("lookup-vehicle-summary"), vehicle);
      await loadVehicleRecords(vehicle.id, revision);
    } catch (error) {
      if (revision !== currentVehicleLookupRevision || cleanPlate(input.value) !== plate) return;
      const kind = plateLookupError(error);
      if (kind === "not-found") {
        setFieldError(input, UNKNOWN_PLATE_MESSAGE);
        renderStateBox(vehicleState, { state: "not-found", title: "No matching vehicle found", message: "No service history is available for this registration plate." });
      } else if (kind === "invalid") setFieldError(input, "Check the registration plate and try again.");
      else renderStateBox(vehicleState, {
        state: "network-error",
        title: "Could not look up this vehicle",
        message: errorMessage(error, "Vehicle lookup is temporarily unavailable. Please try again."),
        actionLabel: "Try again",
        onAction: () => q("vehicle-lookup-form").requestSubmit(),
      });
    } finally { setButtonLoading(btn, false); }
  });
  q("lookup-vehicle-plate")?.addEventListener("input", () => {
    currentVehicleLookupRevision += 1;
    currentVehicleLookupId = "";
    currentVehiclePlate = "";
    vehicleRecordsLoaded = false;
    renderVehiclePlateSummary(q("lookup-vehicle-summary"));
    setFieldError(q("lookup-vehicle-plate"), "");
    renderStateBox(vehicleState, { state: "empty", title: "Enter a registration plate", message: "Load service history for a vehicle you are authorized to review." });
  });

  async function findCreateVehicle() {
    if (createLookupInFlight) return;
    const input = q("vehicle-plate");
    const plate = cleanPlate(input.value);
    const revision = createPlateRevision;
    resolvedCreateVehicle = null;
    renderVehiclePlateSummary(q("resolved-vehicle-summary"));
    clearAlert(q("create-form-alert"));
    if (!isValidPlateNumber(plate)) { setFieldError(input, INVALID_PLATE_MESSAGE); return; }
    setFieldError(input, "");
    createLookupInFlight = true;
    setButtonLoading(q("find-vehicle-btn"), true, "Finding...");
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
      else showAlert(q("create-form-alert"), errorMessage(error, "Vehicle lookup is temporarily unavailable. Please try again."), "error");
    } finally {
      createLookupInFlight = false;
      setButtonLoading(q("find-vehicle-btn"), false);
    }
  }
  q("find-vehicle-btn")?.addEventListener("click", findCreateVehicle);
  q("vehicle-plate")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); return findCreateVehicle(); }
  });
  q("vehicle-plate")?.addEventListener("input", () => {
    createPlateRevision += 1;
    resolvedCreateVehicle = null;
    renderVehiclePlateSummary(q("resolved-vehicle-summary"));
    setFieldError(q("vehicle-plate"), "");
    clearAlert(q("create-form-alert"));
  });

  // Edit modal
  const modal = q("edit-record-modal");
  let editTrigger = null;
  function closeEditModal() {
    modal?.classList.add("hidden");
    clearAlert(q("edit-form-alert"));
    editTrigger?.focus?.();
    editTrigger = null;
  }
  function openEditModal(record, trigger = null) {
    editTrigger = trigger;
    q("edit-record-id").value = record.id;
    q("edit-service-date").value = toDateInputValue(record.service_date);
    q("edit-mileage").value = record.mileage ?? "";
    q("edit-description").value = record.description || "";
    clearAlert(q("edit-form-alert"));
    modal?.classList.remove("hidden");
    q("edit-service-date")?.focus();
  }
  q("edit-modal-close")?.addEventListener("click", closeEditModal);
  q("edit-cancel-btn")?.addEventListener("click", closeEditModal);
  modal?.addEventListener("click", (e) => { if (e.target === modal) closeEditModal(); });
  modal?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeEditModal();
      return;
    }
    if (e.key !== "Tab") return;
    const focusable = Array.from(modal.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled])'));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  q("edit-record-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (editSaveInFlight) return;
    clearAlert(q("edit-form-alert"));
    clearFormErrors(q("edit-record-form"));
    const recordId = q("edit-record-id").value;
    const serviceDate = q("edit-service-date").value;
    const mileageParsed = parseMileage(q("edit-mileage").value);
    const description = q("edit-description").value.trim();

    let invalid = false;
    if (!serviceDate) { setFieldError(q("edit-service-date"), "Service date is required."); invalid = true; }
    if (mileageParsed.error) { setFieldError(q("edit-mileage"), mileageParsed.error); invalid = true; }
    if (!description) { setFieldError(q("edit-description"), "Description is required."); invalid = true; }
    if (invalid) {
      showAlert(q("edit-form-alert"), "Please correct the highlighted fields and try again.", "error");
      return;
    }

    const btn = q("edit-save-btn");
    editSaveInFlight = true;
    setButtonLoading(btn, true, "Saving...");
    try {
      const record = [...myRecords, ...vehicleRecords].find((item) => String(item.id) === String(recordId));
      const response = await api.patch(`/service-records/${encodeURIComponent(recordId)}`, {
        service_date: serviceDate,
        mileage: mileageParsed.value,
        description,
      });
      verifyMutationRecord(response, {
        expectedId: recordId,
        vehicleId: record?.vehicle_id ?? null,
        message: "The server did not confirm that the service record was updated.",
      });
      closeEditModal();
      await loadMyRecords();
      if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId, currentVehicleLookupRevision);
      showToast("Service record updated.", "success");
    } catch (err) {
      if (err?.unverifiedMutation) {
        await loadMyRecords();
        if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId, currentVehicleLookupRevision);
      }
      if (err instanceof ApiError && err.status === 422) {
        applyApiValidationErrors(q("edit-record-form"), err, q("edit-form-alert"));
      } else {
        showAlert(q("edit-form-alert"), errorMessage(err, "Could not update the service record."), "error");
      }
    } finally {
      setButtonLoading(btn, false);
      editSaveInFlight = false;
    }
  });

  async function handleDelete(record, btn) {
    if (deleteInFlight) return;
    deleteInFlight = true;
    try {
      const recordPlate = record.plate_number || (String(record.vehicle_id) === String(currentVehicleLookupId) ? currentVehiclePlate : "");
      const confirmed = await confirm({
        title: `Delete service record from ${formatDateSL(record.service_date)}${recordPlate ? ` for ${recordPlate}` : ""}?`,
        message: "This service record cannot be undone once deleted.",
        confirmLabel: "Delete",
        variant: "danger",
      });
      if (!confirmed) return;
      setButtonLoading(btn, true, "Deleting...");
      const response = await api.del(`/service-records/${encodeURIComponent(record.id)}`);
      if (response !== null && response !== undefined) {
        const error = new ApiError("The server did not confirm that the service record was deleted.", 502);
        error.unverifiedMutation = true;
        throw error;
      }
      await loadMyRecords();
      if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId, currentVehicleLookupRevision);
      showToast("Service record deleted.", "success");
    } catch (err) {
      showToast(errorMessage(err, "Could not delete the service record."), "error");
      if (err?.unverifiedMutation) {
        await loadMyRecords();
        if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId, currentVehicleLookupRevision);
      }
    } finally {
      setButtonLoading(btn, false);
      deleteInFlight = false;
    }
  }

  // Initial load
  renderStateBox(vehicleState, { state: "empty", title: "Enter a registration plate", message: "Load service history for a vehicle you are authorized to review." });
  createForm?.classList.remove("hidden");
  q("vehicle-lookup-form")?.classList.remove("hidden");
  for (const id of ["find-vehicle-btn", "create-submit-btn", "lookup-submit-btn", "refresh-my-records"]) {
    if (q(id)) q(id).disabled = false;
  }
  await loadMyRecords();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initServiceDashboardPage();
}

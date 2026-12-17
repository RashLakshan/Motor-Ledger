import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole, isValidUuid } from "../core/authGuard.js";
import { formatDateSL, formatDateTimeSL } from "../core/formatters.js";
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

function validateCreatePayload({ vehicleId, serviceDate, mileageRaw, description }) {
  const errors = {};
  if (!isValidUuid(vehicleId)) errors.vehicle_id = "Enter a valid vehicle UUID.";
  if (!serviceDate) errors.service_date = "Service date is required.";
  const mileage = parseMileage(mileageRaw);
  if (mileage.error) errors.mileage = mileage.error;
  if (!description.trim()) errors.description = "Description is required.";
  return { ok: Object.keys(errors).length === 0, errors, mileage: mileage.value, vehicleId: vehicleId.trim(), description: description.trim() };
}

function errorMessage(err, fallback) {
  if (err instanceof ApiError && err.status >= 500) {
    return "The service record service is temporarily unavailable. Please try again shortly.";
  }
  if (err instanceof ApiError && err.status === 0) {
    return "Could not connect to the service. Check your connection and try again.";
  }
  if (err instanceof ApiError) return err.message || fallback;
  return fallback;
}

function renderRecordsTable(container, records, { onEdit, onDelete, emptyTitle, emptyMessage, showActions = true, currentUserId = null }) {
  container.textContent = "";
  if (!Array.isArray(records) || records.length === 0) {
    renderStateBox(container, { state: "empty", title: emptyTitle, message: emptyMessage });
    return;
  }

  const wrap = createEl("div", "table-wrapper");
  wrap.setAttribute("tabindex", "0");
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", "Service records");
  const table = createEl("table", "data-table");
  table.appendChild(createEl("caption", "sr-only", "Service records"));
  const thead = createEl("thead");
  const hr = createEl("tr");
  const cols = ["Service date", "Vehicle ID", "Mileage (km)", "Description", "Created"];
  if (showActions) cols.push("Actions");
  for (const label of cols) { const th = createEl("th", "", label); th.scope = "col"; hr.appendChild(th); }
  thead.appendChild(hr);
  const tbody = createEl("tbody");

  for (const rec of records) {
    const tr = createEl("tr");
    const cells = [
      ["Service date", formatDateSL(rec.service_date)],
      ["Vehicle ID", rec.vehicle_id],
      ["Mileage (km)", rec.mileage ?? "—"],
      ["Description", rec.description],
      ["Created", formatDateTimeSL(rec.created_at)],
    ];
    for (const [label, value] of cells) {
      const td = createEl("td", "", text(value));
      td.setAttribute("data-label", label);
      tr.appendChild(td);
    }
    if (showActions) {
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

export async function initServiceDashboardPage() {
  const user = await requireAuth(["service_provider"], {
    onForbidden: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "service dashboard" }),
    onError: (err) => renderApiErrorState(q("page-state"), err, { contextLabel: "service dashboard", onRetry: () => window.location.reload() }),
  });
  if (!user) return;

  renderNavbar(user);
  renderFooter();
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

  async function loadMyRecords() {
    renderStateBox(myState, { state: "loading", title: "Loading records", message: "Fetching your service records..." });
    try {
      const data = await apiClient.get("/service-records/my-records");
      if (!Array.isArray(data)) throw new ApiError("The service record response was not in the expected format.", 500);
      myRecords = data;
      renderRecordsTable(myState, myRecords, {
        onEdit: openEditModal,
        onDelete: handleDelete,
        emptyTitle: "No service records yet",
        emptyMessage: "Service records you create will appear here.",
        currentUserId: user.id,
      });
    } catch (err) {
      renderApiErrorState(myState, err, { contextLabel: "service records", onRetry: loadMyRecords });
    }
  }

  async function loadVehicleRecords(vehicleId) {
    currentVehicleLookupId = vehicleId;
    renderStateBox(vehicleState, { state: "loading", title: "Loading vehicle records", message: "Fetching service records for this vehicle..." });
    try {
      const data = await apiClient.get(`/service-records/vehicle/${encodeURIComponent(vehicleId)}`);
      if (!Array.isArray(data)) throw new ApiError("The service record response was not in the expected format.", 500);
      vehicleRecords = data;
      renderRecordsTable(vehicleState, vehicleRecords, {
        onEdit: openEditModal,
        onDelete: handleDelete,
        emptyTitle: "No records found for this vehicle",
        emptyMessage: "No service records were found for the specified vehicle.",
        currentUserId: user.id,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        renderStateBox(vehicleState, { state: "permission-denied", title: "Access denied", message: "You do not have permission to view service records for this vehicle." });
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        renderStateBox(vehicleState, { state: "not-found", title: "Vehicle not found", message: "No vehicle was found for the provided ID." });
        return;
      }
      renderApiErrorState(vehicleState, err, { contextLabel: "vehicle service records", onRetry: () => loadVehicleRecords(vehicleId) });
    }
  }

  // Create
  const createForm = q("create-record-form");
  [q("vehicle-id"), q("service-date"), q("mileage"), q("description")].forEach((input) => {
    input?.addEventListener("input", () => {
      setFieldError(input, "");
      clearAlert(q("create-form-alert"));
    });
  });
  createForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert(q("create-form-alert"));
    clearFormErrors(createForm);

    const vehicleId = q("vehicle-id").value.trim();
    const serviceDate = q("service-date").value;
    const mileageRaw = q("mileage").value;
    const description = q("description").value;
    const v = validateCreatePayload({ vehicleId, serviceDate, mileageRaw, description });

    if (!v.ok) {
      if (v.errors.vehicle_id) setFieldError(q("vehicle-id"), v.errors.vehicle_id);
      if (v.errors.service_date) setFieldError(q("service-date"), v.errors.service_date);
      if (v.errors.mileage) setFieldError(q("mileage"), v.errors.mileage);
      if (v.errors.description) setFieldError(q("description"), v.errors.description);
      return;
    }

    const submitBtn = q("create-submit-btn");
    setButtonLoading(submitBtn, true, "Creating...");
    try {
      await apiClient.post("/service-records", {
        vehicle_id: v.vehicleId,
        service_date: serviceDate,
        mileage: v.mileage,
        description: v.description,
      });
      showToast("Service record created.", "success");
      createForm.reset();
      await loadMyRecords();
      if (currentVehicleLookupId && currentVehicleLookupId === v.vehicleId) {
        await loadVehicleRecords(currentVehicleLookupId);
      }
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        if (err.fieldErrors.vehicle_id) setFieldError(q("vehicle-id"), err.fieldErrors.vehicle_id);
        if (err.fieldErrors.service_date) setFieldError(q("service-date"), err.fieldErrors.service_date);
        if (err.fieldErrors.mileage) setFieldError(q("mileage"), err.fieldErrors.mileage);
        if (err.fieldErrors.description) setFieldError(q("description"), err.fieldErrors.description);
      }
      showAlert(q("create-form-alert"), errorMessage(err, "Could not create the service record."), "error");
    } finally {
      setButtonLoading(submitBtn, false);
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
    const id = q("lookup-vehicle-id").value.trim();
    if (!isValidUuid(id)) {
      setFieldError(q("lookup-vehicle-id"), "Enter a valid vehicle UUID.");
      return;
    }
    const btn = q("lookup-submit-btn");
    setButtonLoading(btn, true, "Loading...");
    try { await loadVehicleRecords(id); } finally { setButtonLoading(btn, false); }
  });
  q("lookup-vehicle-id")?.addEventListener("input", () => {
    setFieldError(q("lookup-vehicle-id"), "");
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
    setButtonLoading(btn, true, "Saving...");
    try {
      await apiClient.patch(`/service-records/${encodeURIComponent(recordId)}`, {
        service_date: serviceDate,
        mileage: mileageParsed.value,
        description,
      });
      showToast("Service record updated.", "success");
      closeEditModal();
      await loadMyRecords();
      if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        applyApiValidationErrors(q("edit-record-form"), err, q("edit-form-alert"));
      } else {
        showAlert(q("edit-form-alert"), errorMessage(err, "Could not update the service record."), "error");
      }
    } finally {
      setButtonLoading(btn, false);
    }
  });

  async function handleDelete(record, btn) {
    const ok = window.confirm("Delete this service record? This action cannot be undone.");
    if (!ok) return;
    setButtonLoading(btn, true, "Deleting...");
    try {
      await apiClient.del(`/service-records/${encodeURIComponent(record.id)}`);
      showToast("Service record deleted.", "success");
      await loadMyRecords();
      if (currentVehicleLookupId) await loadVehicleRecords(currentVehicleLookupId);
    } catch (err) {
      showToast(errorMessage(err, "Could not delete the service record."), "error");
      setButtonLoading(btn, false);
    }
  }

  // Initial load
  renderStateBox(vehicleState, { state: "empty", title: "Enter a vehicle ID", message: "Load service records for a vehicle to view vehicle-scoped history." });
  createForm?.classList.remove("hidden");
  q("vehicle-lookup-form")?.classList.remove("hidden");
  await loadMyRecords();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initServiceDashboardPage();
}

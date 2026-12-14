/**
 * DMT Administrator Portal Controller (dmt-dashboard.html)
 *
 * Manages three administrative workspaces for `dmt_admin` users:
 *   1. Organizations: Create, search/filter, rename, and toggle active status.
 *   2. Users & Invites: Send email-only invites (owner vs. org-scoped staff),
 *      filter users, and activate/deactivate accounts.
 *   3. Vehicles & Transfers: Register vehicles, search/filter registry,
 *      update registration status, and execute ownership transfers.
 */
import { apiClient } from "../core/apiClient.js";
import { requireAuth } from "../core/authGuard.js";
import {
  renderNavbar,
  createEl,
  createBadge,
  showToast,
  showAlert,
  clearAlert,
  setButtonLoading,
} from "../core/ui.js";
import {
  formatRole,
  formatOrgType,
  formatVehicleType,
  formatFuelType,
  formatEnum,
  cleanPlate,
  formatDateSL,
  getBadgeVariant,
} from "../core/formatters.js";

// Maps institutional roles to their matching organization `org_type` enum
const ROLE_TO_ORG_TYPE = {
  police_officer: "police",
  insurance_provider: "insurance",
  service_provider: "service",
  inspection_provider: "inspection",
};

// In-memory state for instant client-side search filtering and dropdown syncing
const state = {
  currentUser: null,
  organizations: [],
  users: [],
  vehicles: [],
};

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */

document.addEventListener("DOMContentLoaded", initDmtDashboard);

/**
 * Verifies DMT Admin access, mounts shared navbar, binds UI events,
 * and loads all three admin datasets in parallel.
 */
async function initDmtDashboard() {
  const user = await requireAuth(["dmt_admin"]);
  if (!user) return; // Redirect handled by authGuard

  state.currentUser = user;
  renderNavbar(user);

  setupTabs();
  setupModals();
  setupOrganizationHandlers();
  setupUserHandlers();
  setupVehicleHandlers();

  // Global refresh button
  const refreshBtn = document.getElementById("btn-refresh-all");
  refreshBtn?.addEventListener("click", async () => {
    setButtonLoading(refreshBtn, true, "Refreshing...");
    await loadAllData();
    setButtonLoading(refreshBtn, false);
    showToast("Dashboard data refreshed.", "info");
  });

  await loadAllData();
}

/**
 * Loads organizations, users, and vehicles concurrently.
 */
async function loadAllData() {
  await Promise.all([
    loadOrganizations(),
    loadUsers(),
    loadVehicles(),
  ]);
}

/* ==========================================================================
   TABS & MODAL NAVIGATION
   ========================================================================== */

/**
 * Wires tab buttons to show/hide their matching tab panels.
 */
function setupTabs() {
  const tabButtons = document.querySelectorAll(".tab-btn");
  const tabPanels = document.querySelectorAll(".tab-panel");

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;

      tabButtons.forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle("active", isActive);
        b.setAttribute("aria-selected", String(isActive));
      });

      tabPanels.forEach((panel) => {
        panel.classList.toggle("hidden", panel.id !== `tab-panel-${target}`);
      });
    });
  });
}

/**
 * Enables closing modals via close buttons, backdrop clicks, or Escape key.
 */
function setupModals() {
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop.id);
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach((m) => {
        closeModal(m.id);
      });
    }
  });
}

function openModal(modalId) {
  document.getElementById(modalId)?.classList.remove("hidden");
}

function closeModal(modalId) {
  document.getElementById(modalId)?.classList.add("hidden");
}

/* ==========================================================================
   TAB 1: ORGANIZATIONS
   Endpoints: GET /organizations, POST /organizations, PATCH /organizations/{id}
   ========================================================================== */

function setupOrganizationHandlers() {
  const createForm = document.getElementById("create-org-form");
  const editForm = document.getElementById("edit-org-form");

  createForm?.addEventListener("submit", handleCreateOrganization);
  editForm?.addEventListener("submit", handleEditOrganizationName);

  // Local text search + server-backed type/status filters
  document.getElementById("org-search-input")?.addEventListener("input", renderOrganizationsTable);
  document.getElementById("org-filter-type")?.addEventListener("change", loadOrganizations);
  document.getElementById("org-filter-status")?.addEventListener("change", loadOrganizations);
}

/**
 * Fetches organizations with optional server-side query filters.
 */
async function loadOrganizations() {
  const tbody = document.getElementById("organizations-tbody");
  const typeFilter = document.getElementById("org-filter-type")?.value || "";
  const statusFilter = document.getElementById("org-filter-status")?.value || "";

  const params = new URLSearchParams();
  if (typeFilter) params.set("org_type", typeFilter);
  if (statusFilter) params.set("is_active", statusFilter);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const data = await apiClient.get(`/organizations${query}`);
    state.organizations = Array.isArray(data) ? data : [];

    // Update top summary card only when viewing unfiltered list
    if (!typeFilter && !statusFilter) {
      document.getElementById("stat-org-count").textContent = String(state.organizations.length);
      populateOrgFilterDropdown();
      updateInviteOrgDropdown();
    }

    renderOrganizationsTable();
  } catch (err) {
    renderEmptyRow(tbody, 6, `Failed to load organizations: ${err.message}`);
  }
}

/**
 * Renders the organizations table safely using DOM creation helpers.
 */
function renderOrganizationsTable() {
  const tbody = document.getElementById("organizations-tbody");
  const countLabel = document.getElementById("org-count-label");
  const search = (document.getElementById("org-search-input")?.value || "").trim().toLowerCase();

  const filtered = state.organizations.filter((org) => {
    if (!search) return true;
    return (
      (org.name || "").toLowerCase().includes(search) ||
      (org.registration_no || "").toLowerCase().includes(search)
    );
  });

  countLabel.textContent = `${filtered.length} organization(s)`;
  tbody.textContent = "";

  if (filtered.length === 0) {
    renderEmptyRow(tbody, 6, "No organizations match the current filters.");
    return;
  }

  for (const org of filtered) {
    const tr = document.createElement("tr");

    // Name
    tr.appendChild(createEl("td", "font-semibold", org.name));

    // Org type badge
    const tdType = document.createElement("td");
    tdType.appendChild(createBadge(formatOrgType(org.org_type), "info"));
    tr.appendChild(tdType);

    // Registration number
    tr.appendChild(createEl("td", "text-mono text-sm", org.registration_no));

    // Active / Inactive badge
    const tdStatus = document.createElement("td");
    tdStatus.appendChild(
      createBadge(org.is_active ? "Active" : "Inactive", getBadgeVariant(org.is_active))
    );
    tr.appendChild(tdStatus);

    // Created date
    tr.appendChild(createEl("td", "text-sm text-muted", formatDateSL(org.created_at)));

    // Actions: Rename + Toggle Active (protect primary DMT org from deactivation)
    const tdActions = createEl("td", "actions-cell");

    const renameBtn = createEl("button", "btn btn-sm btn-secondary", "Rename");
    renameBtn.type = "button";
    renameBtn.addEventListener("click", () => openEditOrgModal(org));
    tdActions.appendChild(renameBtn);

    const isDmtOrg = org.org_type === "dmt";
    const toggleBtn = createEl(
      "button",
      `btn btn-sm ${org.is_active ? "btn-danger" : "btn-success"}`,
      org.is_active ? "Deactivate" : "Activate"
    );
    toggleBtn.type = "button";

    if (isDmtOrg && org.is_active) {
      toggleBtn.disabled = true;
      toggleBtn.title = "The primary DMT organization cannot be deactivated.";
    } else {
      toggleBtn.addEventListener("click", () => handleToggleOrganization(org, toggleBtn));
    }
    tdActions.appendChild(toggleBtn);

    tr.appendChild(tdActions);
    tbody.appendChild(tr);
  }
}

/**
 * Handles POST /organizations form submission.
 */
async function handleCreateOrganization(event) {
  event.preventDefault();
  const alertEl = document.getElementById("org-form-alert");
  const submitBtn = document.getElementById("btn-create-org");
  clearAlert(alertEl);

  const payload = {
    name: document.getElementById("org-name").value.trim(),
    org_type: document.getElementById("org-type").value,
    registration_no: document.getElementById("org-reg-no").value.trim(),
  };

  if (!payload.name || !payload.org_type || !payload.registration_no) {
    showAlert(alertEl, "Please complete all required organization fields.");
    return;
  }

  setButtonLoading(submitBtn, true, "Saving...");
  try {
    await apiClient.post("/organizations", payload);
    event.target.reset();
    showToast(`Organization "${payload.name}" created successfully.`, "success");
    await loadOrganizations();
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/**
 * Opens the rename modal pre-filled with the selected organization's details.
 */
function openEditOrgModal(org) {
  clearAlert(document.getElementById("edit-org-alert"));
  document.getElementById("edit-org-id").value = org.id;
  document.getElementById("edit-org-name").value = org.name || "";
  openModal("edit-org-modal");
}

/**
 * Handles PATCH /organizations/{org_id} for updating an organization's name.
 */
async function handleEditOrganizationName(event) {
  event.preventDefault();
  const alertEl = document.getElementById("edit-org-alert");
  const submitBtn = document.getElementById("btn-save-org-name");
  clearAlert(alertEl);

  const orgId = document.getElementById("edit-org-id").value;
  const newName = document.getElementById("edit-org-name").value.trim();

  if (!newName) {
    showAlert(alertEl, "Organization name cannot be empty.");
    return;
  }

  setButtonLoading(submitBtn, true, "Saving...");
  try {
    await apiClient.patch(`/organizations/${orgId}`, { name: newName });
    closeModal("edit-org-modal");
    showToast("Organization name updated.", "success");
    await loadOrganizations();
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/**
 * Handles PATCH /organizations/{org_id} to activate or deactivate an organization.
 */
async function handleToggleOrganization(org, buttonEl) {
  const nextActive = !org.is_active;
  const actionWord = nextActive ? "activate" : "deactivate";

  if (!window.confirm(`Are you sure you want to ${actionWord} "${org.name}"?`)) {
    return;
  }

  setButtonLoading(buttonEl, true, "Saving...");
  try {
    await apiClient.patch(`/organizations/${org.id}`, { is_active: nextActive });
    showToast(`Organization "${org.name}" is now ${nextActive ? "active" : "inactive"}.`, "success");
    await loadOrganizations();
  } catch (err) {
    showToast(err.message, "error");
    setButtonLoading(buttonEl, false);
  }
}

/* ==========================================================================
   TAB 2: USERS & INVITES
   Endpoints:
     - POST /dmt/users/invite-owner ({ email })
     - POST /organizations/{org_id}/users/invite ({ email })
     - GET /dmt/users?role=&organization_id=&is_active=
     - PATCH /dmt/users/{user_id}/status ({ is_active })
   ========================================================================== */

function setupUserHandlers() {
  const inviteForm = document.getElementById("invite-user-form");
  const roleSelect = document.getElementById("invite-role");

  roleSelect?.addEventListener("change", updateInviteOrgDropdown);
  inviteForm?.addEventListener("submit", handleInviteUser);

  document.getElementById("user-search-input")?.addEventListener("input", renderUsersTable);
  document.getElementById("user-filter-role")?.addEventListener("change", loadUsers);
  document.getElementById("user-filter-org")?.addEventListener("change", loadUsers);
  document.getElementById("user-filter-status")?.addEventListener("change", loadUsers);
}

/**
 * Populates the organization filter dropdown on the Users tab.
 */
function populateOrgFilterDropdown() {
  const select = document.getElementById("user-filter-org");
  if (!select) return;

  const previous = select.value;
  select.textContent = "";
  select.appendChild(createEl("option", "", "All Organizations"));
  select.firstChild.value = "";

  for (const org of state.organizations) {
    const opt = createEl("option", "", `${org.name} (${formatOrgType(org.org_type)})`);
    opt.value = org.id;
    select.appendChild(opt);
  }

  select.value = previous;
}

/**
 * Dynamically hides Organization select for `vehicle_owner` invites,
 * or shows only active organizations matching the chosen institutional role.
 */
async function updateInviteOrgDropdown() {
  const role = document.getElementById("invite-role")?.value || "";
  const orgGroup = document.getElementById("invite-org-group");
  const orgSelect = document.getElementById("invite-org-select");
  if (!orgGroup || !orgSelect) return;

  // Vehicle Owners do not belong to an organization
  if (!role || role === "vehicle_owner") {
    orgGroup.classList.add("hidden");
    orgSelect.required = false;
    orgSelect.value = "";
    return;
  }

  const requiredOrgType = ROLE_TO_ORG_TYPE[role];
  orgGroup.classList.remove("hidden");
  orgSelect.required = true;
  orgSelect.textContent = "";

  const placeholder = createEl("option", "", "Loading matching organizations...");
  placeholder.value = "";
  orgSelect.appendChild(placeholder);

  try {
    // Query active organizations of the exact matching org_type directly
    const orgs = await apiClient.get(
      `/organizations?org_type=${encodeURIComponent(requiredOrgType)}&is_active=true`
    );

    orgSelect.textContent = "";
    const defaultOpt = createEl(
      "option",
      "",
      orgs.length > 0 ? "Select active organization..." : `No active ${formatOrgType(requiredOrgType)} organizations found`
    );
    defaultOpt.value = "";
    orgSelect.appendChild(defaultOpt);

    for (const org of orgs) {
      const opt = createEl("option", "", `${org.name} (${org.registration_no})`);
      opt.value = org.id;
      orgSelect.appendChild(opt);
    }
  } catch (err) {
    orgSelect.textContent = "";
    const errOpt = createEl("option", "", "Failed to load organizations");
    errOpt.value = "";
    orgSelect.appendChild(errOpt);
  }
}

/**
 * Routes DMT email-only invitations to the exact endpoint for the chosen role.
 * Never sends a `role` field in the JSON body (backend derives role from endpoint/org).
 */
async function handleInviteUser(event) {
  event.preventDefault();
  const alertEl = document.getElementById("invite-form-alert");
  const submitBtn = document.getElementById("btn-send-invite");
  clearAlert(alertEl);

  const role = document.getElementById("invite-role").value;
  const orgId = document.getElementById("invite-org-select").value;
  const email = document.getElementById("invite-email").value.trim().toLowerCase();

  if (!role || !email) {
    showAlert(alertEl, "Please select a role and enter a valid email address.");
    return;
  }

  if (role !== "vehicle_owner" && !orgId) {
    showAlert(alertEl, "Please select an active organization for this institutional role.");
    return;
  }

  const endpoint =
    role === "vehicle_owner"
      ? "/dmt/users/invite-owner"
      : `/organizations/${encodeURIComponent(orgId)}/users/invite`;

  setButtonLoading(submitBtn, true, "Sending...");
  try {
    await apiClient.post(endpoint, { email });
    event.target.reset();
    updateInviteOrgDropdown();
    showToast(`Invitation sent to ${email}.`, "success");
    await loadUsers();
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/**
 * Fetches users with optional role, organization, and active status filters.
 */
async function loadUsers() {
  const tbody = document.getElementById("users-tbody");
  const roleFilter = document.getElementById("user-filter-role")?.value || "";
  const orgFilter = document.getElementById("user-filter-org")?.value || "";
  const statusFilter = document.getElementById("user-filter-status")?.value || "";

  const params = new URLSearchParams();
  if (roleFilter) params.set("role", roleFilter);
  if (orgFilter) params.set("organization_id", orgFilter);
  if (statusFilter) params.set("is_active", statusFilter);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const data = await apiClient.get(`/dmt/users${query}`);
    state.users = Array.isArray(data) ? data : [];

    if (!roleFilter && !orgFilter && !statusFilter) {
      document.getElementById("stat-user-count").textContent = String(state.users.length);
    }

    renderUsersTable();
  } catch (err) {
    renderEmptyRow(tbody, 7, `Failed to load users: ${err.message}`);
  }
}

/**
 * Resolves organization display name from response payload or cached organizations.
 */
function resolveOrgName(user) {
  if (user.organization_name) return user.organization_name;
  if (user.organization?.name) return user.organization.name;
  if (!user.organization_id) return "—";
  const match = state.organizations.find((o) => o.id === user.organization_id);
  return match ? match.name : user.organization_id;
}

/**
 * Renders the system users table safely and hides self-deactivation on the logged-in admin.
 */
function renderUsersTable() {
  const tbody = document.getElementById("users-tbody");
  const countLabel = document.getElementById("user-count-label");
  const search = (document.getElementById("user-search-input")?.value || "").trim().toLowerCase();

  const filtered = state.users.filter((u) => {
    if (!search) return true;
    return (
      (u.full_name || "").toLowerCase().includes(search) ||
      (u.email || "").toLowerCase().includes(search) ||
      (u.nic || "").toLowerCase().includes(search)
    );
  });

  countLabel.textContent = `${filtered.length} user(s)`;
  tbody.textContent = "";

  if (filtered.length === 0) {
    renderEmptyRow(tbody, 7, "No users match the current filters.");
    return;
  }

  for (const user of filtered) {
    const tr = document.createElement("tr");
    const isSelf = state.currentUser && user.id === state.currentUser.id;

    // Full name (+ You badge for self)
    const tdName = createEl("td", "font-semibold");
    tdName.appendChild(createEl("span", "", user.full_name || "Pending Profile"));
    if (isSelf) {
      tdName.appendChild(document.createTextNode(" "));
      tdName.appendChild(createBadge("You", "neutral"));
    }
    tr.appendChild(tdName);

    // Email
    tr.appendChild(createEl("td", "text-sm", user.email));

    // Role badge
    const tdRole = document.createElement("td");
    tdRole.appendChild(createBadge(formatRole(user.role), "info"));
    tr.appendChild(tdRole);

    // Organization
    tr.appendChild(createEl("td", "text-sm", resolveOrgName(user)));

    // NIC & Phone
    const tdContact = createEl("td", "text-xs text-muted");
    tdContact.appendChild(createEl("div", "text-mono", user.nic || "NIC not set"));
    tdContact.appendChild(createEl("div", "", user.phone || "—"));
    tr.appendChild(tdContact);

    // Status
    const tdStatus = document.createElement("td");
    tdStatus.appendChild(
      createBadge(user.is_active ? "Active" : "Inactive", getBadgeVariant(user.is_active))
    );
    tr.appendChild(tdStatus);

    // Actions (prevent self-deactivation)
    const tdActions = createEl("td", "actions-cell");
    if (isSelf) {
      tdActions.appendChild(createEl("span", "text-xs text-muted", "Current Admin"));
    } else {
      const toggleBtn = createEl(
        "button",
        `btn btn-sm ${user.is_active ? "btn-danger" : "btn-success"}`,
        user.is_active ? "Deactivate" : "Activate"
      );
      toggleBtn.type = "button";
      toggleBtn.addEventListener("click", () => handleToggleUserStatus(user, toggleBtn));
      tdActions.appendChild(toggleBtn);
    }
    tr.appendChild(tdActions);

    tbody.appendChild(tr);
  }
}

/**
 * Handles PATCH /dmt/users/{user_id}/status to activate or deactivate a user.
 */
async function handleToggleUserStatus(user, buttonEl) {
  const nextActive = !user.is_active;
  const actionWord = nextActive ? "activate" : "deactivate";

  if (!window.confirm(`Are you sure you want to ${actionWord} ${user.email}?`)) {
    return;
  }

  setButtonLoading(buttonEl, true, "Saving...");
  try {
    await apiClient.patch(`/dmt/users/${user.id}/status`, { is_active: nextActive });
    showToast(`User ${user.email} is now ${nextActive ? "active" : "inactive"}.`, "success");
    await loadUsers();
  } catch (err) {
    showToast(err.message, "error");
    setButtonLoading(buttonEl, false);
  }
}

/* ==========================================================================
   TAB 3: VEHICLES & OWNERSHIP TRANSFERS
   Endpoints:
     - GET /vehicles?vehicle_type=&reg_status=
     - POST /vehicles
     - PATCH /vehicles/{id} ({ reg_status })
     - POST /vehicles/{id}/transfer-ownership ({ new_owner_nic, transfer_date? })
   ========================================================================== */

function setupVehicleHandlers() {
  document.getElementById("register-vehicle-form")?.addEventListener("submit", handleRegisterVehicle);
  document.getElementById("transfer-ownership-form")?.addEventListener("submit", handleTransferOwnership);

  document.getElementById("vehicle-search-input")?.addEventListener("input", renderVehiclesTable);
  document.getElementById("vehicle-filter-type")?.addEventListener("change", loadVehicles);
  document.getElementById("vehicle-filter-status")?.addEventListener("change", loadVehicles);
}

/**
 * Fetches all registered vehicles with optional type and registration status filters.
 */
async function loadVehicles() {
  const tbody = document.getElementById("vehicles-tbody");
  const typeFilter = document.getElementById("vehicle-filter-type")?.value || "";
  const statusFilter = document.getElementById("vehicle-filter-status")?.value || "";

  const params = new URLSearchParams();
  if (typeFilter) params.set("vehicle_type", typeFilter);
  if (statusFilter) params.set("reg_status", statusFilter);

  const query = params.toString() ? `?${params.toString()}` : "";

  try {
    const data = await apiClient.get(`/vehicles${query}`);
    state.vehicles = Array.isArray(data) ? data : [];

    if (!typeFilter && !statusFilter) {
      document.getElementById("stat-vehicle-count").textContent = String(state.vehicles.length);
    }

    renderVehiclesTable();
  } catch (err) {
    renderEmptyRow(tbody, 6, `Failed to load vehicles: ${err.message}`);
  }
}

/**
 * Renders the vehicles table with inline registration status dropdowns,
 * View History links, and Transfer Ownership triggers.
 */
function renderVehiclesTable() {
  const tbody = document.getElementById("vehicles-tbody");
  const countLabel = document.getElementById("vehicle-count-label");
  const search = (document.getElementById("vehicle-search-input")?.value || "").trim().toLowerCase();

  const filtered = state.vehicles.filter((v) => {
    if (!search) return true;
    return (
      (v.plate_number || "").toLowerCase().includes(search) ||
      (v.make || "").toLowerCase().includes(search) ||
      (v.model || "").toLowerCase().includes(search) ||
      (v.vin_chassis || "").toLowerCase().includes(search)
    );
  });

  countLabel.textContent = `${filtered.length} vehicle(s)`;
  tbody.textContent = "";

  if (filtered.length === 0) {
    renderEmptyRow(tbody, 6, "No vehicles match the current filters.");
    return;
  }

  for (const vehicle of filtered) {
    const tr = document.createElement("tr");

    // Plate number
    tr.appendChild(createEl("td", "font-semibold text-mono", vehicle.plate_number));

    // Make / Model / Year / Color
    const tdSpecs = document.createElement("td");
    tdSpecs.appendChild(createEl("div", "font-semibold", `${vehicle.make} ${vehicle.model}`));
    tdSpecs.appendChild(
      createEl("div", "text-xs text-muted", `${vehicle.year} • ${vehicle.color}`)
    );
    tr.appendChild(tdSpecs);

    // Type / Fuel
    const tdType = document.createElement("td");
    tdType.appendChild(createEl("div", "text-sm", formatVehicleType(vehicle.vehicle_type)));
    tdType.appendChild(createEl("div", "text-xs text-muted", formatFuelType(vehicle.fuel_type)));
    tr.appendChild(tdType);

    // VIN / Engine
    const tdIds = createEl("td", "text-xs text-mono text-muted");
    tdIds.appendChild(createEl("div", "", `VIN: ${vehicle.vin_chassis}`));
    tdIds.appendChild(createEl("div", "", `ENG: ${vehicle.engine_no}`));
    tr.appendChild(tdIds);

    // Inline Registration Status Dropdown (PATCH /vehicles/{id})
    const tdStatus = document.createElement("td");
    const statusWrap = createEl("div", "flex-gap");
    statusWrap.appendChild(
      createBadge(formatEnum(vehicle.reg_status), getBadgeVariant(vehicle.reg_status))
    );

    const statusSelect = createEl("select", "form-select form-select-sm");
    statusSelect.setAttribute("aria-label", `Change status for ${vehicle.plate_number}`);
    ["active", "suspended", "cancelled"].forEach((st) => {
      const opt = createEl("option", "", formatEnum(st));
      opt.value = st;
      if (vehicle.reg_status === st) opt.selected = true;
      statusSelect.appendChild(opt);
    });
    statusSelect.addEventListener("change", () =>
      handleUpdateVehicleStatus(vehicle, statusSelect)
    );

    statusWrap.appendChild(statusSelect);
    tdStatus.appendChild(statusWrap);
    tr.appendChild(tdStatus);

    // Actions: View Full Details + Transfer Ownership
    const tdActions = createEl("td", "actions-cell");

    const viewLink = createEl("a", "btn btn-sm btn-secondary", "Details");
    viewLink.href = `vehicle-details.html?id=${encodeURIComponent(vehicle.id)}`;
    tdActions.appendChild(viewLink);

    const transferBtn = createEl("button", "btn btn-sm btn-primary", "Transfer");
    transferBtn.type = "button";
    transferBtn.addEventListener("click", () => openTransferModal(vehicle));
    tdActions.appendChild(transferBtn);

    tr.appendChild(tdActions);
    tbody.appendChild(tr);
  }
}

/**
 * Handles POST /vehicles registration submission.
 */
async function handleRegisterVehicle(event) {
  event.preventDefault();
  const alertEl = document.getElementById("vehicle-form-alert");
  const submitBtn = document.getElementById("btn-register-vehicle");
  clearAlert(alertEl);

  const yearVal = Number.parseInt(document.getElementById("veh-year").value, 10);
  const fuelVal = document.getElementById("veh-fuel").value;

  const payload = {
    plate_number: cleanPlate(document.getElementById("veh-plate").value),
    vin_chassis: document.getElementById("veh-vin").value.trim().toUpperCase(),
    engine_no: document.getElementById("veh-engine").value.trim().toUpperCase(),
    vehicle_type: document.getElementById("veh-type").value,
    make: document.getElementById("veh-make").value.trim(),
    model: document.getElementById("veh-model").value.trim(),
    year: yearVal,
    color: document.getElementById("veh-color").value.trim(),
    owner_nic: document.getElementById("veh-owner-nic").value.trim(),
  };

  // Include optional fuel_type only when selected
  if (fuelVal) {
    payload.fuel_type = fuelVal;
  }

  if (Number.isNaN(yearVal) || yearVal < 1900 || yearVal > 2100) {
    showAlert(alertEl, "Please enter a valid manufacture year between 1900 and 2100.");
    return;
  }

  setButtonLoading(submitBtn, true, "Saving...");
  try {
    await apiClient.post("/vehicles", payload);
    event.target.reset();
    showToast(`Vehicle ${payload.plate_number} registered successfully.`, "success");
    await loadVehicles();
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/**
 * Handles PATCH /vehicles/{id} to update registration status (active/suspended/cancelled).
 */
async function handleUpdateVehicleStatus(vehicle, selectEl) {
  const newStatus = selectEl.value;
  const previousStatus = vehicle.reg_status;

  if (newStatus === previousStatus) return;

  selectEl.disabled = true;
  try {
    await apiClient.patch(`/vehicles/${vehicle.id}`, { reg_status: newStatus });
    showToast(
      `Vehicle ${vehicle.plate_number} status updated to ${formatEnum(newStatus)}.`,
      "success"
    );
    await loadVehicles();
  } catch (err) {
    selectEl.value = previousStatus;
    showToast(err.message, "error");
    selectEl.disabled = false;
  }
}

/**
 * Opens the ownership transfer modal for the selected vehicle.
 */
function openTransferModal(vehicle) {
  clearAlert(document.getElementById("transfer-form-alert"));
  document.getElementById("transfer-ownership-form").reset();
  document.getElementById("transfer-vehicle-id").value = vehicle.id;
  document.getElementById("transfer-vehicle-label").textContent =
    `${vehicle.plate_number} (${vehicle.make} ${vehicle.model})`;
  openModal("transfer-modal");
}

/**
 * Handles POST /vehicles/{id}/transfer-ownership submission.
 */
async function handleTransferOwnership(event) {
  event.preventDefault();
  const alertEl = document.getElementById("transfer-form-alert");
  const submitBtn = document.getElementById("btn-confirm-transfer");
  clearAlert(alertEl);

  const vehicleId = document.getElementById("transfer-vehicle-id").value;
  const newOwnerNic = document.getElementById("transfer-new-nic").value.trim();
  const transferDate = document.getElementById("transfer-date").value;

  if (!newOwnerNic) {
    showAlert(alertEl, "New Owner NIC is required.");
    return;
  }

  const payload = { new_owner_nic: newOwnerNic };
  if (transferDate) {
    payload.transfer_date = transferDate;
  }

  setButtonLoading(submitBtn, true, "Transferring...");
  try {
    await apiClient.post(`/vehicles/${vehicleId}/transfer-ownership`, payload);
    closeModal("transfer-modal");
    showToast("Vehicle ownership transferred successfully.", "success");
    await loadVehicles();
  } catch (err) {
    showAlert(alertEl, err.message);
  } finally {
    setButtonLoading(submitBtn, false);
  }
}

/* ==========================================================================
   SMALL TABLE HELPER
   ========================================================================== */

/**
 * Renders a single spanning empty/error message row inside a table body.
 */
function renderEmptyRow(tbody, colSpan, message) {
  if (!tbody) return;
  tbody.textContent = "";
  const tr = document.createElement("tr");
  const td = createEl("td", "empty-state", message);
  td.colSpan = colSpan;
  tr.appendChild(td);
  tbody.appendChild(tr);
}
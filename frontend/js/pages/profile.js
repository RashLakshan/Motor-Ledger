/**
 * Account Profile Page Controller
 * - Protects page with requireAuth() using GET /users/me as the authoritative source
 * - Keeps email, role, organization, account status, and NIC strictly read-only
 * - Allows full_name, phone, and address updates via PATCH /users/me for public_user and vehicle_owner
 */
import { apiClient, ApiError } from "../core/apiClient.js";
import { requireAuth, getHomeUrlForRole } from "../core/authGuard.js";
import { formatRole, formatDateTimeSL } from "../core/formatters.js";
import {
  renderNavbar,
  renderFooter,
  renderPageHeader,
  createBadge,
  createStatusBadge,
  renderStateBox,
  renderApiErrorState,
  showAlert,
  clearAlert,
  setFieldError,
  clearFormErrors,
  applyApiValidationErrors,
  setButtonLoading,
  showToast,
} from "../core/ui.js";

const SELF_EDITABLE_ROLES = new Set(["public_user", "vehicle_owner"]);

function populateIdentityCard(user) {
  const emailEl = document.getElementById("identity-email");
  const roleEl = document.getElementById("identity-role");
  const orgRow = document.getElementById("identity-org-row");
  const orgEl = document.getElementById("identity-org");
  const nicEl = document.getElementById("identity-nic");
  const createdEl = document.getElementById("identity-created");
  const statusBadgeMount = document.getElementById("identity-status-badge");

  if (emailEl) emailEl.textContent = user.email || "—";
  if (roleEl) {
    roleEl.textContent = "";
    roleEl.appendChild(createBadge(formatRole(user.role), "info", "shield"));
  }
  if (orgRow && orgEl) {
    if (user.organization_name) {
      orgEl.textContent = user.organization_name;
      orgRow.classList.remove("hidden");
    } else {
      orgRow.classList.add("hidden");
    }
  }
  if (nicEl) nicEl.textContent = user.nic || "—";
  if (createdEl) createdEl.textContent = formatDateTimeSL(user.created_at);

  if (statusBadgeMount) {
    statusBadgeMount.textContent = "";
    statusBadgeMount.appendChild(createStatusBadge(user.is_active));
  }
}

export async function initProfilePage() {
  const headerRoot = document.getElementById("page-header-root");
  const stateBox = document.getElementById("profile-state-box");
  const contentWrap = document.getElementById("profile-content");
  const alertBox = document.getElementById("profile-alert");
  const readonlyNote = document.getElementById("institutional-readonly-note");
  const form = document.getElementById("profile-form");
  const formActions = document.getElementById("profile-form-actions");
  const saveBtn = document.getElementById("profile-save-btn");

  const fullNameInput = document.getElementById("full_name");
  const phoneInput = document.getElementById("phone");
  const addressInput = document.getElementById("address");
  const nicReadonlyInput = document.getElementById("nic_readonly");

  renderNavbar(null, { layout: "top" });
  renderFooter();

  stateBox?.classList.remove("hidden");
  renderStateBox(stateBox, {
    state: "loading",
    title: "Loading profile",
    message: "Verifying your account identity...",
  });

  const user = await requireAuth([], {
    onForbidden: (err) => {
      contentWrap?.classList.add("hidden");
      stateBox?.classList.remove("hidden");
      renderApiErrorState(stateBox, err, { contextLabel: "profile" });
    },
    onError: (err) => {
      contentWrap?.classList.add("hidden");
      stateBox?.classList.remove("hidden");
      renderApiErrorState(stateBox, err, {
        contextLabel: "profile",
        onRetry: () => initProfilePage(),
      });
    },
  });

  if (!user) return;

  stateBox?.classList.add("hidden");
  contentWrap?.classList.remove("hidden");

  renderNavbar(user);
  renderFooter(user);
  renderPageHeader(headerRoot, {
    title: "Account profile",
    subtitle: "Review your verified registry identity and manage your contact details.",
    breadcrumbs: [
      { label: "Home", href: getHomeUrlForRole(user.role) },
      { label: "Profile" },
    ],
  });

  populateIdentityCard(user);

  if (fullNameInput) fullNameInput.value = user.full_name || "";
  if (phoneInput) phoneInput.value = user.phone || "";
  if (addressInput) addressInput.value = user.address || "";
  if (nicReadonlyInput) nicReadonlyInput.value = user.nic || "";

  const canEditContact = SELF_EDITABLE_ROLES.has(user.role);

  if (!canEditContact) {
    [fullNameInput, phoneInput, addressInput].forEach((input) => {
      if (input) {
        input.readOnly = true;
        input.disabled = true;
      }
    });
    formActions?.classList.add("hidden");
    if (readonlyNote) {
      showAlert(
        readonlyNote,
        "Institutional staff and DMT administrator profile details are managed by DMT administration.",
        "info"
      );
    }
    return;
  }

  [fullNameInput, phoneInput, addressInput].forEach((input) => {
    input?.addEventListener("input", () => {
      setFieldError(input, "");
      clearAlert(alertBox);
    });
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAlert(alertBox);
    clearFormErrors(form);

    const full_name = String(fullNameInput?.value || "").trim();
    const phone = String(phoneInput?.value || "").trim();
    const address = String(addressInput?.value || "").trim();

    let hasError = false;
    if (!full_name || full_name.length > 150) {
      setFieldError(fullNameInput, "Full name is required (maximum 150 characters).");
      hasError = true;
    }
    if (!phone || phone.length > 20) {
      setFieldError(phoneInput, "Phone number is required (maximum 20 characters).");
      hasError = true;
    }
    if (!address) {
      setFieldError(addressInput, "Residential address is required.");
      hasError = true;
    }

    if (hasError) {
      showAlert(alertBox, "Please fix the highlighted fields before saving.", "error");
      return;
    }

    setButtonLoading(saveBtn, true, "Saving...");

    try {
      // Never send NIC, role, organization, or email in profile updates
      const updatedUser = await apiClient.patch("/users/me", {
        full_name,
        phone,
        address,
      });

      if (fullNameInput) fullNameInput.value = updatedUser.full_name || "";
      if (phoneInput) phoneInput.value = updatedUser.phone || "";
      if (addressInput) addressInput.value = updatedUser.address || "";
      populateIdentityCard(updatedUser);
      renderNavbar(updatedUser);
      showAlert(alertBox, "Contact details updated successfully.", "success");
      showToast("Profile updated.", "success");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422 || err.status === 400) {
          applyApiValidationErrors(form, err, alertBox);
        } else if (err.status === 403) {
          showAlert(
            alertBox,
            err.message || "You do not have permission to update this profile.",
            "error"
          );
        } else if (err.status >= 500) {
          showAlert(
            alertBox,
            "The profile service is temporarily unavailable. Please try again shortly.",
            "error"
          );
        } else if (err.status !== 401) {
          showAlert(alertBox, err.message || "Failed to update profile.", "error");
        }
      } else {
        showAlert(alertBox, "Failed to update profile. Please try again.", "error");
      }
    } finally {
      setButtonLoading(saveBtn, false);
    }
  });
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initProfilePage();
}

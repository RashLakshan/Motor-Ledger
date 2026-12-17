/**
 * Complete Profile Onboarding Controller
 * - Shown when an authenticated Supabase user gets 404 on GET /users/me
 * - Collects ONLY backend UserProfileCreateRequest fields: full_name, phone, nic, address
 * - Routes using the role returned by POST /complete-profile (or validated ?next= return path)
 */
import { getSession, signOut, getAuthErrorMessage } from "../core/supabaseClient.js";
import { apiClient, ApiError } from "../core/apiClient.js";
import {
  fetchCurrentUserProfile,
  getRequestedReturnPath,
  buildAuthRedirectUrl,
  resolvePostAuthUrl,
} from "../core/authGuard.js";
import { normalizeNic, isValidSriLankanNic } from "../core/formatters.js";
import {
  renderNavbar,
  renderFooter,
  renderStateBox,
  showAlert,
  clearAlert,
  setFieldError,
  clearFormErrors,
  applyApiValidationErrors,
  setButtonLoading,
  showToast,
} from "../core/ui.js";

export async function initCompleteProfilePage({
  navigate = (url) => {
    window.location.href = url;
  },
} = {}) {
  renderNavbar(null, { layout: "top" });
  renderFooter();

  const form = document.getElementById("complete-profile-form");
  const stateBox = document.getElementById("complete-profile-state");
  const alertBox = document.getElementById("complete-profile-alert");
  const submitBtn = document.getElementById("complete-profile-submit-btn");
  const signOutBtn = document.getElementById("onboarding-signout-btn");

  const fullNameInput = document.getElementById("full_name");
  const phoneInput = document.getElementById("phone");
  const nicInput = document.getElementById("nic");
  const addressInput = document.getElementById("address");

  const requestedNext = getRequestedReturnPath();
  const loginUrl = buildAuthRedirectUrl("login.html", requestedNext);

  let submitting = false;

  signOutBtn?.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await signOut().catch(() => {});
    navigate(loginUrl);
  });

  [fullNameInput, phoneInput, nicInput, addressInput].forEach((input) => {
    input?.addEventListener("input", () => {
      setFieldError(input, "");
      clearAlert(alertBox);
    });
  });

  nicInput?.addEventListener("blur", () => {
    if (nicInput.value) {
      nicInput.value = normalizeNic(nicInput.value);
    }
  });

  async function verifyNeedsOnboarding() {
    let session;
    try {
      session = await getSession();
    } catch (err) {
      form?.classList.add("hidden");
      stateBox?.classList.remove("hidden");
      renderStateBox(stateBox, {
        state: "network-error",
        title: "Could not verify your sign-in",
        message: getAuthErrorMessage(err),
        actionLabel: "Try again",
        onAction: () => verifyNeedsOnboarding(),
      });
      return false;
    }
    if (!session?.access_token) {
      navigate(loginUrl);
      return false;
    }

    try {
      const existing = await fetchCurrentUserProfile({ redirectOn401: false });
      if (existing) {
        if (existing.is_active === false) {
          form?.classList.add("hidden");
          stateBox?.classList.remove("hidden");
          renderStateBox(stateBox, {
            state: "permission-denied",
            title: "Account deactivated",
            message: "Your account or organization is deactivated. Please contact DMT support.",
          });
          return false;
        }
        navigate(resolvePostAuthUrl(existing.role, requestedNext));
        return false;
      }
      // 404 -> user needs onboarding
      stateBox?.classList.add("hidden");
      form?.classList.remove("hidden");
      return true;
    } catch (err) {
      form?.classList.add("hidden");
      stateBox?.classList.remove("hidden");
      if (err instanceof ApiError && err.status === 401) {
        await signOut().catch(() => {});
        navigate(loginUrl);
        return false;
      }
      if (err instanceof ApiError && err.status === 403) {
        renderStateBox(stateBox, {
          state: "permission-denied",
          title: "Account deactivated",
          message: err.message || "Your account or organization is deactivated. Please contact DMT support.",
        });
        return false;
      }
      if (err instanceof ApiError && err.status === 0) {
        renderStateBox(stateBox, {
          state: "network-error",
          title: "Cannot connect to backend server",
          message:
            "The profile service could not be reached. Please make sure the FastAPI backend is running and try again. If the problem continues, contact support or check the app configuration.",
          actionLabel: "Try again",
          onAction: () => verifyNeedsOnboarding(),
        });
        return false;
      }
      renderStateBox(stateBox, {
        state: err instanceof ApiError && err.status >= 500 ? "server-error" : "network-error",
        title: "Could not verify your profile",
        message: err.message || "The profile service is temporarily unavailable. Please try again.",
        actionLabel: "Try again",
        onAction: () => verifyNeedsOnboarding(),
      });
      return false;
    }
  }

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting || form.classList.contains("hidden")) return;
    clearAlert(alertBox);
    clearFormErrors(form);

    const full_name = String(fullNameInput?.value || "").trim();
    const phone = String(phoneInput?.value || "").trim();
    const nic = normalizeNic(nicInput?.value || "");
    const address = String(addressInput?.value || "").trim();

    if (nicInput) nicInput.value = nic;

    let hasError = false;
    if (!full_name || full_name.length > 150) {
      setFieldError(fullNameInput, "Full name is required (maximum 150 characters).");
      hasError = true;
    }
    if (!phone || phone.length > 20) {
      setFieldError(phoneInput, "Phone number is required (maximum 20 characters).");
      hasError = true;
    }
    if (!nic || nic.length > 20 || !isValidSriLankanNic(nic)) {
      setFieldError(
        nicInput,
        "Enter a valid Sri Lankan NIC (9 digits + V/X or 12 digits)."
      );
      hasError = true;
    }
    if (!address) {
      setFieldError(addressInput, "Residential address is required.");
      hasError = true;
    }

    if (hasError) {
      showAlert(alertBox, "Please fix the highlighted fields before continuing.", "error");
      return;
    }

    submitting = true;
    setButtonLoading(submitBtn, true, "Saving...");

    try {
      const createdUser = await apiClient.post("/complete-profile", {
        full_name,
        phone,
        nic,
        address,
      });

      showToast("Profile completed successfully.", "success");
      const destination = resolvePostAuthUrl(createdUser.role, requestedNext);
      navigate(destination);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          const lowerMsg = err.message.toLowerCase();
          if (lowerMsg.includes("already exists")) {
            try {
              const existing = await fetchCurrentUserProfile({ redirectOn401: false });
              if (existing) {
                navigate(resolvePostAuthUrl(existing.role, requestedNext));
                return;
              }
            } catch (lookupErr) {
              if (lookupErr instanceof ApiError && lookupErr.status === 0) {
                showAlert(
                  alertBox,
                  "Your profile may already exist, but the backend service could not be reached to confirm it. Please try again when the server is available.",
                  "error"
                );
                return;
              }
              // Fall through to the original conflict message.
            }
          }
          if (lowerMsg.includes("nic")) {
            setFieldError(nicInput, err.message);
          }
          showAlert(alertBox, err.message, "error");
        } else if (err.status === 422 || err.status === 400) {
          applyApiValidationErrors(form, err, alertBox);
        } else if (err.status === 401) {
          navigate(loginUrl);
        } else if (err.status === 0) {
          showAlert(
            alertBox,
            "Cannot connect to the backend server. Please make sure the FastAPI service is running and try again.",
            "error"
          );
        } else if (err.status >= 500) {
          showAlert(
            alertBox,
            "The profile service is temporarily unavailable. Please try again shortly.",
            "error"
          );
        } else {
          showAlert(alertBox, err.message || "Could not complete your profile.", "error");
        }
      } else {
        showAlert(alertBox, "Could not complete your profile. Please try again.", "error");
      }
    } finally {
      submitting = false;
      setButtonLoading(submitBtn, false);
    }
  });

  await verifyNeedsOnboarding();
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initCompleteProfilePage();
}

/**
 * Public Citizen Sign Up Controller
 * - Self-signup is for public_user only (no role selector, no profile fields here)
 * - If Supabase returns an active session, checks /users/me and routes to complete-profile.html
 * - If email confirmation is required (no session returned), shows a clear check-your-email state
 */
import {
  signUpWithEmail,
  getSession,
  getAuthErrorMessage,
} from "../core/supabaseClient.js";
import { ApiError } from "../core/apiClient.js";
import {
  fetchCurrentUserProfile,
  getRequestedReturnPath,
  buildAuthRedirectUrl,
  resolvePostAuthUrl,
} from "../core/authGuard.js";
import {
  renderNavbar,
  renderFooter,
  renderStateBox,
  createIcon,
  showAlert,
  clearAlert,
  setFieldError,
  clearFormErrors,
  setButtonLoading,
} from "../core/ui.js";

const MIN_PASSWORD_LENGTH = 8;

function wirePasswordToggle(toggleBtn, inputEl) {
  if (!toggleBtn || !inputEl) return;

  const updateIcon = (visible) => {
    toggleBtn.textContent = "";
    toggleBtn.appendChild(createIcon(visible ? "eye-off" : "eye", "btn-icon"));
    toggleBtn.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    toggleBtn.setAttribute("aria-pressed", String(visible));
  };

  updateIcon(false);
  toggleBtn.addEventListener("click", () => {
    const nextVisible = inputEl.type === "password";
    inputEl.type = nextVisible ? "text" : "password";
    updateIcon(nextVisible);
    inputEl.focus();
  });
}

export async function initSignupPage({
  navigate = (url) => {
    window.location.href = url;
  },
} = {}) {
  renderNavbar(null, { layout: "top" });
  renderFooter();

  const form = document.getElementById("signup-form");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const toggleBtn = document.getElementById("toggle-password-btn");
  const submitBtn = document.getElementById("signup-submit-btn");
  const alertBox = document.getElementById("signup-alert");
  const confirmContainer = document.getElementById("signup-confirmation-state");
  const loginLink = document.getElementById("login-link");

  const requestedNext = getRequestedReturnPath();
  const loginUrl = buildAuthRedirectUrl("login.html", requestedNext);
  if (loginLink) {
    loginLink.href = loginUrl;
  }

  wirePasswordToggle(toggleBtn, passwordInput);

  emailInput?.addEventListener("input", () => {
    setFieldError(emailInput, "");
    clearAlert(alertBox);
  });
  passwordInput?.addEventListener("input", () => {
    setFieldError(passwordInput, "");
    clearAlert(alertBox);
  });

  // Redirect already-authenticated visitors to profile completion or role home
  try {
    const existingSession = await getSession();
    if (existingSession?.access_token) {
      const user = await fetchCurrentUserProfile({ redirectOn401: false });
      if (!user) {
        navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext));
        return;
      }
      navigate(resolvePostAuthUrl(user.role, requestedNext));
      return;
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      showAlert(alertBox, err.message, "error");
    } else if (err instanceof ApiError && err.status === 0) {
      showAlert(alertBox, err.message, "error");
    } else if (err instanceof ApiError && err.status >= 500) {
      showAlert(
        alertBox,
        "Account verification is temporarily unavailable. Please try again shortly.",
        "error"
      );
    } else if (!(err instanceof ApiError && err.status === 401)) {
      showAlert(alertBox, getAuthErrorMessage(err), "error");
    }
  }

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAlert(alertBox);
    clearFormErrors(form);

    const email = String(emailInput?.value || "").trim();
    const password = String(passwordInput?.value || "");

    let hasError = false;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(emailInput, "Enter a valid email address.");
      hasError = true;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldError(
        passwordInput,
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
      );
      hasError = true;
    }

    if (hasError) {
      showAlert(alertBox, "Please fix the highlighted fields before continuing.", "error");
      return;
    }

    setButtonLoading(submitBtn, true, "Creating account...");

    try {
      const data = await signUpWithEmail(email, password);
      const hasActiveSession = Boolean(data?.session?.access_token);

      if (!hasActiveSession) {
        // Email confirmation is enabled: do NOT call /complete-profile until signed in
        form.classList.add("hidden");
        confirmContainer?.classList.remove("hidden");
        renderStateBox(confirmContainer, {
          state: "success",
          title: "Check your email to confirm your account",
          message:
            "We sent a confirmation link to your email address. After confirming your email, sign in to complete your profile.",
          actionLabel: "Go to sign in",
          actionHref: loginUrl,
        });
        return;
      }

      // Immediate active session -> check /users/me and proceed to profile completion
      const existingProfile = await fetchCurrentUserProfile({ redirectOn401: false });
      if (!existingProfile) {
        navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext));
        return;
      }
      navigate(resolvePostAuthUrl(existingProfile.role, requestedNext));
    } catch (err) {
      if (err instanceof ApiError) {
        const message = err.status >= 500
          ? "Account verification is temporarily unavailable. Please try again shortly."
          : err.message || "Unable to verify account status.";
        showAlert(alertBox, message, "error");
      } else {
        const message = getAuthErrorMessage(err);
        if (message.toLowerCase().includes("already exists")) {
          setFieldError(emailInput, message);
        }
        showAlert(alertBox, message, "error");
      }
    } finally {
      setButtonLoading(submitBtn, false);
    }
  });
  if (submitBtn) submitBtn.disabled = false;
}

if (typeof window !== "undefined" && !window.__MOTER_LEDGER_TEST__) {
  initSignupPage();
}

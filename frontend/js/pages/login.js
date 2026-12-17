/**
 * Sign In Page Controller
 * Authenticates via Supabase Auth, verifies role/profile through FastAPI GET /users/me,
 * routes 404 -> complete-profile.html, and preserves validated same-origin ?next= paths.
 */
import {
  signInWithEmail,
  getSession,
  signOut,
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
  createIcon,
  showAlert,
  clearAlert,
  setFieldError,
  clearFormErrors,
  setButtonLoading,
} from "../core/ui.js";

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

export async function initLoginPage({
  navigate = (url) => {
    window.location.href = url;
  },
} = {}) {
  renderNavbar(null, { layout: "top" });
  renderFooter();

  const form = document.getElementById("login-form");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const toggleBtn = document.getElementById("toggle-password-btn");
  const submitBtn = document.getElementById("login-submit-btn");
  const alertBox = document.getElementById("login-alert");
  const signOutBtn = document.getElementById("login-signout-btn");
  const signupLink = document.getElementById("signup-link");

  const requestedNext = getRequestedReturnPath();
  if (signupLink && requestedNext) {
    signupLink.href = buildAuthRedirectUrl("signup.html", requestedNext);
  }

  wirePasswordToggle(toggleBtn, passwordInput);

  let submitting = false;
  let navigatingAway = false;
  function offerSignOut() {
    signOutBtn?.classList.remove("hidden");
  }
  signOutBtn?.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await signOut().catch(() => {});
    signOutBtn.classList.add("hidden");
    signOutBtn.disabled = false;
    if (passwordInput) passwordInput.value = "";
    clearAlert(alertBox);
    if (submitBtn) submitBtn.disabled = false;
  });

  emailInput?.addEventListener("input", () => {
    setFieldError(emailInput, "");
    clearAlert(alertBox);
  });
  passwordInput?.addEventListener("input", () => {
    setFieldError(passwordInput, "");
    clearAlert(alertBox);
  });

  async function resolveAndRouteAuthenticatedUser() {
    const user = await fetchCurrentUserProfile({ redirectOn401: false });
    if (!user) {
      navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext));
      return "complete-profile";
    }
    if (user.is_active === false) {
      offerSignOut();
      showAlert(
        alertBox,
        "Your account is currently deactivated. Please contact DMT support.",
        "error"
      );
      return "forbidden";
    }
    const destination = resolvePostAuthUrl(user.role, requestedNext);
    navigate(destination);
    return destination;
  }

  // Attach exactly one submit handler even if the existing-session check fails.
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    clearAlert(alertBox);
    clearFormErrors(form);

    const email = String(emailInput?.value || "").trim();
    const password = String(passwordInput?.value || "");
    let hasError = false;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(emailInput, "Enter a valid email address.");
      hasError = true;
    }
    if (!password) {
      setFieldError(passwordInput, "Enter your password.");
      hasError = true;
    }
    if (hasError) {
      showAlert(alertBox, "Please correct the highlighted fields and try again.", "error");
      return;
    }

    submitting = true;
    setButtonLoading(submitBtn, true, "Signing in...");
    try {
      await signInWithEmail(email, password);
      await resolveAndRouteAuthenticatedUser();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          await signOut().catch(() => {});
          showAlert(alertBox, "Your authentication session could not be verified. Please sign in again.", "error");
        } else if (err.status === 403) {
          offerSignOut();
          showAlert(alertBox, err.message || "Your account or organization has been deactivated.", "error");
        } else if (err.status === 0 || err.status >= 500) {
          offerSignOut();
          showAlert(alertBox, err.status === 0 ? err.message : "Account verification is temporarily unavailable. Please try again shortly.", "error");
        } else {
          showAlert(alertBox, err.message || "Unable to verify your account.", "error");
        }
      } else {
        showAlert(alertBox, getAuthErrorMessage(err), "error");
      }
    } finally {
      submitting = false;
      setButtonLoading(submitBtn, false);
    }
  });

  // If already signed in, verify session against FastAPI /users/me.
  try {
    const existingSession = await getSession();
    if (existingSession?.access_token) {
      const routeResult = await resolveAndRouteAuthenticatedUser();
      navigatingAway = routeResult !== "forbidden";
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      offerSignOut();
      showAlert(
        alertBox,
        err.message || "Your account or organization is deactivated.",
        "error"
      );
    } else if (err instanceof ApiError && err.status === 401) {
      await signOut().catch(() => {});
    } else if (err instanceof ApiError && err.status === 0) {
      offerSignOut();
      showAlert(alertBox, err.message, "error");
    } else if (err instanceof ApiError && err.status >= 500) {
      offerSignOut();
      showAlert(
        alertBox,
        "Account verification is temporarily unavailable. Please try again shortly.",
        "error"
      );
    } else {
      showAlert(alertBox, getAuthErrorMessage(err), "error");
    }
  }

  if (submitBtn && !navigatingAway) submitBtn.disabled = false;
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initLoginPage();
}

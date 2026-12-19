/** Public citizen sign up. Self-signup is restricted to public_user accounts. */
import { signUpWithEmail, getSession, signOut, getAuthErrorMessage } from "../core/supabaseClient.js";
import { ApiError } from "../core/apiClient.js";
import {
  fetchCurrentUserProfile,
  getRequestedReturnPath,
  buildAuthRedirectUrl,
  resolvePostAuthUrl,
} from "../core/authGuard.js";
import {
  renderNavbar, renderFooter, renderStateBox, createIcon, showAlert, clearAlert,
  setFieldError, clearFormErrors, setButtonLoading,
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

export async function initSignupPage({ navigate = (url) => { window.location.href = url; } } = {}) {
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
  const signOutBtn = document.getElementById("signup-signout-btn");
  const requestedNext = getRequestedReturnPath();
  const loginUrl = buildAuthRedirectUrl("login.html", requestedNext);
  if (loginLink) loginLink.href = loginUrl;
  const pathname = window.location.pathname || "/";
  const pageDirectory = pathname.slice(0, pathname.lastIndexOf("/") + 1);
  const emailRedirectTo = new URL(`${pageDirectory}${loginUrl}`, window.location.origin).href;

  wirePasswordToggle(toggleBtn, passwordInput);
  let submitting = false;
  let navigatingAway = false;
  let blockedBySession = false;
  let profileRetryOnly = false;
  let retryButton = null;

  emailInput?.addEventListener("input", () => { setFieldError(emailInput, ""); clearAlert(alertBox); });
  passwordInput?.addEventListener("input", () => { setFieldError(passwordInput, ""); clearAlert(alertBox); });

  function showDeactivated(message = "Your account or organization is deactivated. Please contact DMT support.") {
    blockedBySession = true;
    if (submitBtn) submitBtn.disabled = true;
    showAlert(alertBox, message, "error");
    signOutBtn?.classList.remove("hidden");
  }

  async function routeVerifiedProfile() {
    const profile = await fetchCurrentUserProfile({ redirectOn401: false });
    if (!profile) {
      navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext));
      return "routed";
    }
    if (profile.is_active === false) {
      showDeactivated();
      return "deactivated";
    }
    navigate(resolvePostAuthUrl(profile.role, requestedNext));
    return "routed";
  }

  signOutBtn?.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await signOut().catch(() => {});
    signOutBtn.classList.add("hidden");
    signOutBtn.disabled = false;
    blockedBySession = false;
    profileRetryOnly = false;
    retryButton?.classList.add("hidden");
    confirmContainer?.classList.add("hidden");
    form?.classList.remove("hidden");
    if (submitBtn) submitBtn.disabled = false;
    if (passwordInput) passwordInput.value = "";
    clearAlert(alertBox);
  });

  async function retryProfileVerification() {
    if (retryButton) retryButton.disabled = true;
    try {
      await routeVerifiedProfile();
      profileRetryOnly = false;
      confirmContainer?.classList.add("hidden");
      form?.classList.add("hidden");
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        profileRetryOnly = false;
        showDeactivated(err.message || "Your account or organization is deactivated. Please contact DMT support.");
        renderStateBox(confirmContainer, {
          state: "permission-denied", title: "Account or organization deactivated",
          message: err.message || "Your account or organization is deactivated. Please contact DMT support.",
        });
        confirmContainer?.classList.remove("hidden");
        form?.classList.add("hidden");
      } else if (err instanceof ApiError && err.status === 401) {
        renderStateBox(confirmContainer, {
          state: "expired-access", title: "Sign in again",
          message: "Your session expired. The account was created; sign in to continue.",
          actionLabel: "Go to sign in", actionHref: loginUrl,
        });
      } else {
        renderStateBox(confirmContainer, {
          state: "network-error", title: "Could not verify your account",
          message: err instanceof ApiError && err.status >= 500
            ? "Account verification is temporarily unavailable. Your account was created; try again shortly."
            : (err.message || "Your account was created, but its profile could not be verified yet."),
          actionLabel: "Try again", onAction: retryProfileVerification,
        });
        retryButton = confirmContainer?.querySelector("button") || null;
      }
    } finally {
      if (retryButton) retryButton.disabled = false;
    }
  }

  // Exactly one submit listener is installed before checking a stored session.
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting || blockedBySession || profileRetryOnly) return;
    clearAlert(alertBox);
    clearFormErrors(form);
    const email = String(emailInput?.value || "").trim();
    const password = String(passwordInput?.value || "");
    let hasError = false;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(emailInput, "Enter a valid email address."); hasError = true;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldError(passwordInput, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`); hasError = true;
    }
    if (hasError) {
      showAlert(alertBox, "Please fix the highlighted fields before continuing.", "error");
      return;
    }
    submitting = true;
    setButtonLoading(submitBtn, true, "Creating account...");
    try {
      const data = await signUpWithEmail(email, password, { emailRedirectTo });
      if (!data?.session?.access_token) {
        form?.classList.add("hidden");
        confirmContainer?.classList.remove("hidden");
        renderStateBox(confirmContainer, {
          state: "success", title: "Check your email to confirm your account",
          message: "We sent a confirmation link to your email address. After confirming your email, sign in to complete your profile.",
          actionLabel: "Go to sign in", actionHref: loginUrl,
        });
        return;
      }

      try {
        const profileResult = await routeVerifiedProfile();
        if (profileResult === "deactivated") form?.classList.add("hidden");
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          profileRetryOnly = true;
          form?.classList.add("hidden");
          confirmContainer?.classList.remove("hidden");
          renderStateBox(confirmContainer, {
            state: "permission-denied", title: "Account verification needs another check",
            message: "Your account was created, but profile verification was denied. Retry verification or sign out.",
            actionLabel: "Try again", onAction: retryProfileVerification,
          });
          retryButton = confirmContainer?.querySelector("button") || null;
          showDeactivated(err.message || "Your account or organization is deactivated. Please contact DMT support.");
          form?.classList.add("hidden");
        } else if (err instanceof ApiError && err.status === 401) {
          form?.classList.add("hidden");
          renderStateBox(confirmContainer, {
            state: "expired-access", title: "Sign in again",
            message: "Your account was created, but this session expired. Sign in to continue.",
            actionLabel: "Go to sign in", actionHref: loginUrl,
          });
          confirmContainer?.classList.remove("hidden");
        } else {
          profileRetryOnly = true;
          form?.classList.add("hidden");
          confirmContainer?.classList.remove("hidden");
          renderStateBox(confirmContainer, {
            state: "network-error", title: "Account created; verification pending",
            message: "Your account was created, but we could not verify its profile. Retry verification or sign out and sign in.",
            actionLabel: "Try again", onAction: retryProfileVerification,
          });
          signOutBtn?.classList.remove("hidden");
        }
      }
    } catch (err) {
      const message = err instanceof ApiError
        ? (err.status >= 500 ? "Account verification is temporarily unavailable. Please try again shortly." : err.message || "Unable to verify account status.")
        : getAuthErrorMessage(err);
      if (!(err instanceof ApiError) && message.toLowerCase().includes("already exists")) setFieldError(emailInput, message);
      showAlert(alertBox, message, "error");
    } finally {
      submitting = false;
      setButtonLoading(submitBtn, false);
      if (blockedBySession || profileRetryOnly || form?.classList.contains("hidden")) submitBtn.disabled = true;
    }
  });

  try {
    const existingSession = await getSession();
    if (existingSession?.access_token) {
      try {
        const routeResult = await routeVerifiedProfile();
        navigatingAway = routeResult !== "deactivated";
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // The API client cleared the session; fall through to the usable form.
        } else if (err instanceof ApiError && err.status === 403) {
          showDeactivated(err.message || "Your account or organization is deactivated. Please contact DMT support.");
        } else {
          showDeactivated("Account verification is temporarily unavailable. Sign out, then sign in again or reload this page to retry.");
        }
      }
    } else if (submitBtn) submitBtn.disabled = false;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      if (submitBtn) submitBtn.disabled = false;
    } else {
      showDeactivated(err instanceof ApiError ? err.message : getAuthErrorMessage(err));
    }
  }
  if (!blockedBySession && !navigatingAway && submitBtn && !form?.classList.contains("hidden")) submitBtn.disabled = false;
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) initSignupPage();

/**
 * Invite Activation / Set Password Controller
 * - Lets the Supabase JS SDK process the invite link session automatically (never parses/logs tokens)
 * - Calls updateUserPassword() via Supabase Auth, then checks GET /users/me
 * - Routes missing profiles (404) to complete-profile.html or completed profiles to role home
 */
import {
  getSession,
  signOut,
  updateUserPassword,
  onAuthStateChange,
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
  createBadge,
  createIcon,
  renderStateBox,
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

function updateStrengthIndicator(password, elements) {
  const { bars, label, reqLength, reqMix } = elements;
  const hasLen = password.length >= MIN_PASSWORD_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasMix = hasUpper && hasNumber;

  reqLength?.classList.toggle("is-met", hasLen);
  reqMix?.classList.toggle("is-met", hasMix);

  let score = 0;
  if (hasLen) score += 1;
  if (password.length >= 12) score += 1;
  if (hasMix) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  const classes = ["is-weak", "is-fair", "is-good", "is-strong"];
  const activeClass = score > 0 ? classes[Math.min(score, 4) - 1] : "";
  const labels = [
    "Password strength: enter a password",
    "Password strength: weak",
    "Password strength: fair",
    "Password strength: good",
    "Password strength: strong",
  ];

  bars.forEach((bar, index) => {
    if (!bar) return;
    bar.classList.remove("is-weak", "is-fair", "is-good", "is-strong");
    if (index < score && activeClass) {
      bar.classList.add(activeClass);
    }
  });

  if (label) {
    label.textContent = password ? labels[score] || labels[1] : labels[0];
  }
}

export async function initSetPasswordPage({
  navigate = (url) => {
    window.location.href = url;
  },
  sessionGraceMs = 400,
} = {}) {
  renderNavbar(null, { layout: "top" });
  renderFooter();

  const badgeMount = document.getElementById("invite-status-badge");
  const stateBox = document.getElementById("setpw-state-box");
  const alertBox = document.getElementById("setpw-alert");
  const form = document.getElementById("setpw-form");
  const newPasswordInput = document.getElementById("new-password");
  const confirmPasswordInput = document.getElementById("confirm-password");
  const toggleNewBtn = document.getElementById("toggle-new-password-btn");
  const toggleConfirmBtn = document.getElementById("toggle-confirm-password-btn");
  const submitBtn = document.getElementById("setpw-submit-btn");
  const retryBtn = document.getElementById("setpw-retry-btn");
  const signOutBtn = document.getElementById("setpw-signout-btn");

  const strengthElements = {
    bars: [
      document.getElementById("strength-bar-1"),
      document.getElementById("strength-bar-2"),
      document.getElementById("strength-bar-3"),
      document.getElementById("strength-bar-4"),
    ],
    label: document.getElementById("strength-label"),
    reqLength: document.getElementById("req-length"),
    reqMix: document.getElementById("req-mix"),
  };

  const requestedNext = getRequestedReturnPath();
  const loginUrl = buildAuthRedirectUrl("login.html", requestedNext);
  let submitting = false;
  let passwordUpdated = false;

  wirePasswordToggle(toggleNewBtn, newPasswordInput);
  wirePasswordToggle(toggleConfirmBtn, confirmPasswordInput);

  newPasswordInput?.addEventListener("input", () => {
    setFieldError(newPasswordInput, "");
    clearAlert(alertBox);
    updateStrengthIndicator(String(newPasswordInput.value || ""), strengthElements);
  });
  confirmPasswordInput?.addEventListener("input", () => {
    setFieldError(confirmPasswordInput, "");
    clearAlert(alertBox);
  });

  // Wait briefly for Supabase SDK to finish exchanging an invite session from the URL.
  // Keep the form hidden until this check completes so an early submit cannot send
  // password fields through the browser's default form navigation.
  let session;
  try {
    session = await getSession();
  } catch (err) {
    form?.classList.add("hidden");
    stateBox?.classList.remove("hidden");
    renderStateBox(stateBox, {
      state: "network-error",
      title: "Could not verify your invitation",
      message: getAuthErrorMessage(err),
      actionLabel: "Try again",
      onAction: () => window.location.reload(),
    });
    return;
  }
  if (!session && sessionGraceMs > 0) {
    session = await new Promise((resolve) => {
      let settled = false;
      const unsub = onAuthStateChange((_event, nextSession) => {
        if (!settled && nextSession?.access_token) {
          settled = true;
          unsub();
          resolve(nextSession);
        }
      });
      setTimeout(async () => {
        if (settled) return;
        settled = true;
        unsub();
        resolve(await getSession().catch(() => null));
      }, sessionGraceMs);
    });
  }

  function showExpiredInviteState() {
    form?.classList.add("hidden");
    if (badgeMount) {
      badgeMount.textContent = "";
      badgeMount.appendChild(createBadge("Invitation expired or missing", "warning", "clock"));
    }
    stateBox?.classList.remove("hidden");
    renderStateBox(stateBox, {
      state: "expired-access",
      title: "Invitation link invalid or expired",
      message:
        "We could not find an active invitation session. Invitation links expire or can only be used once. Ask your DMT administrator for a new invitation, or sign in if you already set your password.",
      actionLabel: "Go to sign in",
      actionHref: buildAuthRedirectUrl("login.html", requestedNext),
    });
  }

  if (!session?.access_token) {
    showExpiredInviteState();
    return;
  }

  if (badgeMount) {
    badgeMount.textContent = "";
    badgeMount.appendChild(createBadge("Invitation verified", "success", "check-circle"));
  }

  async function verifyUpdatedProfile() {
    try {
      const user = await fetchCurrentUserProfile({ redirectOn401: false });
      if (!user) {
        navigate(buildAuthRedirectUrl("complete-profile.html", requestedNext));
        return;
      }
      if (user.is_active === false) {
        form?.classList.add("hidden");
        stateBox?.classList.remove("hidden");
        renderStateBox(stateBox, {
          state: "permission-denied", title: "Account deactivated",
          message: "Your password was set, but your account or organization is deactivated. Please contact DMT support.",
        });
        retryBtn?.classList.add("hidden");
        signOutBtn?.classList.remove("hidden");
        return;
      }
      navigate(resolvePostAuthUrl(user.role, requestedNext));
    } catch (err) {
      form?.classList.add("hidden");
      stateBox?.classList.remove("hidden");
      if (err instanceof ApiError && err.status === 401) {
        renderStateBox(stateBox, {
          state: "expired-access", title: "Sign in to continue",
          message: "Your password may already have been set, but this session expired. Sign in to continue.",
          actionLabel: "Go to sign in", actionHref: loginUrl,
        });
        retryBtn?.classList.add("hidden");
      } else if (err instanceof ApiError && err.status === 403) {
        renderStateBox(stateBox, {
          state: "permission-denied", title: "Account deactivated",
          message: "Your password was set, but your account or organization is deactivated. Please contact DMT support.",
        });
        retryBtn?.classList.add("hidden");
        signOutBtn?.classList.remove("hidden");
      } else {
        renderStateBox(stateBox, {
          state: "network-error", title: "Password set; verification pending",
          message: "Your password was set successfully, but we could not verify your profile. Retry profile verification or sign in.",
        });
        retryBtn?.classList.remove("hidden");
        signOutBtn?.classList.remove("hidden");
      }
    }
  }

  retryBtn?.addEventListener("click", async () => {
    retryBtn.disabled = true;
    await verifyUpdatedProfile();
    retryBtn.disabled = false;
  });
  signOutBtn?.addEventListener("click", async () => {
    signOutBtn.disabled = true;
    await signOut().catch(() => {});
    navigate(loginUrl);
  });

  form?.classList.remove("hidden");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting || passwordUpdated || form.classList.contains("hidden")) return;
    clearAlert(alertBox);
    clearFormErrors(form);

    const newPassword = String(newPasswordInput?.value || "");
    const confirmPassword = String(confirmPasswordInput?.value || "");

    let hasError = false;
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setFieldError(
        newPasswordInput,
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
      );
      hasError = true;
    }
    if (!/[A-Z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setFieldError(newPasswordInput, "Include at least one uppercase letter and one number.");
      hasError = true;
    }
    if (!confirmPassword || confirmPassword !== newPassword) {
      setFieldError(confirmPasswordInput, "Passwords do not match.");
      hasError = true;
    }

    if (hasError) {
      showAlert(alertBox, "Please check the password requirements and try again.", "error");
      return;
    }

    submitting = true;
    setButtonLoading(submitBtn, true, "Activating...");

    try {
      await updateUserPassword(newPassword);
      passwordUpdated = true;
      await verifyUpdatedProfile();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          form?.classList.add("hidden");
          stateBox?.classList.remove("hidden");
          renderStateBox(stateBox, {
            state: "expired-access", title: "Sign in to continue",
            message: passwordUpdated
              ? "Your password may already have been set, but this session expired. Sign in to continue."
              : "Your invitation session expired. Request a new invitation or sign in if you already set your password.",
            actionLabel: "Go to sign in", actionHref: loginUrl,
          });
        } else {
          showAlert(alertBox, err.message || "Unable to verify account.", "error");
        }
      } else {
        const msg = getAuthErrorMessage(err);
        if (msg.toLowerCase().includes("session") || msg.toLowerCase().includes("expired")) {
          showExpiredInviteState();
        } else {
          showAlert(alertBox, msg, "error");
        }
      }
    } finally {
      submitting = false;
      setButtonLoading(submitBtn, false);
      if (passwordUpdated) submitBtn.disabled = true;
    }
  });
  if (submitBtn) submitBtn.disabled = false;
}

if (typeof window !== "undefined" && !window.__MOTOR_LEDGER_TEST__) {
  initSetPasswordPage();
}

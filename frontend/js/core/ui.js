/**
 * Shared UI Helpers (XSS-Safe)
 * Renders the Figma-aligned navigation bar (Left Sidebar on desktop for
 * authenticated portals; Top Horizontal Bar for public/auth & mobile views),
 * toast banners, inline alerts, and safe DOM elements.
 */
import { signOut } from "./supabaseClient.js";
import { getHomeUrlForRole } from "./authGuard.js";
import { formatRole } from "./formatters.js";

const PORTAL_SUBTITLES = {
  public_user: "Citizen Portal",
  vehicle_owner: "Owner Portal",
  police_officer: "Police Portal",
  insurance_provider: "Insurance Portal",
  service_provider: "Service Portal",
  inspection_provider: "Inspection Portal",
  dmt_admin: "DMT Portal",
};

/**
 * Safely creates a DOM element with class name and textContent (prevents XSS).
 */
export function createEl(tag, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== "" && text !== null && text !== undefined) {
    el.textContent = String(text);
  }
  return el;
}

/**
 * Creates a styled status pill badge safely.
 */
export function createBadge(text, variant = "neutral") {
  return createEl("span", `badge badge-${variant}`, text);
}

/**
 * Returns the exact navigation links for a given user role.
 */
function getNavLinksForUser(user) {
  if (!user) {
    return [
      { label: "Public Search", href: "index.html" },
      { label: "Sign In", href: "login.html" },
      { label: "Sign Up", href: "signup.html" },
    ];
  }

  switch (user.role) {
    case "public_user":
      return [
        { label: "Public Search", href: "index.html" },
        { label: "My Requests", href: "my-requests.html" },
        { label: "Profile", href: "profile.html" },
      ];
    case "vehicle_owner":
      return [
        { label: "Owner Dashboard", href: "owner-dashboard.html" },
        { label: "Public Search", href: "index.html" },
        { label: "My Requests", href: "my-requests.html" },
        { label: "Profile", href: "profile.html" },
      ];
    case "dmt_admin":
      return [
        { label: "DMT Portal", href: "dmt-dashboard.html" },
        { label: "Public Search", href: "index.html" },
        { label: "Profile", href: "profile.html" },
      ];
    default:
      // Institutional roles: police, insurance, service, inspection
      return [
        { label: "Dashboard", href: getHomeUrlForRole(user.role) },
        { label: "Public Search", href: "index.html" },
        { label: "Profile", href: "profile.html" },
      ];
  }
}

/**
 * Dynamically builds and mounts the navigation inside #navbar-root.
 * Uses the Figma Left Sidebar layout on desktop for authenticated portals,
 * or Top Horizontal Bar when `user` is null or `options.layout === "top"`.
 *
 * @param {object|null} user Verified UserResponse object or null
 * @param {{ layout?: "auto" | "top" }} options Optional layout override
 */
export function renderNavbar(user = null, options = {}) {
  const mount = document.getElementById("navbar-root");
  if (!mount) return;

  const useSidebar = Boolean(user) && options.layout !== "top";
  document.body.classList.toggle("has-sidebar", useSidebar);

  mount.textContent = "";

  const nav = createEl("nav", "navbar");
  const inner = createEl("div", "navbar-inner");

  // Brand logo & portal subtitle
  const brand = createEl("a", "navbar-brand");
  brand.href = user ? getHomeUrlForRole(user.role) : "index.html";
  const brandTitle = createEl("span");
  brandTitle.textContent = "Moter-Ledger";
  const subtitleText = user
    ? PORTAL_SUBTITLES[user.role] || "Sri Lanka Vehicle Registry"
    : "Sri Lanka Vehicle Registry";
  const brandSub = createEl("span", "navbar-brand-sub", subtitleText);
  brandTitle.appendChild(brandSub);
  brand.appendChild(brandTitle);
  inner.appendChild(brand);

  // Navigation links container
  const linksWrap = createEl("div", "navbar-links");
  const currentFile = window.location.pathname.split("/").pop() || "index.html";

  for (const item of getNavLinksForUser(user)) {
    const a = createEl("a", "nav-link", item.label);
    a.href = item.href;
    if (currentFile === item.href) {
      a.classList.add("active");
    }
    linksWrap.appendChild(a);
  }

  // Logged-in user info badge and Sign Out button
  if (user) {
    const userBox = createEl("div", "navbar-user");
    const userMeta = createEl("div", "navbar-user-meta");
    const userName = createEl(
      "span",
      "navbar-user-name",
      user.full_name || user.email || "User"
    );
    const roleBadge = createBadge(formatRole(user.role), "info");
    userMeta.append(userName, roleBadge);

    const signOutBtn = createEl("button", "btn btn-sm btn-outline-light", "Sign Out");
    signOutBtn.type = "button";
    signOutBtn.addEventListener("click", async () => {
      signOutBtn.disabled = true;
      await signOut().catch(() => {});
      window.location.href = "login.html";
    });

    userBox.append(userMeta, signOutBtn);
    linksWrap.appendChild(userBox);
  }

  inner.appendChild(linksWrap);
  nav.appendChild(inner);
  mount.appendChild(nav);
}

/**
 * Displays a temporary toast notification in the bottom-right corner.
 */
export function showToast(message, type = "info") {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = createEl("div", "toast-container");
    container.id = "toast-container";
    document.body.appendChild(container);
  }

  const toast = createEl("div", `toast toast-${type}`, message);
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 4000);
}

/**
 * Displays an inline alert message inside a form banner element.
 */
export function showAlert(containerEl, message, type = "error") {
  if (!containerEl) return;
  containerEl.className = `alert alert-${type}`;
  containerEl.textContent = message;
  containerEl.classList.remove("hidden");
}

/**
 * Hides and clears an inline alert banner element.
 */
export function clearAlert(containerEl) {
  if (!containerEl) return;
  containerEl.textContent = "";
  containerEl.classList.add("hidden");
}

/**
 * Toggles a submit button's disabled state and label while an API call is in flight.
 */
export function setButtonLoading(buttonEl, isLoading, loadingText = "Saving...") {
  if (!buttonEl) return;
  if (isLoading) {
    buttonEl.dataset.originalText = buttonEl.textContent;
    buttonEl.textContent = loadingText;
    buttonEl.disabled = true;
  } else {
    buttonEl.textContent = buttonEl.dataset.originalText || "Submit";
    buttonEl.disabled = false;
  }
}
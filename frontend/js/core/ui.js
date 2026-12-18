/**
 * Shared UI Helpers (XSS-Safe, Accessible, Design-System Aligned)
 * - Uses document.createElement / createElementNS / textContent exclusively (zero innerHTML)
 * - Pairs semantic status colors with inline SVG icons and explicit text
 * - Supports keyboard navigation, focus management, 44px touch targets, and mobile layouts
 */
import { signOut } from "./supabaseClient.js";
import { getHomeUrlForRole } from "./authGuard.js";
import { formatRole, getBadgeMeta } from "./formatters.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const PORTAL_SUBTITLES = Object.freeze({
  public_user: "Citizen Portal",
  vehicle_owner: "Owner Portal",
  police_officer: "Police Portal",
  insurance_provider: "Insurance Portal",
  service_provider: "Service Portal",
  inspection_provider: "Inspection Portal",
  dmt_admin: "DMT Portal",
});

const ICON_PATHS = Object.freeze({
  "check-circle": [
    "M22 11.08V12a10 10 0 1 1-5.93-9.14",
    "M22 4 12 14.01l-3-3",
  ],
  "alert-triangle": [
    "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  "x-circle": [
    "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Z",
    "m15 9-6 6",
    "m9 9 6 6",
  ],
  info: [
    "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Z",
    "M12 16v-4",
    "M12 8h.01",
  ],
  clock: [
    "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Z",
    "M12 6v6l4 2",
  ],
  lock: [
    "M7 11V7a5 5 0 0 1 10 0v4",
    "M5 11h14v10H5z",
  ],
  search: [
    "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z",
    "m21 21-4.35-4.35",
  ],
  "wifi-off": [
    "M2 2 22 22",
    "M8.5 16.5a5 5 0 0 1 7 0",
    "M5 12.55a10.94 10.94 0 0 1 5.17-2.39",
    "M10.71 5.05A16 16 0 0 1 22.58 9",
    "M1.42 9a15.91 15.91 0 0 1 4.7-2.88",
    "M12 20h.01",
  ],
  menu: [
    "M3 6h18",
    "M3 12h18",
    "M3 18h18",
  ],
  close: [
    "M18 6 6 18",
    "M6 6l12 12",
  ],
  "chevron-right": ["m9 18 6-6-6-6"],
  phone: [
    "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.84.58 2.8.7a2 2 0 0 1 1.73 2.03Z",
  ],
  mail: [
    "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
    "m22 6-10 7L2 6",
  ],
  "map-pin": [
    "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z",
    "M12 10h.01",
  ],
  eye: [
    "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z",
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  ],
  "eye-off": [
    "M17.94 17.94A10.07 10.07 0 0 1 12 19c-6.4 0-10-7-10-7a18.45 18.45 0 0 1 5.06-5.94",
    "M9.9 5.24A9.12 9.12 0 0 1 12 5c6.4 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19",
    "M14.12 14.12a3 3 0 1 1-4.24-4.24",
    "m1 1 22 22",
  ],
  shield: [
    "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z",
    "m9 12 2 2 4-4",
  ],
});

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
 * Safely creates an inline decorative SVG icon using DOM APIs (never innerHTML).
 */
export function createIcon(name, className = "icon") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", className);

  const paths = ICON_PATHS[name] || ICON_PATHS.info;
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

function defaultIconForVariant(variant) {
  switch (variant) {
    case "success":
      return "check-circle";
    case "warning":
      return "alert-triangle";
    case "danger":
    case "error":
      return "x-circle";
    default:
      return "info";
  }
}

/**
 * Creates a styled status pill badge pairing semantic color, icon, and explicit text.
 */
export function createBadge(text, variant = "neutral", iconName = null) {
  const badge = createEl("span", `badge badge-${variant}`);
  const icon = createIcon(iconName || defaultIconForVariant(variant), "badge-icon");
  const label = createEl("span", "", text);
  badge.append(icon, label);
  return badge;
}

/**
 * Creates a status badge directly from a backend status enum or boolean.
 */
export function createStatusBadge(status, customLabel = null) {
  const meta = getBadgeMeta(status, customLabel);
  return createBadge(meta.label, meta.variant, meta.icon);
}

/**
 * Creates an accessible button with 44px minimum touch target height.
 */
export function createButton({
  label,
  variant = "primary",
  size = "md",
  icon = null,
  type = "button",
  disabled = false,
  onClick = null,
  ariaLabel = null,
  className = "",
} = {}) {
  const sizeClass = size === "sm" ? " btn-sm" : "";
  const extraClass = className ? ` ${className}` : "";
  const btn = createEl("button", `btn btn-${variant}${sizeClass}${extraClass}`);
  btn.type = type;
  btn.disabled = Boolean(disabled);
  if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
  if (icon) btn.appendChild(createIcon(icon, "btn-icon"));
  if (label !== undefined && label !== null && label !== "") {
    btn.appendChild(createEl("span", "", label));
  }
  if (typeof onClick === "function") {
    btn.addEventListener("click", onClick);
  }
  return btn;
}

/**
 * Returns the exact navigation links for a given user role.
 */
export function getNavLinksForUser(user) {
  if (!user) {
    return [
      { label: "Public search", href: "index.html" },
      { label: "About", href: "about.html" },
      { label: "Contact", href: "contact.html" },
      { label: "Sign in", href: "login.html" },
      { label: "Sign up", href: "signup.html" },
    ];
  }

  switch (user.role) {
    case "public_user":
      return [
        { label: "Search vehicles", href: "search.html" },
        { label: "My requests", href: "my-requests.html" },
        { label: "Profile", href: "profile.html" },
      ];
    case "vehicle_owner":
      return [
        { label: "Owner dashboard", href: "owner-dashboard.html" },
        { label: "Search vehicles", href: "search.html" },
        { label: "My requests", href: "my-requests.html" },
        { label: "Profile", href: "profile.html" },
      ];
    case "dmt_admin":
      return [
        { label: "DMT portal", href: "dmt-dashboard.html" },
        { label: "Search vehicles", href: "search.html" },
        { label: "Profile", href: "profile.html" },
      ];
    default:
      return [
        { label: "Dashboard", href: getHomeUrlForRole(user.role) },
        { label: "Search vehicles", href: "search.html" },
        { label: "Profile", href: "profile.html" },
      ];
  }
}

function ensureSkipLink() {
  if (document.querySelector(".skip-link")) return;
  const mainTarget =
    document.getElementById("main-content") || document.querySelector("main");
  if (!mainTarget) return;
  if (!mainTarget.id) mainTarget.id = "main-content";

  const skip = createEl("a", "skip-link", "Skip to main content");
  skip.href = `#${mainTarget.id}`;
  document.body.prepend(skip);
}

/**
 * Dynamically builds and mounts the accessible navigation shell inside #navbar-root.
 * Supports desktop sidebar for authenticated portals, top bar for public/auth pages,
 * and a keyboard-accessible collapsible menu drawer on mobile viewports (<= 900px).
 */
export function renderNavbar(user = null, options = {}) {
  const mount = document.getElementById("navbar-root");
  if (!mount) return;

  ensureSkipLink();

  const useSidebar = Boolean(user) && options.layout !== "top";
  document.body.classList.toggle("has-sidebar", useSidebar);

  mount.textContent = "";

  const nav = createEl("nav", "navbar");
  nav.setAttribute("aria-label", "Primary navigation");
  const inner = createEl("div", "navbar-inner");

  const headerRow = createEl("div", "navbar-header-row");

  // Brand mark, wordmark, and portal subtitle
  const brand = createEl("a", "navbar-brand");
  brand.href = user ? getHomeUrlForRole(user.role) : "index.html";
  brand.setAttribute("aria-label", "Motor-Ledger");
  const brandMark = createEl("span", "navbar-brand-mark");
  brandMark.appendChild(createIcon("shield", "navbar-brand-icon"));
  const brandTitle = createEl("span", "navbar-brand-title");
  const wordmark = createEl("span", "navbar-brand-wordmark");
  wordmark.append(
    createEl("span", "navbar-brand-main", "Motor"),
    createEl("span", "navbar-brand-accent", "-Ledger")
  );
  const subtitleText = user
    ? PORTAL_SUBTITLES[user.role] || "Sri Lanka vehicle registry"
    : "Sri Lanka vehicle registry";
  const brandSub = createEl("span", "navbar-brand-sub", subtitleText);
  brandTitle.append(wordmark, brandSub);
  brand.append(brandMark, brandTitle);

  const linksId = "primary-nav-links";
  const toggleBtn = createEl("button", "navbar-toggle");
  toggleBtn.type = "button";
  toggleBtn.setAttribute("aria-expanded", "false");
  toggleBtn.setAttribute("aria-controls", linksId);
  toggleBtn.setAttribute("aria-label", "Toggle navigation menu");
  toggleBtn.append(createIcon("menu", "navbar-toggle-icon"));

  headerRow.append(brand, toggleBtn);
  inner.appendChild(headerRow);

  // Navigation links container
  const linksWrap = createEl("div", "navbar-links");
  linksWrap.id = linksId;
  const currentFile =
    (window.location?.pathname || "").split("/").pop() || "index.html";

  for (const item of getNavLinksForUser(user)) {
    const a = createEl("a", "nav-link", item.label);
    a.href = item.href;
    if (currentFile === item.href) {
      a.classList.add("active");
      a.setAttribute("aria-current", "page");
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
    const roleBadge = createBadge(formatRole(user.role), "info", "info");
    userMeta.append(userName, roleBadge);

    const signOutBtn = createButton({
      label: "Sign out",
      variant: "outline-light",
      size: "sm",
      onClick: async () => {
        signOutBtn.disabled = true;
        await signOut().catch(() => {});
        window.location.href = "login.html";
      },
    });

    userBox.append(userMeta, signOutBtn);
    linksWrap.appendChild(userBox);
  }

  toggleBtn.addEventListener("click", () => {
    const expanded = toggleBtn.getAttribute("aria-expanded") === "true";
    const nextState = !expanded;
    toggleBtn.setAttribute("aria-expanded", String(nextState));
    linksWrap.classList.toggle("is-open", nextState);
  });

  nav.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && linksWrap.classList.contains("is-open")) {
      linksWrap.classList.remove("is-open");
      toggleBtn.setAttribute("aria-expanded", "false");
      toggleBtn.focus();
    }
  });

  inner.appendChild(linksWrap);
  nav.appendChild(inner);
  mount.appendChild(nav);
}

/**
 * Renders the shared Motor-Ledger footer into #footer-root (or returns the footer element).
 */
export function renderFooter(userOrTarget = null, targetEl = null) {
  const isTarget = Boolean(userOrTarget && typeof userOrTarget.appendChild === "function");
  const user = isTarget ? null : userOrTarget;
  const explicitTarget = isTarget ? userOrTarget : targetEl;
  const mount = explicitTarget || document.getElementById("footer-root");
  const footer = createEl("footer", "site-footer");
  footer.setAttribute("aria-label", "Site footer");
  const inner = createEl("div", "site-footer-inner");

  const main = createEl("div", "site-footer-main");
  const brand = createEl("section", "site-footer-brand");
  brand.setAttribute("aria-labelledby", "site-footer-brand-title");
  const brandLine = createEl("div", "site-footer-brand-line");
  const mark = createEl("span", "site-footer-mark");
  mark.appendChild(createIcon("shield", "site-footer-brand-icon"));
  const brandName = createEl("h2", "site-footer-brand-name", "Motor-Ledger");
  brandName.id = "site-footer-brand-title";
  brandLine.append(mark, brandName);
  brand.appendChild(brandLine);
  brand.appendChild(createEl("p", "site-footer-description", "Digital vehicle identity and consent-based history."));

  const explore = createEl("section", "site-footer-explore");
  explore.setAttribute("aria-labelledby", "site-footer-explore-title");
  const exploreTitle = createEl("h2", "site-footer-heading", "Explore");
  exploreTitle.id = "site-footer-explore-title";
  const exploreNav = createEl("nav", "site-footer-nav");
  exploreNav.setAttribute("aria-label", "Footer");
  const exploreList = createEl("ul", "site-footer-link-list");
  const footerLinks = user
    ? [
        ["Search vehicles", "search.html"],
        ...(user.role === "public_user" || user.role === "vehicle_owner" ? [["My requests", "my-requests.html"]] : []),
        ["Profile", "profile.html"],
        ["About", "about.html"],
        ["Contact", "contact.html"],
      ]
    : [
        ["Search a vehicle", "index.html"],
        ["About", "about.html"],
        ["Contact", "contact.html"],
        ["Sign in", "login.html"],
        ["Create an account", "signup.html"],
      ];
  for (const [label, href] of footerLinks) {
    const item = createEl("li");
    const link = createEl("a", "site-footer-link", label);
    link.href = href;
    link.appendChild(createIcon("chevron-right", "site-footer-link-icon"));
    item.appendChild(link);
    exploreList.appendChild(item);
  }
  exploreNav.appendChild(exploreList);
  explore.append(exploreTitle, exploreNav);

  const trust = createEl("section", "site-footer-trust");
  trust.setAttribute("aria-labelledby", "site-footer-trust-title");
  const trustTitle = createEl("h2", "site-footer-heading", "Built on trust");
  trustTitle.id = "site-footer-trust-title";
  const trustList = createEl("ul", "site-footer-trust-list");
  for (const [iconName, heading, description] of [
    ["shield", "Consent-based access", "Owners approve every history request."],
    ["lock", "Privacy by design", "Public search shows summary details only."],
    ["check-circle", "Role accountability", "Verified providers maintain their own records."],
  ]) {
    const item = createEl("li", "site-footer-trust-item");
    const icon = createEl("span", "site-footer-trust-icon");
    icon.appendChild(createIcon(iconName, "site-footer-principle-icon"));
    const copy = createEl("span", "site-footer-trust-copy");
    copy.append(createEl("strong", "site-footer-trust-label", heading));
    copy.appendChild(createEl("span", "site-footer-trust-description", description));
    item.append(icon, copy);
    trustList.appendChild(item);
  }
  trust.append(trustTitle, trustList);

  main.append(brand, explore, trust);

  const bottom = createEl("div", "site-footer-bottom");
  const copyright = createEl("p", "site-footer-copyright", `© ${new Date().getFullYear()} Motor-Ledger.`);
  const tagline = createEl("p", "site-footer-tagline", "Consent-based vehicle history.");
  bottom.append(copyright, tagline);

  inner.append(main, bottom);
  footer.appendChild(inner);

  if (mount) {
    mount.textContent = "";
    mount.appendChild(footer);
  }
  return footer;
}

/**
 * Renders a standardized page heading with optional breadcrumbs and action buttons.
 */
export function renderPageHeader(
  container,
  { title, subtitle = "", breadcrumbs = [], actions = [] } = {}
) {
  if (!container) return null;
  container.textContent = "";

  const wrapper = createEl("header", "page-header");
  const titleCol = createEl("div", "page-header-main");

  if (Array.isArray(breadcrumbs) && breadcrumbs.length > 0) {
    const bcNav = createEl("nav", "breadcrumbs");
    bcNav.setAttribute("aria-label", "Breadcrumb");
    const list = createEl("ol", "breadcrumbs-list");

    breadcrumbs.forEach((crumb, idx) => {
      const li = createEl("li", "breadcrumbs-item");
      const isLast = idx === breadcrumbs.length - 1;
      if (!isLast && crumb.href) {
        const link = createEl("a", "breadcrumbs-link", crumb.label);
        link.href = crumb.href;
        li.appendChild(link);
      } else {
        const span = createEl("span", "breadcrumbs-current", crumb.label);
        if (isLast) span.setAttribute("aria-current", "page");
        li.appendChild(span);
      }
      if (!isLast) {
        li.appendChild(createIcon("chevron-right", "breadcrumbs-sep"));
      }
      list.appendChild(li);
    });
    bcNav.appendChild(list);
    titleCol.appendChild(bcNav);
  }

  titleCol.appendChild(createEl("h1", "page-title", title || ""));
  if (subtitle) {
    titleCol.appendChild(createEl("p", "page-subtitle", subtitle));
  }

  wrapper.appendChild(titleCol);

  if (Array.isArray(actions) && actions.length > 0) {
    const actionsEl = createEl("div", "page-header-actions flex-gap");
    for (const action of actions) {
      if (action instanceof Node) {
        actionsEl.appendChild(action);
      } else if (action && typeof action === "object") {
        actionsEl.appendChild(createButton(action));
      }
    }
    wrapper.appendChild(actionsEl);
  }

  container.appendChild(wrapper);
  return wrapper;
}

/**
 * Creates a semantic form field group with label, control, hint, and error container.
 */
export function createFormField({
  id,
  name,
  label,
  type = "text",
  value = "",
  placeholder = "",
  required = false,
  hint = "",
  error = "",
  options = [],
  emptyOptionLabel = "Select an option...",
  disabled = false,
  readOnly = false,
  autocomplete = "",
  min,
  max,
  step,
  rows = 3,
} = {}) {
  const fieldId = id || `field-${name || Math.random().toString(36).slice(2, 8)}`;
  const group = createEl("div", "form-group");
  group.dataset.fieldGroup = name || fieldId;

  const labelEl = createEl("label", "form-label", label || name || "");
  labelEl.htmlFor = fieldId;
  if (required) {
    labelEl.appendChild(createEl("span", "form-required", " *"));
  }
  group.appendChild(labelEl);

  let control;
  if (type === "select") {
    control = createEl("select", "form-select");
    if (emptyOptionLabel !== null) {
      const emptyOpt = createEl("option", "", emptyOptionLabel);
      emptyOpt.value = "";
      control.appendChild(emptyOpt);
    }
    for (const opt of options) {
      const optionEl = createEl("option", "", opt.label ?? opt.value);
      optionEl.value = opt.value ?? "";
      if (String(value ?? "") === String(optionEl.value)) {
        optionEl.selected = true;
      }
      control.appendChild(optionEl);
    }
  } else if (type === "textarea") {
    control = createEl("textarea", "form-control");
    control.rows = rows;
    control.value = value ?? "";
  } else {
    control = createEl("input", "form-control");
    control.type = type;
    control.value = value ?? "";
    if (min !== undefined) control.min = String(min);
    if (max !== undefined) control.max = String(max);
    if (step !== undefined) control.step = String(step);
  }

  control.id = fieldId;
  if (name) control.name = name;
  if (placeholder && type !== "select") control.placeholder = placeholder;
  if (required) control.required = true;
  if (disabled) control.disabled = true;
  if (readOnly && "readOnly" in control) control.readOnly = true;
  if (autocomplete) control.setAttribute("autocomplete", autocomplete);

  const describedByIds = [];
  let hintEl = null;
  if (hint) {
    const hintId = `${fieldId}-hint`;
    hintEl = createEl("p", "form-hint", hint);
    hintEl.id = hintId;
    describedByIds.push(hintId);
  }

  const errorId = `${fieldId}-error`;
  const errorEl = createEl("p", "form-error hidden", "");
  errorEl.id = errorId;
  errorEl.setAttribute("aria-live", "polite");
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove("hidden");
    control.classList.add("is-invalid");
    control.setAttribute("aria-invalid", "true");
    describedByIds.push(errorId);
  }

  if (describedByIds.length > 0) {
    control.setAttribute("aria-describedby", describedByIds.join(" "));
  }

  group.appendChild(control);
  if (hintEl) group.appendChild(hintEl);
  group.appendChild(errorEl);

  return { group, control, errorEl, hintEl };
}

/**
 * Sets or clears an inline validation message for a specific form control.
 */
export function setFieldError(controlEl, message = "") {
  if (!controlEl) return;
  const group = controlEl.closest(".form-group");
  const errorEl = group ? group.querySelector(".form-error") : null;
  const cleanMsg = String(message || "").trim();

  if (cleanMsg) {
    controlEl.classList.add("is-invalid");
    controlEl.setAttribute("aria-invalid", "true");
    if (errorEl) {
      errorEl.textContent = cleanMsg;
      errorEl.classList.remove("hidden");
      const currentDesc = (controlEl.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter(Boolean);
      if (errorEl.id && !currentDesc.includes(errorEl.id)) {
        controlEl.setAttribute("aria-describedby", [...currentDesc, errorEl.id].join(" "));
      }
    }
  } else {
    controlEl.classList.remove("is-invalid");
    controlEl.removeAttribute("aria-invalid");
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.classList.add("hidden");
    }
  }
}

/**
 * Clears all inline field validation errors within a form.
 */
export function clearFormErrors(formEl) {
  if (!formEl) return;
  const controls = formEl.querySelectorAll(".is-invalid");
  for (const ctrl of controls) {
    setFieldError(ctrl, "");
  }
}

/**
 * Applies FastAPI ApiError validation messages to matching form inputs and optional alert banner.
 */
export function applyApiValidationErrors(formEl, apiError, alertEl = null) {
  clearFormErrors(formEl);
  if (!apiError) return;

  if (formEl && apiError.fieldErrors && typeof apiError.fieldErrors === "object") {
    let firstInvalid = null;
    for (const [field, msg] of Object.entries(apiError.fieldErrors)) {
      const target = formEl.querySelector(`[name="${CSS?.escape ? CSS.escape(field) : field}"]`);
      if (target) {
        setFieldError(target, msg);
        if (!firstInvalid) firstInvalid = target;
      }
    }
    if (firstInvalid && typeof firstInvalid.focus === "function") {
      firstInvalid.focus();
    }
  }

  if (alertEl) {
    showAlert(alertEl, apiError.message || "Please review the highlighted fields.", "error");
  }
}

const STATE_CONFIG = Object.freeze({
  loading: {
    variant: "info",
    icon: "clock",
    defaultTitle: "Loading",
    role: "status",
  },
  empty: {
    variant: "neutral",
    icon: "search",
    defaultTitle: "No records found",
    role: "status",
  },
  success: {
    variant: "success",
    icon: "check-circle",
    defaultTitle: "Completed",
    role: "status",
  },
  validation: {
    variant: "warning",
    icon: "alert-triangle",
    defaultTitle: "Check the form details",
    role: "alert",
  },
  "permission-denied": {
    variant: "danger",
    icon: "lock",
    defaultTitle: "Access restricted",
    role: "alert",
  },
  "not-found": {
    variant: "neutral",
    icon: "search",
    defaultTitle: "Not found",
    role: "status",
  },
  "expired-access": {
    variant: "warning",
    icon: "clock",
    defaultTitle: "Access window expired",
    role: "status",
  },
  "network-error": {
    variant: "danger",
    icon: "wifi-off",
    defaultTitle: "Connection problem",
    role: "alert",
  },
});

/**
 * Renders a reusable UI state panel for loading, empty, success, validation,
 * permission-denied (403), not-found (404), expired-access, and network-error.
 */
export function renderStateBox(
  container,
  {
    state = "empty",
    title = "",
    message = "",
    actionLabel = "",
    onAction = null,
    actionHref = "",
  } = {}
) {
  if (!container) return null;
  container.textContent = "";

  const cfg = STATE_CONFIG[state] || STATE_CONFIG.empty;
  const box = createEl("div", `state-box state-box-${state} state-variant-${cfg.variant}`);
  box.setAttribute("role", cfg.role);
  if (cfg.role === "status") {
    box.setAttribute("aria-live", "polite");
  }

  const iconWrap = createEl("div", "state-box-icon");
  if (state === "loading") {
    const spinner = createEl("span", "spinner");
    spinner.setAttribute("aria-hidden", "true");
    iconWrap.appendChild(spinner);
  } else {
    iconWrap.appendChild(createIcon(cfg.icon, "state-svg"));
  }

  const body = createEl("div", "state-box-body");
  body.appendChild(createEl("h3", "state-box-title", title || cfg.defaultTitle));
  if (message) {
    body.appendChild(createEl("p", "state-box-message", message));
  }

  if (actionLabel && (typeof onAction === "function" || actionHref)) {
    const actions = createEl("div", "state-box-actions");
    if (actionHref) {
      const link = createEl("a", "btn btn-secondary", actionLabel);
      link.href = actionHref;
      actions.appendChild(link);
    } else {
      actions.appendChild(
        createButton({
          label: actionLabel,
          variant: "secondary",
          onClick: onAction,
        })
      );
    }
    body.appendChild(actions);
  }

  box.append(iconWrap, body);
  container.appendChild(box);
  return box;
}

/**
 * Maps an ApiError to the corresponding standard UI state box.
 */
export function renderApiErrorState(
  container,
  error,
  { onRetry = null, contextLabel = "resource" } = {}
) {
  const status = error?.status;
  if (status === 403) {
    return renderStateBox(container, {
      state: "permission-denied",
      title: "Permission denied",
      message:
        error?.message ||
        "Your current role or approval status does not permit viewing this section.",
    });
  }
  if (status === 404) {
    return renderStateBox(container, {
      state: "not-found",
      title: `${contextLabel.charAt(0).toUpperCase()}${contextLabel.slice(1)} not found`,
      message: error?.message || `The requested ${contextLabel} could not be found.`,
    });
  }
  if (status === 0) {
    return renderStateBox(container, {
      state: "network-error",
      title: "Unable to reach server",
      message:
        error?.message ||
        "Cannot connect to the backend service. Check that the server is running and your connection/configuration is correct, then try again.",
      actionLabel: onRetry ? "Try again" : "",
      onAction: onRetry,
    });
  }
  if (status === 400 || status === 422) {
    return renderStateBox(container, {
      state: "validation",
      title: "Invalid request",
      message: error?.message || "Please check the submitted values and try again.",
    });
  }
  return renderStateBox(container, {
    state: "network-error",
    title: "Request failed",
    message: error?.message || "An unexpected error occurred.",
    actionLabel: onRetry ? "Retry" : "",
    onAction: onRetry,
  });
}

/**
 * Renders an accessible, mobile-friendly data table safely using DOM APIs.
 * Supports keyboard-focusable horizontal scroll region or mobile stacked card rows.
 */
export function renderDataTable(
  container,
  {
    columns = [],
    rows = [],
    caption = "Data table",
    emptyTitle = "No records yet",
    emptyMessage = "There are no entries to display.",
    scrollLabel = "Swipe or scroll horizontally to view all columns",
    mobileStack = false,
  } = {}
) {
  if (!container) return null;
  container.textContent = "";

  if (!Array.isArray(rows) || rows.length === 0) {
    return renderStateBox(container, {
      state: "empty",
      title: emptyTitle,
      message: emptyMessage,
    });
  }

  const section = createEl("div", "table-section");

  if (!mobileStack && scrollLabel) {
    section.appendChild(createEl("p", "table-scroll-hint", scrollLabel));
  }

  const wrapper = createEl("div", "table-wrapper");
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", caption);
  wrapper.setAttribute("tabindex", "0");

  const table = createEl(
    "table",
    mobileStack ? "data-table data-table-stacked" : "data-table"
  );
  const cap = createEl("caption", "sr-only", caption);
  table.appendChild(cap);

  const thead = createEl("thead");
  const headRow = createEl("tr");
  for (const col of columns) {
    const th = createEl("th", col.headerClass || "", col.label || "");
    th.setAttribute("scope", "col");
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = createEl("tbody");
  for (const row of rows) {
    const tr = createEl("tr");
    for (const col of columns) {
      const td = createEl("td", col.cellClass || "");
      td.setAttribute("data-label", col.label || "");

      if (typeof col.render === "function") {
        const rendered = col.render(row);
        if (rendered instanceof Node) {
          td.appendChild(rendered);
        } else if (rendered !== undefined && rendered !== null) {
          td.textContent = String(rendered);
        } else {
          td.textContent = "—";
        }
      } else {
        const rawVal = col.key ? row?.[col.key] : "";
        td.textContent =
          rawVal !== undefined && rawVal !== null && rawVal !== ""
            ? String(rawVal)
            : "—";
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  wrapper.appendChild(table);
  section.appendChild(wrapper);
  container.appendChild(section);
  return section;
}

/**
 * Opens an accessible, keyboard-operable confirmation dialog and resolves to true/false.
 * Supports Escape to cancel, Tab focus trapping, and focus restoration on close.
 */
export function showConfirmDialog({
  title = "Confirm action",
  message = "Are you sure you want to continue?",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
} = {}) {
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const dialogId = `confirm-dialog-${Math.random().toString(36).slice(2, 8)}`;
    const titleId = `${dialogId}-title`;
    const descId = `${dialogId}-desc`;

    const backdrop = createEl("div", "modal-backdrop");
    const dialog = createEl("div", "modal-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", titleId);
    dialog.setAttribute("aria-describedby", descId);

    const header = createEl("div", "modal-header");
    const heading = createEl("h2", "modal-title", title);
    heading.id = titleId;

    const closeBtn = createEl("button", "modal-close");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close confirmation dialog");
    closeBtn.appendChild(createIcon("close", "btn-icon"));
    header.append(heading, closeBtn);

    const body = createEl("p", "modal-body-text", message);
    body.id = descId;

    const footer = createEl("div", "form-actions");
    const cancelBtn = createButton({
      label: cancelLabel,
      variant: "secondary",
    });
    const confirmBtn = createButton({
      label: confirmLabel,
      variant,
    });
    footer.append(cancelBtn, confirmBtn);

    dialog.append(header, body, footer);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    const focusable = [closeBtn, cancelBtn, confirmBtn];
    let settled = false;

    function cleanup(result) {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus();
      }
      resolve(result);
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        cleanup(false);
        return;
      }
      if (event.key === "Tab") {
        const currentIndex = focusable.indexOf(document.activeElement);
        if (event.shiftKey) {
          event.preventDefault();
          const prev =
            currentIndex <= 0 ? focusable[focusable.length - 1] : focusable[currentIndex - 1];
          prev.focus();
        } else {
          event.preventDefault();
          const next =
            currentIndex === -1 || currentIndex >= focusable.length - 1
              ? focusable[0]
              : focusable[currentIndex + 1];
          next.focus();
        }
      }
    }

    closeBtn.addEventListener("click", () => cleanup(false));
    cancelBtn.addEventListener("click", () => cleanup(false));
    confirmBtn.addEventListener("click", () => cleanup(true));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) cleanup(false);
    });
    document.addEventListener("keydown", onKeyDown);

    // Focus Cancel by default on destructive confirmations to prevent accidental Enter confirms
    if (variant === "danger") {
      cancelBtn.focus();
    } else {
      confirmBtn.focus();
    }
  });
}

/**
 * Displays a temporary accessible toast notification with semantic icon and dismiss button.
 */
export function showToast(message, type = "info", durationMs = 4000) {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = createEl("div", "toast-container");
    container.id = "toast-container";
    container.setAttribute("aria-live", "polite");
    container.setAttribute("aria-atomic", "false");
    document.body.appendChild(container);
  }

  const toast = createEl("div", `toast toast-${type}`);
  toast.setAttribute("role", type === "error" ? "alert" : "status");

  const icon = createIcon(defaultIconForVariant(type), "toast-icon");
  const text = createEl("span", "toast-text", message);
  const dismiss = createEl("button", "toast-dismiss");
  dismiss.type = "button";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  dismiss.appendChild(createIcon("close", "toast-dismiss-icon"));
  dismiss.addEventListener("click", () => toast.remove());

  toast.append(icon, text, dismiss);
  container.appendChild(toast);

  if (durationMs > 0) {
    setTimeout(() => {
      toast.remove();
    }, durationMs);
  }

  return toast;
}

/**
 * Displays an inline alert banner pairing semantic color, icon, and text.
 */
export function showAlert(containerEl, message, type = "error") {
  if (!containerEl) return;
  containerEl.className = `alert alert-${type}`;
  containerEl.setAttribute("role", type === "error" ? "alert" : "status");
  containerEl.textContent = "";

  const icon = createIcon(defaultIconForVariant(type), "alert-icon");
  const text = createEl("span", "alert-text", message);
  containerEl.append(icon, text);
  containerEl.classList.remove("hidden");
}

/**
 * Hides and clears an inline alert banner element.
 */
export function clearAlert(containerEl) {
  if (!containerEl) return;
  containerEl.textContent = "";
  containerEl.removeAttribute("role");
  containerEl.classList.add("hidden");
}

/**
 * Toggles a submit button's disabled state and label while an API call is in flight.
 */
export function setButtonLoading(buttonEl, isLoading, loadingText = "Saving...") {
  if (!buttonEl) return;
  if (isLoading) {
    if (!buttonEl.dataset.originalText) {
      buttonEl.dataset.originalText = buttonEl.textContent || "Submit";
    }
    buttonEl.textContent = loadingText;
    buttonEl.disabled = true;
    buttonEl.setAttribute("aria-busy", "true");
  } else {
    buttonEl.textContent = buttonEl.dataset.originalText || "Submit";
    buttonEl.disabled = false;
    buttonEl.removeAttribute("aria-busy");
  }
}

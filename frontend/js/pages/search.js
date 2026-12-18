import { apiClient } from "../core/apiClient.js";
import { requireAuth } from "../core/authGuard.js";
import { cleanPlate, formatEnum, formatFuelType, formatVehicleType, isValidPlateNumber } from "../core/formatters.js";
import { createEl, createIcon, createStatusBadge, renderFooter, renderNavbar, renderStateBox, renderPageHeader, setButtonLoading, setFieldError } from "../core/ui.js";

const SUMMARY_FIELDS = Object.freeze(["id", "plate_number", "vehicle_type", "make", "model", "year", "color", "fuel_type", "reg_status"]);
const REQUEST_ROLES = new Set(["public_user", "vehicle_owner"]);
const VEHICLE_VIEW_ROLES = new Set(["police_officer", "insurance_provider", "service_provider", "inspection_provider", "dmt_admin"]);

function projectSummary(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.plate_number !== "string" || typeof payload.make !== "string" || typeof payload.model !== "string") {
    throw Object.assign(new Error("Invalid lookup response"), { status: 500 });
  }
  const summary = {};
  for (const field of SUMMARY_FIELDS) {
    const value = payload[field];
    if (field === "year" && typeof value === "number" && Number.isInteger(value)) summary[field] = value;
    else if (field === "fuel_type" && value === null) summary[field] = null;
    else if (typeof value === "string") summary[field] = value;
  }
  return summary;
}

function errorState(error) {
  const status = Number(error?.status || 0);
  if (status === 404) return { state: "not-found", title: "No matching vehicle found", message: "Check the registration plate and try again." };
  if (status === 400 || status === 422) return { state: "validation", title: "Check the registration plate", message: "Enter a valid plate with no more than 20 characters, then try again." };
  if (status === 0 || error?.kind === "network") return { state: "network-error", title: "Connection problem", message: "The vehicle search could not reach the service. Check your connection and try again." };
  if (status >= 500) return { state: "network-error", title: "Search temporarily unavailable", message: "The service could not complete the search. Please try again shortly." };
  return { state: "network-error", title: "Search could not be completed", message: "Please try the search again." };
}

function addDetail(list, label, value, formatter = (v) => String(v)) {
  if (value === null || value === undefined || value === "") return;
  const row = createEl("div", "vehicle-result-detail");
  row.append(createEl("dt", "", label), createEl("dd", "", formatter(value)));
  list.appendChild(row);
}

function renderVehicleResultState(container, options) {
  const state = renderStateBox(container, options);
  state?.classList.add("vehicle-result-state");
  return state;
}

function renderResult(container, vehicle, user) {
  container.textContent = "";
  const card = createEl("article", "card vehicle-result-card");
  const heading = createEl("header", "vehicle-result-header");
  const title = createEl("div", "vehicle-result-identity");
  const plate = createEl("span", "vehicle-result-plate", vehicle.plate_number);
  title.append(createEl("h2", "vehicle-result-title", `${vehicle.make} ${vehicle.model}`), plate);
  heading.appendChild(title);
  if (vehicle.reg_status) {
    const badge = createStatusBadge(vehicle.reg_status, formatEnum(vehicle.reg_status));
    badge.classList.add("vehicle-result-status");
    heading.appendChild(badge);
  }
  card.appendChild(heading);

  const details = createEl("dl", "vehicle-result-details");
  addDetail(details, "Vehicle type", vehicle.vehicle_type, formatVehicleType);
  addDetail(details, "Year", vehicle.year);
  addDetail(details, "Color", vehicle.color);
  addDetail(details, "Fuel type", vehicle.fuel_type, formatFuelType);
  card.appendChild(details);
  card.appendChild(createEl("div", "vehicle-result-divider"));

  const mayRequest = REQUEST_ROLES.has(user.role);
  const mayView = mayRequest || VEHICLE_VIEW_ROLES.has(user.role);
  if (mayView && typeof vehicle.id === "string" && /^[0-9a-f-]{36}$/i.test(vehicle.id)) {
    const access = createEl("div", "vehicle-result-access");
    if (mayRequest) {
      access.append(
        createEl("h3", "vehicle-result-access-title", "Request access to full history"),
        createEl("p", "vehicle-result-access-copy", "The owner must approve. Approved access lasts 24 hours.")
      );
    }
    const link = createEl("a", "btn btn-primary vehicle-result-cta", mayRequest ? "View vehicle and request access" : "View vehicle details");
    link.href = `vehicle-details.html?${new URLSearchParams({ id: vehicle.id, plate: vehicle.plate_number }).toString()}`;
    access.appendChild(link);
    card.appendChild(access);
  }
  container.appendChild(card);
}

function renderReadyState(container, input, search) {
  container.textContent = "";
  const state = createEl("div", "search-state search-state-empty vehicle-result-state");
  state.setAttribute("role", "status");
  const iconWrap = createEl("span", "search-empty-icon-wrap");
  iconWrap.appendChild(createIcon("search", "search-empty-icon"));
  const copy = createEl("div", "search-empty-copy");
  copy.append(createEl("h3", "", "Ready when you are"), createEl("p", "", "Enter a plate above or start with a sample registration."));
  const chips = createEl("div", "search-example-chips");
  chips.setAttribute("aria-label", "Example registration plates");
  for (const example of ["WP CAB-4821", "CP 1234", "SP ABC-5678"]) {
    const chip = createEl("button", "search-example-chip", example);
    chip.type = "button";
    chip.addEventListener("click", () => {
      input.value = example;
      setFieldError(input, "");
      void search();
    });
    chips.appendChild(chip);
  }
  state.append(iconWrap, copy, chips);
  container.appendChild(state);
}

function renderLoadingState(container) {
  container.textContent = "";
  const state = createEl("div", "search-state search-state-loading vehicle-result-state");
  state.setAttribute("role", "status");
  state.setAttribute("aria-live", "polite");
  const spinner = createEl("span", "search-loading-spinner");
  spinner.setAttribute("aria-hidden", "true");
  const copy = createEl("div", "search-loading-copy");
  copy.append(createEl("h3", "", "Searching registry…"), createEl("p", "", "Looking up the public vehicle summary."));
  const bars = createEl("div", "search-loading-bars");
  bars.setAttribute("aria-hidden", "true");
  bars.append(createEl("span", "search-loading-bar"), createEl("span", "search-loading-bar"));
  state.append(spinner, copy, bars);
  container.appendChild(state);
}

export async function initSearchPage({ api = apiClient, auth = requireAuth } = {}) {
  const form = document.getElementById("plate-search-form");
  const input = document.getElementById("plate-number");
  const submit = document.getElementById("plate-search-submit");
  const result = document.getElementById("lookup-result");
  if (!form || !input || !submit || !result) return null;
  const user = await auth([], { onForbidden: (err) => renderVehicleResultState(result, { state: "permission-denied", title: "Search unavailable", message: err?.message || "Your account cannot use vehicle search." }), onError: (err) => renderVehicleResultState(result, { state: "network-error", title: "Could not verify your account", message: err?.message || "Please try again." }) });
  if (!user) return null;
  renderNavbar(user);
  renderFooter(user);
  const heroMark = document.querySelector(".search-hero-mark");
  if (heroMark) heroMark.appendChild(createIcon("shield", "search-hero-shield"));
  renderPageHeader(document.getElementById("page-header-root"), { title: "Search vehicles", subtitle: "Review a public vehicle summary first. Private history remains consent-based." });
  renderReadyState(result, input, () => search());

  let inFlight = false;
  let displayedPlate = "";
  function ready() {
    displayedPlate = "";
    renderReadyState(result, input, () => search());
  }
  function updateUrl(plate) {
    try { window.history?.replaceState({}, "", `${window.location.pathname}?plate=${encodeURIComponent(plate)}`); } catch { /* Optional in tests. */ }
  }
  async function search() {
    if (inFlight) return;
    const plate = cleanPlate(input.value);
    if (!isValidPlateNumber(plate)) {
      setFieldError(input, "Enter a registration plate of 1 to 20 characters.");
      renderVehicleResultState(result, { state: "validation", title: "Enter a registration plate", message: "A plate is required and can contain up to 20 characters." });
      input.focus();
      return;
    }
    setFieldError(input, "");
    displayedPlate = plate;
    inFlight = true;
    setButtonLoading(submit, true, "Searching…");
    result.setAttribute("aria-busy", "true");
    renderLoadingState(result);
    try {
      const payload = await api.get("/vehicles/lookup", { auth: false, params: { plate_number: plate } });
      const vehicle = projectSummary(payload);
      if (cleanPlate(input.value) !== plate) { ready(); return; }
      if (cleanPlate(vehicle.plate_number) !== plate) throw Object.assign(new Error("Lookup plate mismatch"), { status: 500 });
      renderResult(result, vehicle, user);
      updateUrl(plate);
    } catch (error) {
      if (cleanPlate(input.value) !== plate) { ready(); return; }
      const state = errorState(error);
      const retryable = ![400, 404, 422].includes(Number(error?.status || 0));
      renderVehicleResultState(result, { ...state, actionLabel: retryable ? "Try again" : "", onAction: retryable ? () => search() : null });
      displayedPlate = plate;
    } finally {
      inFlight = false;
      result.removeAttribute("aria-busy");
      setButtonLoading(submit, false);
    }
  }
  form.addEventListener("submit", (event) => { event.preventDefault(); void search(); });
  input.addEventListener("input", () => { setFieldError(input, ""); if (displayedPlate && cleanPlate(input.value) !== displayedPlate) ready(); });
  try {
    const params = new URLSearchParams(window.location.search || "");
    const plate = cleanPlate(params.get("plate") || params.get("plate_number") || "");
    if (isValidPlateNumber(plate)) { input.value = plate; void search(); }
  } catch { /* Optional outside a browser. */ }
  return { search, user };
}

if (typeof document !== "undefined" && !window.__MOTOR_LEDGER_TEST__) initSearchPage();

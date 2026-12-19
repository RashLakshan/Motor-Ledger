import { apiClient } from "../core/apiClient.js";
import { getSession } from "../core/supabaseClient.js";
import {
  buildAuthRedirectUrl,
  isValidUuid,
} from "../core/authGuard.js";
import {
  cleanPlate,
  formatEnum,
  formatFuelType,
  formatVehicleType,
  isValidPlateNumber,
} from "../core/formatters.js";
import {
  createEl,
  createStatusBadge,
  renderFooter,
  renderNavbar,
  renderStateBox,
  setButtonLoading,
  setFieldError,
} from "../core/ui.js";

const SAFE_PLATE_FOR_CONTEXT = /^[A-Z0-9 -]{1,20}$/;
const PUBLIC_RESPONSE_FIELDS = Object.freeze([
  "id",
  "plate_number",
  "vehicle_type",
  "make",
  "model",
  "year",
  "color",
  "fuel_type",
  "reg_status",
]);

function projectPublicVehicle(payload) {
  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    typeof payload.plate_number !== "string" ||
    typeof payload.make !== "string" ||
    typeof payload.model !== "string"
  ) {
    throw Object.assign(new Error("Invalid public lookup response"), {
      kind: "server",
      status: 500,
    });
  }

  const publicVehicle = {};
  for (const field of PUBLIC_RESPONSE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
    const value = payload[field];
    if (field === "year") {
      if (typeof value === "number" && Number.isInteger(value)) {
        publicVehicle[field] = value;
      }
    } else if (field === "fuel_type" && value === null) {
      publicVehicle[field] = null;
    } else if (typeof value === "string") {
      publicVehicle[field] = value;
    }
  }
  return publicVehicle;
}

function publicSearchError(error) {
  const status = Number(error?.status || 0);
  if (status === 404) {
    return {
      state: "not-found",
      title: "No matching vehicle found",
      message: "Check the registration plate and try again.",
    };
  }
  if (status === 400 || status === 422) {
    return {
      state: "validation",
      title: "Check the registration plate",
      message: "Enter a valid plate with no more than 20 characters, then try again.",
    };
  }
  if (status === 0 || error?.kind === "network") {
    return {
      state: "network-error",
      title: "Connection problem",
      message: "The vehicle search could not reach the service. Check your connection and try again.",
    };
  }
  if (status >= 500 || error?.kind === "server") {
    return {
      state: "server-error",
      title: "Search temporarily unavailable",
      message: "The service could not complete the search. Please try again shortly.",
    };
  }
  return {
    state: "network-error",
    title: "Search could not be completed",
    message: "Please try the search again. No private vehicle information is shown here.",
  };
}

function textValue(value, fallback = "—") {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

function addDetail(list, label, value, formatter = textValue) {
  if (value === null || value === undefined || value === "") return;

  const row = createEl("div", "vehicle-result-detail");
  const term = createEl("dt", "", label);
  const description = createEl("dd", "", formatter(value));
  row.append(term, description);
  list.appendChild(row);
}

function renderVehicleResultState(container, options) {
  const state = renderStateBox(container, options);
  state?.classList.add("vehicle-result-state");
  return state;
}

function historyLoginHref(vehicle) {
  const id = typeof vehicle?.id === "string" ? vehicle.id.trim() : "";
  const plate = cleanPlate(vehicle?.plate_number);
  if (!isValidUuid(id) || !SAFE_PLATE_FOR_CONTEXT.test(plate)) return null;

  const next = new URLSearchParams({ id, plate });
  return buildAuthRedirectUrl("login.html", `vehicle-details.html?${next.toString()}`);
}

function renderVehicleResult(container, vehicle, hasSession) {
  container.textContent = "";
  const card = createEl("article", "card vehicle-result-card");
  const heading = createEl("header", "vehicle-result-header");
  const headingText = createEl("div", "vehicle-result-identity");
  const plate = textValue(vehicle.plate_number, "Registration plate unavailable");
  const plateBadge = createEl("span", "vehicle-result-plate", plate);
  headingText.append(
    createEl("h2", "vehicle-result-title", `${textValue(vehicle.make)} ${textValue(vehicle.model)}`),
    plateBadge
  );
  heading.appendChild(headingText);

  const registrationStatus =
    typeof vehicle.reg_status === "string" ? vehicle.reg_status.trim() : "";
  if (registrationStatus) {
    const badge = createStatusBadge(registrationStatus, formatEnum(registrationStatus));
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

  const href = historyLoginHref(vehicle);
  if (href) {
    const id = typeof vehicle?.id === "string" ? vehicle.id.trim() : "";
    const plateNumber = cleanPlate(vehicle?.plate_number);
    const vehicleHref = `vehicle-details.html?${new URLSearchParams({ id, plate: plateNumber }).toString()}`;
    const accessNote = createEl("div", "vehicle-result-access");
    accessNote.appendChild(createEl("h3", "vehicle-result-access-title", "Request access to full history"));
    accessNote.appendChild(createEl("p", "vehicle-result-access-copy", "The owner must approve. Approved access lasts 24 hours."));
    const link = createEl("a", "btn btn-primary vehicle-result-cta", hasSession ? "View vehicle and request access" : "Sign in to request access");
    link.href = hasSession ? vehicleHref : href;
    accessNote.appendChild(link);
    card.appendChild(accessNote);
  }

  container.appendChild(card);
}

/** Initializes the anonymous public vehicle plate lookup page. */
export function initPublicSearchPage({ api = apiClient, session = getSession } = {}) {
  const form = document.getElementById("plate-search-form");
  const input = document.getElementById("plate-number");
  const submit = document.getElementById("plate-search-submit");
  const result = document.getElementById("lookup-result");
  if (!form || !input || !submit || !result) return null;

  let inFlight = false;
  let displayedPlate = "";
  let displayedVehicle = null;
  let hasSession = false;
  renderNavbar(null, { layout: "top" });
  renderFooter();
  renderVehicleResultState(result, {
    state: "empty",
    title: "Ready to search",
    message: "Enter a registration plate above to view its public vehicle summary.",
  });

  function showReadyState() {
    displayedPlate = "";
    displayedVehicle = null;
    renderVehicleResultState(result, {
      state: "empty",
      title: "Ready to search",
      message: "Enter a registration plate above to view its public vehicle summary.",
    });
  }

  function updateSearchUrl(plate) {
    try {
      if (typeof window !== "undefined" && window.history?.replaceState && window.location?.pathname) {
        window.history.replaceState({}, "", `${window.location.pathname}?plate=${encodeURIComponent(plate)}`);
      }
    } catch {
      // URL updates are optional in non-browser and test environments.
    }
  }

  async function search() {
    if (inFlight) return;
    const plate = cleanPlate(input.value);

    if (!isValidPlateNumber(plate)) {
      setFieldError(input, "Enter a registration plate of 1 to 20 characters.");
      renderVehicleResultState(result, {
        state: "validation",
        title: "Enter a registration plate",
        message: "A plate is required and can contain up to 20 characters.",
      });
      input.focus();
      return;
    }

    setFieldError(input, "");
    displayedPlate = plate;
    inFlight = true;
    setButtonLoading(submit, true, "Searching…");
    result.setAttribute("aria-busy", "true");
    renderVehicleResultState(result, {
      state: "loading",
      title: "Searching vehicle records",
      message: "Looking up the public vehicle summary.",
    });

    try {
      const response = await api.get("/vehicles/lookup", {
        auth: false,
        params: { plate_number: plate },
      });
      const vehicle = projectPublicVehicle(response);
      if (cleanPlate(input.value) !== plate) {
        showReadyState();
        return;
      }
      if (cleanPlate(vehicle.plate_number) !== plate) {
        throw Object.assign(new Error("Invalid public lookup response"), { kind: "server", status: 500 });
      }
      displayedPlate = plate;
      displayedVehicle = vehicle;
      renderVehicleResult(result, vehicle, hasSession);
      updateSearchUrl(plate);
    } catch (error) {
      if (cleanPlate(input.value) !== plate) {
        showReadyState();
        return;
      }
      const state = publicSearchError(error);
      const retryable = Number(error?.status || 0) === 0 || Number(error?.status || 0) >= 500 || error?.kind === "network";
      const box = renderVehicleResultState(result, {
        ...state,
        state: state.state === "server-error" ? "network-error" : state.state,
        actionLabel: retryable ? "Try again" : "",
        onAction: retryable ? () => search() : null,
      });
      displayedPlate = plate;
      if (state.state === "server-error") {
        box?.classList.add("state-box-server-error");
      }
    } finally {
      inFlight = false;
      result.removeAttribute("aria-busy");
      setButtonLoading(submit, false);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void search();
  });
  document.querySelectorAll(".home-example-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const examplePlate = chip.getAttribute("data-plate");
      if (!examplePlate) return;
      input.value = examplePlate;
      setFieldError(input, "");
      void search();
    });
  });
  input.addEventListener("input", () => {
    setFieldError(input, "");
    if (displayedPlate && cleanPlate(input.value) !== displayedPlate) showReadyState();
  });

  Promise.resolve().then(() => session()).then((currentSession) => {
    hasSession = Boolean(currentSession?.access_token);
    if (displayedVehicle && displayedPlate && cleanPlate(input.value) === displayedPlate) {
      renderVehicleResult(result, displayedVehicle, hasSession);
    }
  }).catch(() => { hasSession = false; });

  try {
    const params = new URLSearchParams(window.location.search || "");
    const deepLinkPlate = cleanPlate(params.get("plate") || params.get("plate_number") || "");
    if (isValidPlateNumber(deepLinkPlate)) {
      input.value = deepLinkPlate;
      void search();
    }
  } catch {
    // Deep links are optional when URL APIs are unavailable.
  }

  return { search };
}

if (typeof document !== "undefined") {
  initPublicSearchPage();
}

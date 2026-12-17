import { isValidUuid } from "../core/authGuard.js";
import { cleanPlate, formatEnum, isValidPlateNumber } from "../core/formatters.js";

export const INVALID_PLATE_MESSAGE = "Enter a registration plate of 1 to 20 characters.";
export const UNKNOWN_PLATE_MESSAGE = "No vehicle found with this registration plate.";
export const CONFIRM_PLATE_MESSAGE = "Find and confirm the vehicle before creating the record.";

export async function resolveVehicleByPlate(api, rawPlate) {
  const plate = cleanPlate(rawPlate);
  if (!isValidPlateNumber(plate)) {
    throw Object.assign(new Error(INVALID_PLATE_MESSAGE), { code: "invalid-plate", status: 422 });
  }

  const response = await api.get("/vehicles/lookup", {
    auth: false,
    params: { plate_number: plate },
  });
  const responsePlate = cleanPlate(response?.plate_number);
  if (
    !isValidUuid(String(response?.id || "")) ||
    !isValidPlateNumber(responsePlate) ||
    responsePlate !== plate
  ) {
    throw Object.assign(new Error("The vehicle lookup returned an invalid response. Please try again."), {
      code: "invalid-response",
      status: 500,
    });
  }

  const vehicle = {};
  for (const key of ["id", "plate_number", "vehicle_type", "make", "model", "year", "color", "fuel_type", "reg_status"]) {
    if (Object.prototype.hasOwnProperty.call(response, key)) vehicle[key] = response[key];
  }
  vehicle.plate_number = responsePlate;
  return { plate, vehicle };
}

export function vehicleSummaryText(vehicle) {
  const name = [vehicle?.make, vehicle?.model].filter((part) => typeof part === "string" && part.trim()).join(" ");
  const year = typeof vehicle?.year === "number" ? ` (${vehicle.year})` : "";
  const color = typeof vehicle?.color === "string" && vehicle.color.trim() ? `, ${vehicle.color.trim()}` : "";
  const status = typeof vehicle?.reg_status === "string" && vehicle.reg_status
    ? `, ${formatEnum(vehicle.reg_status)}`
    : "";
  return `${vehicle.plate_number}${name ? ` — ${name}` : ""}${year}${color}${status}`;
}

export function renderVehiclePlateSummary(container, vehicle = null) {
  if (!container) return;
  container.textContent = vehicle ? vehicleSummaryText(vehicle) : "";
  container.classList.toggle("hidden", !vehicle);
}

export function plateLookupError(error) {
  const status = Number(error?.status || 0);
  if (error?.code === "invalid-plate" || status === 400 || status === 422) return "invalid";
  if (status === 404) return "not-found";
  return "service-error";
}

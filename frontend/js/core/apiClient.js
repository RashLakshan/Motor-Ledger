/**
 * Central FastAPI HTTP Client
 * Single request path for all FastAPI communication:
 * - Attaches Supabase Bearer JWT for protected requests and omits it for public requests
 * - Parses FastAPI JSON, Pydantic 422 validation errors, empty/204 bodies, and network failures
 * - Refreshes session once on 401 before clearing session and routing to sign-in
 * - Preserves 403 as an authorization error without signing the user out
 */
import { API_BASE_URL } from "../config.js";
import { getAccessToken, refreshSession, signOut } from "./supabaseClient.js";

/**
 * Maps an HTTP status code to a normalized semantic error category.
 */
export function classifyHttpStatus(status) {
  if (status === 0) return "network";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation";
  if (status >= 500) return "server";
  return "error";
}

/**
 * Custom Error class preserving HTTP status, normalized kind, raw payload, and field errors.
 */
export class ApiError extends Error {
  constructor(message, status, data = null, fieldErrors = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = classifyHttpStatus(status);
    this.data = data;
    this.fieldErrors = fieldErrors;
  }
}

/**
 * Extracts a human-readable message and field-level error map from FastAPI error payloads.
 */
export function parseApiError(payload, fallbackStatus) {
  const fieldErrors = {};

  if (!payload) {
    return {
      message: `Request failed with status ${fallbackStatus}`,
      fieldErrors,
    };
  }

  if (typeof payload.detail === "string" && payload.detail.trim()) {
    return { message: payload.detail.trim(), fieldErrors };
  }

  // Handle Pydantic 422 validation error arrays
  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    const parts = payload.detail.map((err) => {
      const locParts = Array.isArray(err.loc)
        ? err.loc.filter((part) => part !== "body" && part !== "query" && part !== "path")
        : [];
      const field = locParts.length > 0 ? locParts.join(".") : "field";
      const msg = err.msg || "Invalid value";
      if (!fieldErrors[field]) {
        fieldErrors[field] = msg;
      }
      return `${field}: ${msg}`;
    });
    return { message: parts.join(" | "), fieldErrors };
  }

  return {
    message: payload.message || `Request failed with status ${fallbackStatus}`,
    fieldErrors,
  };
}

/**
 * Builds a normalized API URL with safely encoded query parameters.
 */
export function isLikelyMisconfiguredApiBaseUrl(baseUrl) {
  const value = String(baseUrl || "").trim().toLowerCase();
  if (!value) return true;
  if (value.includes("your-api-base-url") || value.includes("example.com")) return true;
  return !(value.startsWith("http://") || value.startsWith("https://"));
}

export function buildApiUrl(baseUrl, path, params = null) {
  const cleanBase = String(baseUrl || "").trim().replace(/\/+$/, "");
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  let url = `${cleanBase}${cleanPath}`;

  if (params && typeof params === "object") {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === "") continue;
      search.set(key, String(value));
    }
    const qs = search.toString();
    if (qs) {
      url += (url.includes("?") ? "&" : "?") + qs;
    }
  }

  return url;
}

function defaultUnauthorizedRedirect() {
  if (typeof window === "undefined") return;
  const pathname = window.location.pathname || "";
  if (pathname.endsWith("login.html")) return;

  const currentFile = pathname.split("/").pop() || "index.html";
  const allowReturnPages = new Set([
    "index.html",
    "profile.html",
    "vehicle-details.html",
    "my-requests.html",
    "owner-dashboard.html",
    "police-dashboard.html",
    "insurance-dashboard.html",
    "service-dashboard.html",
    "inspection-dashboard.html",
    "dmt-dashboard.html",
  ]);

  if (allowReturnPages.has(currentFile)) {
    const searchParams = new URLSearchParams(window.location.search || "");
    const safeParams = new URLSearchParams();
    const id = searchParams.get("id");
    const plate = searchParams.get("plate");
    if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      safeParams.set("id", id);
    }
    if (plate && /^[A-Z0-9 -]{1,20}$/i.test(plate.trim())) {
      safeParams.set("plate", plate.trim().toUpperCase());
    }
    const qs = safeParams.toString();
    const nextPath = qs ? `${currentFile}?${qs}` : currentFile;
    window.location.href = `login.html?next=${encodeURIComponent(nextPath)}`;
    return;
  }

  window.location.href = "login.html";
}

async function parseResponseBody(response) {
  if (response.status === 204 || response.status === 205) {
    return null;
  }

  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

/**
 * Factory creating a configured FastAPI client (allows unit testing with injected deps).
 */
export function createApiClient(deps = {}) {
  const getBaseUrl = deps.getBaseUrl || (() => API_BASE_URL);
  const readAccessToken = deps.getAccessToken || getAccessToken;
  const tryRefreshSession = deps.refreshSession || refreshSession;
  const performSignOut = deps.signOut || signOut;
  const fetchImpl = deps.fetchImpl || ((...args) => fetch(...args));
  const onUnauthorized = deps.onUnauthorized || defaultUnauthorizedRedirect;

  async function handleUnauthorized(redirectOn401) {
    await Promise.resolve(performSignOut()).catch(() => {});
    if (redirectOn401) {
      onUnauthorized();
    }
  }

  async function executeFetch(url, method, headers, body, signal, timeoutMs) {
    let controller = null;
    let timer = null;
    let effectiveSignal = signal;

    if (!signal && timeoutMs > 0 && typeof AbortController !== "undefined") {
      controller = new AbortController();
      effectiveSignal = controller.signal;
      timer = setTimeout(() => controller.abort(), timeoutMs);
    }

    try {
      return await fetchImpl(url, {
        method,
        headers,
        body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
        signal: effectiveSignal,
      });
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new ApiError(
          "The request timed out. Please check your connection and try again.",
          0
        );
      }
      throw new ApiError(
        "Cannot connect to the backend service. Check that the server is running and the app configuration is correct, then try again.",
        0
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function request(path, options = {}) {
    const {
      method = "GET",
      body = null,
      params = null,
      auth = true,
      redirectOn401 = true,
      retryOn401 = true,
      headers: extraHeaders = {},
      signal,
      timeoutMs = 15000,
    } = options;

    const headers = {
      Accept: "application/json",
      ...extraHeaders,
    };

    if (body !== null && body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (auth) {
      let token = await readAccessToken();
      if (!token && tryRefreshSession) {
        const refreshed = await Promise.resolve(tryRefreshSession()).catch(() => null);
        token = refreshed?.access_token || null;
      }

      if (!token) {
        await handleUnauthorized(redirectOn401);
        throw new ApiError("Your session has expired. Please sign in again.", 401, {
          detail: "Not authenticated",
        });
      }

      headers["Authorization"] = `Bearer ${token}`;
    }

    const baseUrl = getBaseUrl();
    if (isLikelyMisconfiguredApiBaseUrl(baseUrl)) {
      throw new ApiError(
        "The app is not configured to reach the backend service. Please check the API configuration and try again.",
        0
      );
    }
    const url = buildApiUrl(baseUrl, path, params);
    let response = await executeFetch(url, method, headers, body, signal, timeoutMs);

    // On 401 for protected requests, attempt one Supabase session refresh before failing
    if (auth && response.status === 401 && retryOn401 && tryRefreshSession) {
      const refreshed = await Promise.resolve(tryRefreshSession()).catch(() => null);
      if (refreshed?.access_token) {
        const retryHeaders = {
          ...headers,
          Authorization: `Bearer ${refreshed.access_token}`,
        };
        response = await executeFetch(url, method, retryHeaders, body, signal, timeoutMs);
      }
    }

    const data = await parseResponseBody(response);

    if (auth && response.status === 401) {
      await handleUnauthorized(redirectOn401);
    }

    if (!response.ok) {
      const { message, fieldErrors } = parseApiError(data, response.status);
      throw new ApiError(message, response.status, data, fieldErrors);
    }

    return data;
  }

  return {
    request,
    get: (path, opts = {}) => request(path, { ...opts, method: "GET" }),
    post: (path, body = null, opts = {}) => request(path, { ...opts, method: "POST", body }),
    patch: (path, body = null, opts = {}) => request(path, { ...opts, method: "PATCH", body }),
    put: (path, body = null, opts = {}) => request(path, { ...opts, method: "PUT", body }),
    del: (path, opts = {}) => request(path, { ...opts, method: "DELETE" }),
  };
}

export const apiClient = createApiClient();

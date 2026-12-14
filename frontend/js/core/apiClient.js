/**
 * Central FastAPI HTTP Client
 * Automatically prefixes API_BASE_URL, attaches the Bearer JWT token,
 * parses FastAPI validation errors, and handles 401 session expiry.
 */
import { API_BASE_URL } from "../config.js";
import { getAccessToken, signOut } from "./supabaseClient.js";

/**
 * Custom Error class preserving HTTP status codes so pages can handle
 * 403 (tab locked) or 404 (missing profile on /users/me) gracefully.
 */
export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/**
 * Extracts a human-readable error message from FastAPI error responses.
 */
function parseErrorMessage(payload, fallbackStatus) {
  if (!payload) return `Request failed with status ${fallbackStatus}`;

  if (typeof payload.detail === "string") {
    return payload.detail;
  }

  // Handle Pydantic 422 validation error arrays
  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    return payload.detail
      .map((err) => {
        const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : "field";
        return `${field}: ${err.msg}`;
      })
      .join(" | ");
  }

  return payload.message || `Request failed with status ${fallbackStatus}`;
}

/**
 * Core fetch wrapper used by get, post, patch, and del helpers.
 */
async function request(path, options = {}) {
  const {
    method = "GET",
    body = null,
    auth = true,
    redirectOn401 = true,
  } = options;

  const headers = {
    Accept: "application/json",
  };

  // Attach JSON content type when sending a request body
  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }

  // Attach Supabase Bearer JWT for protected routes
  if (auth) {
    const token = await getAccessToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const baseUrl = API_BASE_URL.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  let response;
  try {
    response = await fetch(`${baseUrl}${cleanPath}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    throw new ApiError(
      "Cannot connect to the backend server. Please verify FastAPI is running.",
      0
    );
  }

  // Parse JSON body safely (handles 204 No Content as well)
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  // Handle 401 Unauthorized: clear stale session and redirect to login
  if (response.status === 401 && redirectOn401) {
    await signOut().catch(() => {});
    if (!window.location.pathname.endsWith("login.html")) {
      window.location.href = "login.html";
    }
  }

  if (!response.ok) {
    const message = parseErrorMessage(data, response.status);
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export const apiClient = {
  get: (path, opts = {}) => request(path, { ...opts, method: "GET" }),
  post: (path, body, opts = {}) => request(path, { ...opts, method: "POST", body }),
  patch: (path, body, opts = {}) => request(path, { ...opts, method: "PATCH", body }),
  del: (path, opts = {}) => request(path, { ...opts, method: "DELETE" }),
};
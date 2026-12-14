import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, ApiError, parseApiError, buildApiUrl } from "../js/core/apiClient.js";

function makeJsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async text() {
      if (body === null || body === undefined) return "";
      return typeof body === "string" ? body : JSON.stringify(body);
    },
  };
}

test("buildApiUrl encodes non-empty query params and preserves false/0", () => {
  const url = buildApiUrl("http://localhost:8000/", "/dmt/users", {
    role: "police_officer",
    is_active: false,
    empty: "",
    missing: null,
  });
  assert.equal(url, "http://localhost:8000/dmt/users?role=police_officer&is_active=false");
});

test("public request omits Authorization header and never calls signOut on 404/401", async () => {
  let signOutCount = 0;
  let unauthorizedCount = 0;
  const requests = [];

  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "secret-jwt",
    signOut: async () => { signOutCount += 1; },
    onUnauthorized: () => { unauthorizedCount += 1; },
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return makeJsonResponse(404, { detail: "Vehicle not found" });
    },
  });

  await assert.rejects(
    () => client.get("/vehicles/lookup", { auth: false, params: { plate_number: "WP CAB-4821" } }),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 404);
      assert.equal(err.kind, "not_found");
      assert.equal(err.message, "Vehicle not found");
      return true;
    }
  );

  assert.equal(requests.length, 1);
  assert.equal(requests[0].init.headers.Authorization, undefined);
  assert.equal(signOutCount, 0);
  assert.equal(unauthorizedCount, 0);
});

test("bearer-token request attaches JWT and parses 204 No Content as null", async () => {
  const requests = [];
  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "valid-token",
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return makeJsonResponse(204, null);
    },
  });

  const res = await client.del("/accidents/123");
  assert.equal(res, null);
  assert.equal(requests[0].init.headers.Authorization, "Bearer valid-token");
});

test("network failure throws ApiError with status 0 and kind 'network'", async () => {
  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "valid-token",
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });

  await assert.rejects(
    () => client.get("/users/me"),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 0);
      assert.equal(err.kind, "network");
      return true;
    }
  );
});

test("401 triggers one session refresh and retries request successfully without signing out", async () => {
  let signOutCount = 0;
  let refreshCount = 0;
  const authHeaders = [];

  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "stale-token",
    refreshSession: async () => {
      refreshCount += 1;
      return { access_token: "fresh-token" };
    },
    signOut: async () => { signOutCount += 1; },
    fetchImpl: async (_url, init) => {
      authHeaders.push(init.headers.Authorization);
      if (authHeaders.length === 1) {
        return makeJsonResponse(401, { detail: "Token expired" });
      }
      return makeJsonResponse(200, { id: "u1", role: "public_user" });
    },
  });

  const user = await client.get("/users/me");
  assert.equal(user.role, "public_user");
  assert.equal(refreshCount, 1);
  assert.equal(signOutCount, 0);
  assert.deepEqual(authHeaders, ["Bearer stale-token", "Bearer fresh-token"]);
});

test("401 clears session and triggers login redirect when refresh fails or retry returns 401", async () => {
  let signOutCount = 0;
  let redirectCount = 0;

  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "stale-token",
    refreshSession: async () => null,
    signOut: async () => { signOutCount += 1; },
    onUnauthorized: () => { redirectCount += 1; },
    fetchImpl: async () => makeJsonResponse(401, { detail: "Authentication failed" }),
  });

  await assert.rejects(
    () => client.get("/users/me"),
    (err) => err instanceof ApiError && err.status === 401 && err.kind === "unauthorized"
  );
  assert.equal(signOutCount, 1);
  assert.equal(redirectCount, 1);
});

test("403 remains an authorization error and NEVER signs out or redirects", async () => {
  let signOutCount = 0;
  let redirectCount = 0;

  const client = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "valid-token",
    signOut: async () => { signOutCount += 1; },
    onUnauthorized: () => { redirectCount += 1; },
    fetchImpl: async () =>
      makeJsonResponse(403, { detail: "You do not have permission to access this vehicle" }),
  });

  await assert.rejects(
    () => client.get("/accidents/vehicle/abc"),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 403);
      assert.equal(err.kind, "forbidden");
      return true;
    }
  );
  assert.equal(signOutCount, 0);
  assert.equal(redirectCount, 0);
});

test("409 conflict and 422 Pydantic validation arrays parse cleanly into message and fieldErrors", async () => {
  const client409 = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "valid-token",
    fetchImpl: async () =>
      makeJsonResponse(409, { detail: "An active or pending access request already exists" }),
  });

  await assert.rejects(
    () => client409.post("/access-requests", { vehicle_id: "v1" }),
    (err) => err instanceof ApiError && err.status === 409 && err.kind === "conflict"
  );

  const client422 = createApiClient({
    getBaseUrl: () => "http://localhost:8000",
    getAccessToken: async () => "valid-token",
    fetchImpl: async () =>
      makeJsonResponse(422, {
        detail: [
          { loc: ["body", "nic"], msg: "Value error, NIC is invalid" },
          { loc: ["body", "phone"], msg: "String should have at most 20 characters" },
        ],
      }),
  });

  await assert.rejects(
    () => client422.post("/complete-profile", { nic: "" }),
    (err) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 422);
      assert.equal(err.kind, "validation");
      assert.equal(err.fieldErrors.nic, "Value error, NIC is invalid");
      assert.equal(err.fieldErrors.phone, "String should have at most 20 characters");
      assert.match(err.message, /nic: Value error/);
      return true;
    }
  );

  const parsedEmpty = parseApiError(null, 500);
  assert.equal(parsedEmpty.message, "Request failed with status 500");
});

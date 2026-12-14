import { registerHooks } from "node:module";

const MOCK_CONFIG_SOURCE = `
export const SUPABASE_URL = "https://example.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test-anon-key";
export const API_BASE_URL = "http://localhost:8000";
`;

const MOCK_SUPABASE_SDK_SOURCE = `
export function createClient(url, key, options) {
  globalThis.__supabaseClientConfig = { url, key, options };
  const listeners = new Set();
  const state = globalThis.__mockSupabaseState || {
    session: { access_token: "initial-jwt", user: { id: "user-1", email: "user@example.com" } },
    refreshedSession: { access_token: "refreshed-jwt", user: { id: "user-1", email: "user@example.com" } },
    signInError: null,
    signUpError: null,
    updateError: null,
    refreshError: null,
    signOutError: null,
    calls: [],
  };
  globalThis.__mockSupabaseState = state;

  return {
    auth: {
      async signUp(args) {
        state.calls.push(["signUp", args]);
        return { data: { user: { id: "user-1", email: args.email }, session: state.session }, error: state.signUpError };
      },
      async signInWithPassword(args) {
        state.calls.push(["signInWithPassword", args]);
        return { data: { user: { id: "user-1", email: args.email }, session: state.session }, error: state.signInError };
      },
      async updateUser(args) {
        state.calls.push(["updateUser", args]);
        return { data: { user: { id: "user-1" } }, error: state.updateError };
      },
      async getSession() {
        state.calls.push(["getSession"]);
        return { data: { session: state.session }, error: null };
      },
      async refreshSession() {
        state.calls.push(["refreshSession"]);
        if (state.refreshError) return { data: { session: null }, error: state.refreshError };
        state.session = state.refreshedSession;
        return { data: { session: state.refreshedSession }, error: null };
      },
      async signOut() {
        state.calls.push(["signOut"]);
        state.session = null;
        return { error: state.signOutError };
      },
      onAuthStateChange(cb) {
        listeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe() {
                listeners.delete(cb);
              },
            },
          },
        };
      },
    },
  };
}
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "../config.js" || specifier.endsWith("/frontend/js/config.js")) {
      return { shortCircuit: true, url: "mock://config.js" };
    }
    if (specifier.startsWith("https://cdn.jsdelivr.net/npm/@supabase/supabase-js")) {
      return { shortCircuit: true, url: "mock://supabase-js.js" };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock://config.js") {
      return { shortCircuit: true, format: "module", source: MOCK_CONFIG_SOURCE };
    }
    if (url === "mock://supabase-js.js") {
      return { shortCircuit: true, format: "module", source: MOCK_SUPABASE_SDK_SOURCE };
    }
    return nextLoad(url, context);
  },
});

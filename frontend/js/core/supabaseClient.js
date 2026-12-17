/**
 * Supabase Authentication Client Wrapper
 * Handles sign up, sign in, password activation, session retrieval, token refresh, and sign out.
 * Never queries PostgreSQL tables directly (all app data goes through FastAPI).
 */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../config.js";

const PLACEHOLDER_URL = "your-project-id.supabase.co";
const PLACEHOLDER_KEY = "your-supabase-publishable-anon-key";

/**
 * Returns true when browser public config has non-placeholder Supabase values.
 */
export function isSupabaseConfigured(url = SUPABASE_URL, anonKey = SUPABASE_ANON_KEY) {
  return (
    typeof url === "string" &&
    url.startsWith("https://") &&
    !url.includes(PLACEHOLDER_URL) &&
    typeof anonKey === "string" &&
    anonKey.trim().length > 0 &&
    anonKey !== PLACEHOLDER_KEY
  );
}

/**
 * Maps Supabase Auth errors into safe, user-friendly messages without exposing tokens or secrets.
 */
export function getAuthErrorMessage(error) {
  const raw = String(error?.message || error?.error_description || "").trim();
  const lower = raw.toLowerCase();

  if (!raw) return "Authentication request failed. Please try again.";
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password. Please check your credentials and try again.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please confirm your email address before signing in.";
  }
  if (lower.includes("user already registered")) {
    return "An account with this email address already exists. Try signing in instead.";
  }
  if (lower.includes("password should be at least") || lower.includes("weak password")) {
    return "Please choose a stronger password that meets the minimum length requirement.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Too many authentication attempts. Please wait a moment and try again.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "Unable to reach the authentication service. Check your internet connection.";
  }
  if (lower.includes("auth session missing") || lower.includes("refresh_token")) {
    return "Your sign-in session is missing or has expired. Please sign in again.";
  }
  return raw;
}

/**
 * Builds an auth wrapper around a Supabase JS client instance (supports dependency injection for tests).
 */
export function createSupabaseAuth(client) {
  if (!client || !client.auth) {
    throw new Error("A valid Supabase client with .auth is required.");
  }

  return {
    client,

    async signUpWithEmail(email, password, { emailRedirectTo } = {}) {
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const signUpOptions = {
        email: normalizedEmail,
        password,
      };
      if (emailRedirectTo) signUpOptions.options = { emailRedirectTo };
      const { data, error } = await client.auth.signUp(signUpOptions);
      if (error) throw error;
      return data;
    },

    async signInWithEmail(email, password) {
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const { data, error } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error) throw error;
      return data;
    },

    async updateUserPassword(newPassword) {
      const { data, error } = await client.auth.updateUser({ password: newPassword });
      if (error) throw error;
      return data;
    },

    async getSession() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data?.session || null;
    },

    async refreshSession() {
      try {
        const { data, error } = await client.auth.refreshSession();
        if (error) return null;
        return data?.session || null;
      } catch {
        return null;
      }
    },

    async getAccessToken() {
      const session = await this.getSession();
      return session?.access_token || null;
    },

    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    },

    onAuthStateChange(callback) {
      if (typeof client.auth.onAuthStateChange !== "function") {
        return () => {};
      }
      const { data } = client.auth.onAuthStateChange((event, session) => {
        callback(event, session);
      });
      return () => {
        data?.subscription?.unsubscribe?.();
      };
    },
  };
}

// Initialize single reusable Supabase Auth client (Auth only; never query app tables directly)
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const defaultAuth = createSupabaseAuth(supabase);

export const signUpWithEmail = (email, password, options) => defaultAuth.signUpWithEmail(email, password, options);
export const signInWithEmail = (email, password) => defaultAuth.signInWithEmail(email, password);
export const updateUserPassword = (newPassword) => defaultAuth.updateUserPassword(newPassword);
export const getSession = () => defaultAuth.getSession();
export const refreshSession = () => defaultAuth.refreshSession();
export const getAccessToken = () => defaultAuth.getAccessToken();
export const signOut = () => defaultAuth.signOut();
export const onAuthStateChange = (callback) => defaultAuth.onAuthStateChange(callback);

/**
 * Supabase Authentication Client Wrapper
 * Handles sign up, sign in, password activation, session retrieval, and sign out.
 * Never queries PostgreSQL tables directly (all app data goes through FastAPI).
 */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../config.js";

// Initialize single reusable Supabase Auth client
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/**
 * Signs up a new public citizen using email and password only.
 * Profile fields (NIC, phone, address) are collected later on complete-profile.html.
 */
export async function signUpWithEmail(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

/**
 * Signs in any of the 7 user roles with email and password.
 */
export async function signInWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

/**
 * Updates the logged-in user's password (used on set-password.html for DMT invites).
 */
export async function updateUserPassword(newPassword) {
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
  return data;
}

/**
 * Returns the active Supabase session (automatically refreshes expired tokens).
 */
export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

/**
 * Returns the current JWT access token string, or null if logged out.
 */
export async function getAccessToken() {
  const session = await getSession();
  return session?.access_token || null;
}

/**
 * Signs the user out and clears local Supabase session storage.
 */
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
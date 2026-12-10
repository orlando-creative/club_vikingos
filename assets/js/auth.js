import { supabase } from "./supabase.js";
import { showToast } from "./utils.js";

export async function getSession() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function requireRole(requiredRoles) {
  if (!supabase) return false;
  const session = await getSession();
  if (!session) {
    window.location.href = "/login.html";
    return false;
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role,active")
    .eq("id", session.user.id)
    .single();
  if (!profile?.active || !requiredRoles.includes(profile.role)) {
    showToast("No tienes permisos para esta sección", "error");
    window.location.href = "/";
    return false;
  }
  return true;
}

export async function logout() {
  if (!supabase) return;
  await supabase.auth.signOut();
  window.location.href = "/index.html";
}

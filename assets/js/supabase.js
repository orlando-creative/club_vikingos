import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import "./config.js";

const { supabaseUrl, supabaseAnonKey } = window.CLUB_CONFIG;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn("Configure assets/js/config.js with your public Supabase publishable or anon credentials.");
}

export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

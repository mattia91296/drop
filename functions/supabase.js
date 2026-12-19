import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";

let client = null;
let loading = null;

export function supabaseReady() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSupabase() {
  if (!supabaseReady()) return Promise.resolve(null);
  if (client) return Promise.resolve(client);
  if (!loading) {
    loading = import("https://esm.sh/@supabase/supabase-js@2").then(({ createClient }) => {
      client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
      return client;
    });
  }
  return loading;
}

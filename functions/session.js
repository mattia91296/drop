import { getSupabase } from "./supabase.js";

const KEY = "drop_session";

export function getSession() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session?.email) return null;
    return session;
  } catch {
    return null;
  }
}

export function setSession(email) {
  localStorage.setItem(KEY, JSON.stringify({ email }));
}

export async function clearSession() {
  localStorage.removeItem(KEY);
  const supabase = await getSupabase();
  if (supabase) await supabase.auth.signOut();
}

export async function requireSession() {
  const supabase = await getSupabase();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const email = data.session?.user?.email;
    if (!email) {
      localStorage.removeItem(KEY);
      sendToLogin();
      return null;
    }
    setSession(email);
    return { email };
  }

  const session = getSession();
  if (!session) {
    sendToLogin();
    return null;
  }
  return session;
}

function sendToLogin() {
  const file = window.location.pathname.split("/").pop() || "home.html";
  const next = `${file}${window.location.search}`;
  window.location.replace(`./login.html?next=${encodeURIComponent(next)}`);
}

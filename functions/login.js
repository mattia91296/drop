import { getSession, setSession } from "./session.js";
import { getSupabase } from "./supabase.js";

function destination() {
  const next = new URLSearchParams(window.location.search).get("next") || "";
  if (/^(album|home|puntine)\.html(\?[A-Za-z0-9_&=%.-]*)?$/.test(next)) return `./${next}`;
  return "./home.html";
}

const supabase = await getSupabase();

if (supabase) {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user?.email) {
    setSession(data.session.user.email);
    window.location.replace(destination());
  }
} else if (getSession()) {
  window.location.replace(destination());
}

const form = document.getElementById("loginForm");
const emailEl = document.getElementById("email");
const passwordEl = document.getElementById("password");
const problemEl = document.getElementById("problem");
const button = document.getElementById("loginBtn");

function showProblem(text) {
  problemEl.hidden = !text;
  problemEl.textContent = text || "";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = emailEl.value.trim();
  const password = passwordEl.value;

  if (!email.includes("@") || !email.includes(".")) {
    showProblem("Scrivi un'email valida.");
    emailEl.focus();
    return;
  }
  if (password.length < 4) {
    showProblem("La password è troppo corta.");
    passwordEl.focus();
    return;
  }

  button.disabled = true;
  if (supabase) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      button.disabled = false;
      showProblem("Email o password non tornano.");
      passwordEl.focus();
      return;
    }
  }
  setSession(email);
  window.location.href = destination();
});

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm";

const cfg = window.__SUPABASE_CONFIG__;
const errorEl = document.getElementById("auth-error");
const formEl = document.getElementById("auth-form");

if (!cfg?.url || !cfg?.anonKey) {
  if (errorEl) {
    errorEl.textContent =
      "Missing Supabase configuration. Set SUPABASE_URL and SUPABASE_ANON_KEY on the server.";
  }
  formEl?.addEventListener("submit", (e) => e.preventDefault());
} else {
  const supabase = createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const page = document.body.dataset.authPage;

  async function redirectIfSession() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user) {
      window.location.href = "/";
    }
  }

  await redirectIfSession();

  formEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = "";
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    if (!email || !password) {
      if (errorEl) errorEl.textContent = "Enter email and password.";
      return;
    }

    try {
      if (page === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.href = "/";
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/` },
        });
        if (error) throw error;
        if (data.session) {
          window.location.href = "/";
        } else {
          if (errorEl) {
            errorEl.textContent =
              "Check your email to confirm your account, then sign in.";
          }
        }
      }
    } catch (err) {
      if (errorEl) errorEl.textContent = err.message || String(err);
    }
  });
}

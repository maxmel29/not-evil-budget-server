(() => {
  const $ = (id) => document.getElementById(id);
  const known = (l) => l === "en" || l in window.LANGS;
  let lang = [...navigator.languages].map((l) => l.slice(0, 2)).find(known) || "en";
  try {
    const saved = localStorage.getItem("budget-lang");
    if (known(saved)) lang = saved;
  } catch {
    /* no browser storage: keep the browser language */
  }
  const tr = (key) => window.LANGS[lang]?.[key] ?? key;
  const UNREACHABLE = "The server cannot be reached. Check your connection to your home network or VPN.";
  const ERRORS = {
    400: "The password needs at least 8 characters.",
    401: "The password is wrong.",
    409: "A password has already been set. Please reopen the page.",
    429: "Too many attempts. Wait a minute.",
  };
  let first = false;
  document.documentElement.lang = lang;
  $("intro").textContent = tr("One moment …");
  $("label1").textContent = tr("Password");
  $("label2").textContent = tr("Repeat password");

  fetch("/api/status", { cache: "no-store" })
    .then((r) => r.json())
    .then((s) => {
      first = !s.configured;
      $("intro").textContent = tr(first ? "Choose your password now, at least 8 characters." : "Sign in with your password.");
      $("go").textContent = tr(first ? "Set password" : "Sign in");
      $("row1").hidden = $("go").hidden = false;
      $("row2").hidden = !first;
      if (first) $("pw1").autocomplete = "new-password";
      $("pw1").focus();
    })
    .catch(() => {
      $("intro").textContent = tr(UNREACHABLE);
    });

  $("form").onsubmit = async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    if (first && $("pw1").value !== $("pw2").value) {
      $("error").textContent = tr("The two entries do not match.");
      return;
    }
    $("go").disabled = true;
    try {
      const r = await fetch(first ? "/api/setup" : "/api/login", {
        method: "POST",
        headers: { "X-Budget-App": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ password: $("pw1").value }),
      });
      if (r.ok) {
        location.replace("/");
        return;
      }
      $("error").textContent = tr(ERRORS[r.status] || "That did not work. Please try again.");
    } catch {
      $("error").textContent = tr(UNREACHABLE);
    }
    $("go").disabled = false;
  };
})();

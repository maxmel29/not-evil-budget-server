import { preferredLang, setLocale, t, tr } from "./i18n.js";
import { $ } from "./util.js";

const ERRORS = {
  400: "The password needs at least 8 characters.",
  401: "The password is wrong.",
  409: "A password has already been set. Please reopen the page.",
  429: "Too many attempts. Wait a minute.",
};
const form = $("login");
const { password, repeat } = form.elements;

await setLocale(preferredLang);
const { configured } = await (await fetch("/api/status")).json();
form.hidden = false;
repeat.parentNode.hidden = configured;
repeat.required = !configured;
password.autocomplete = configured ? "current-password" : "new-password";
$("intro").textContent = configured ? t`Sign in with your password.` : t`Choose your password now, at least 8 characters.`;
form.querySelector("button").textContent = configured ? t`Sign in` : t`Set password`;
password.focus();

// In the Android app, a forgotten password must not block the way to the data on the phone.
$("disconnect").hidden = !window.nativeApp;
$("disconnect").onclick = () => nativeApp.disconnect();

form.onsubmit = async (e) => {
  e.preventDefault();
  if (!configured && password.value !== repeat.value) {
    $("error").textContent = t`The two entries do not match.`;
    return;
  }
  try {
    const res = await fetch(configured ? "/api/login" : "/api/setup", {
      method: "POST",
      headers: { "X-Budget-App": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ password: password.value }),
    });
    if (res.ok) location.replace("/");
    else $("error").textContent = tr(ERRORS[res.status] ?? "That did not work. Please try again.");
  } catch {
    $("error").textContent = t`The server cannot be reached. Check your connection to your home network or VPN.`;
  }
};

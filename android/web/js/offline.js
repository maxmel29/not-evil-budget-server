// Shown by the Android app instead of the server's page.
/* global nativeApp */
import { preferredLang, setLocale } from "./i18n.js";
import { $ } from "./util.js";

await setLocale(preferredLang);
$("address").textContent = nativeApp.server();
$("retry").onclick = () => nativeApp.retry();
$("disconnect").onclick = () => nativeApp.disconnect();

// Starts the web app without a server.
import { preferredLang, setLocale } from "./i18n.js";
import { $ } from "./util.js";

// Only some browsers have navigator.standalone. They delete the data of a tab after 7 days without use,
// and the app on the home screen cannot see it. So nothing is entered in the tab.
const inTab = navigator.standalone === false && !matchMedia("(display-mode: standalone)").matches;

if (inTab) {
  await setLocale(preferredLang);
  document.querySelector("nav").hidden = true;
  document.querySelector("main").hidden = true;
  $("install").hidden = false;
} else {
  navigator.serviceWorker?.register("sw.js").catch(console.warn);
  navigator.storage?.persist?.();
  await import("./app.js");
}

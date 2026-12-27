// Lets the Android app switch between its own data and a server. The app also checks for this file to recognize a server.
import { t } from "./i18n.js";
import { ask, onSubmit, toast } from "./ui.js";
import { $ } from "./util.js";

const inApp = Boolean(window.nativeApp);
const onPhone = document.documentElement.classList.contains("phone");

$("connection").hidden = !inApp && !onPhone;
$("connect").hidden = !(inApp && onPhone);
$("connect-web").hidden = inApp || !onPhone;
$("connected").hidden = !inApp || onPhone;

export function renderConnection() {
  $("connected").firstElementChild.textContent = t`Connected to ${location.host}. The data is on the server.`;
}

// "192.168.1.20" becomes "http://192.168.1.20:8344".
export function serverAddress(input) {
  const text = input.trim();
  const full = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  if (/\s/.test(text) || !URL.canParse(full)) return null;
  const url = new URL(full);
  if (url.username || !/^[\w.-]+$|^\[[\da-f:.]+\]$/i.test(url.hostname)) return null;
  if (url.protocol === "http:" && !/^http:\/\/[^/?#]*:\d+(?:[/?#]|$)/i.test(full)) url.port = "8344";
  return url.origin;
}

onSubmit($("connect"), async () => {
  const address = serverAddress($("connect").elements.address.value);
  if (!address) return toast(t`That is not an address. Example: 192.168.1.20:8344`);
  const hint = [
    t`The app then shows the data on the server. The data on this phone stays here, nothing is copied or merged. To take it along, back it up first and restore it on the server.`,
  ];
  if (address.startsWith("http:")) hint.push(t`The connection is not encrypted. Use it only in your own network or over a VPN.`);
  if (!(await ask(t`Connect to ${address}?`, hint.join(" "), t`Yes, connect`))) return;
  // On success the app starts again with the page of the server.
  await new Promise((failed) => {
    window.connectFailed = failed;
    nativeApp.connect(address);
  });
  toast(t`No budget server with version 1.1.0 or later answers there. Check the address and your connection to your home network or VPN.`);
});

$("connected").lastElementChild.onclick = async () => {
  const hint = t`The data on the server stays there. The app shows the data on this phone again.`;
  if (await ask(t`Use only this phone?`, hint, t`Yes, switch`)) nativeApp.disconnect();
};

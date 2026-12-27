import { esc, toDate } from "./util.js";

const LOCALES = { de: "de-AT", en: "en-GB", es: "es-ES", fr: "fr-FR", it: "it-IT", pt: "pt-PT" };
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "PLN", "CZK", "HUF", "SEK", "NOK", "DKK", "TRY"];

export const isLang = (name) => Object.hasOwn(LOCALES, name);

export let lang = "en";
export let currency = "EUR";
let texts = {};

export const tr = (text) => texts[text] ?? text;
// t`${n} entries` looks up "{0} entries".
export const t = (parts, ...values) =>
  tr(parts.reduce((key, part, i) => `${key}{${i - 1}}${part}`)).replace(/\{(\d)\}/g, (_, i) => values[i]);

const saved = localStorage.getItem("budget-lang");
export const preferredLang = LOCALES[saved] ? saved : (navigator.languages.map((l) => l.slice(0, 2)).find((l) => LOCALES[l]) ?? "en");

export async function setLocale(newLang, newCurrency = currency) {
  texts = newLang === "en" ? {} : await (await fetch(`lang/${newLang}.json`)).json();
  lang = newLang;
  currency = newCurrency;
  localStorage.setItem("budget-lang", lang);
  document.documentElement.lang = lang;
  translatePage();
}

let nodes;
function translatePage() {
  nodes ??= collectNodes();
  for (const [node, text] of nodes) node.nodeValue = text.replace(text.trim(), tr(text.trim()));
}
function collectNodes() {
  const found = document.evaluate(
    "//body//text()[normalize-space() and not(ancestor::script)] | //body//@placeholder | //body//@aria-label",
    document,
    null,
    XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
  );
  return Array.from({ length: found.snapshotLength }, (_, i) => {
    const node = found.snapshotItem(i);
    return [node, node.nodeValue.replace(/\n\s+/g, " ")];
  });
}

export const money = (n, digits = 2) =>
  new Intl.NumberFormat(lang === "de" ? "de-DE" : LOCALES[lang], {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n || 0);
export const euros = (n) => money(n, 0);
export function amountInput(n) {
  const text = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return lang === "en" ? text : text.replace(".", ",");
}
export const currencyOptions = () => {
  const names = new Intl.DisplayNames(LOCALES[lang], { type: "currency" });
  return CURRENCIES.map((c) => `<option value="${c}">${c} – ${esc(names.of(c))}</option>`).join("");
};

export const formatDate = (iso, options) => toDate(iso).toLocaleDateString(LOCALES[lang], options);
export const dayLabel = (iso) => formatDate(iso, { weekday: "short", day: "numeric", month: "short" });
export const monthLabel = (month) => formatDate(month, { month: "long", year: "numeric" });
export const monthName = (month) => formatDate(month, { month: "long" });

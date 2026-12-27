export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const sum = (list, value = (x) => x) => list.reduce((total, x) => total + value(x), 0);
export const cents = (n) => Math.round(n * 100) / 100;
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const hasIban = (s) => /\b[A-Z]{2}\d{2}(\s?[A-Z0-9]{4}){3,}/i.test(s);

// The last dot or comma is the decimal separator if at most two digits follow: 1.234,50 and 1,234.50 both work.
export function parseAmount(input) {
  if (input.includes("-")) return NaN;
  // Something else between two digits, such as 10+5, is not one number.
  if (/\d\D*[^\d\s.,'’]\D*\d/.test(input)) return NaN;
  const s = input.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return NaN;
  const [, whole, decimals = ""] = s.match(/^(.*?)(?:[.,](\d{0,2}))?$/);
  const n = cents(Number(`${whole.replace(/[.,]/g, "")}.${decimals}`));
  return n < 1e6 ? n : NaN;
}

const pad = (n) => String(n).padStart(2, "0");
export const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function toDate(iso) {
  const [year, month, day = 1] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}
export const today = () => toIso(new Date());
export const thisMonth = () => today().slice(0, 7);
export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
export function addMonths(month, n) {
  const d = toDate(month);
  d.setMonth(d.getMonth() + n);
  return toIso(d).slice(0, 7);
}
export function daysIn(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
export function monthRange(from, to) {
  const months = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) months.push(m);
  return months;
}
export const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
export function isoWeek(date) {
  const thursday = addDays(monday(date), 3);
  const first = addDays(monday(new Date(thursday.getFullYear(), 0, 4)), 3);
  return 1 + Math.round((thursday - first) / 6048e5);
}

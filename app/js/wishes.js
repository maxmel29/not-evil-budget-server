import { t, money } from "./i18n.js";
import { state, save, saveSettings, remove } from "./store.js";
import { drawRows, once, onSubmit, rejectIban, toast } from "./ui.js";
import { $, esc, newId, parseAmount, sum, today } from "./util.js";
import { categoryName, leftIn } from "./budget.js";

const HOUR = 36e5;
const WAIT = 48 * HOUR;
const wishes = () => state.settings.wishes ?? [];

export function renderWishes() {
  const open = wishes().filter((w) => !w.answer);
  const due = open.filter((w) => Date.now() - w.created >= WAIT);
  const waiting = open.filter((w) => !due.includes(w));
  const skipped = wishes().filter((w) => w.answer === "no");
  const online = leftIn("shopping");

  $("wishes-due").hidden = !due.length;
  $("wishes-due").lastElementChild.innerHTML = due
    .map((w) => {
      const left = online - w.amount;
      const text =
        left < 0 ? t`The online budget would then be ${money(-left)} over.` : t`That leaves ${money(left)} in the online budget.`;
      return wishRow(w, `. ${text}`, `<button data-buy="${esc(w.id)}">${t`Buy`}</button>`);
    })
    .join("");
  const rows = waiting.map((w) => wishRow(w, `, ${t`wait ${Math.max(1, Math.ceil((WAIT - Date.now() + w.created) / HOUR))} h`}`, ""));
  drawRows($("wishes-waiting"), rows.join(""));
  $("wishes-skipped").hidden = !skipped.length;
  $("wishes-skipped").textContent = t`Said no: ${skipped.length}×. ${money(sum(skipped, (w) => w.amount))} not spent.`;
}

const wishRow = (w, text, buttons) =>
  `<div class="item"><span>${esc(w.name)}<small><span class="num">${money(w.amount)}</span>${text}</small></span>${buttons}<button data-skip="${esc(w.id)}">${t`Skip it`}</button></div>`;

const answer = (id, value) => saveSettings({ wishes: wishes().map((w) => (w.id === id ? { ...w, answer: value } : w)) });

const form = $("wish-form");
onSubmit(form, async () => {
  const name = form.elements.name.value.trim();
  const amount = parseAmount(form.elements.amount.value);
  if (!name || !(amount > 0)) return toast(t`Enter a name and an amount, e.g. 19.90`);
  if (rejectIban(name)) return;
  const before = wishes();
  if (await saveSettings({ wishes: [...before, { id: newId(), name, amount, created: Date.now() }] })) {
    form.reset();
    toast(t`“${name}” noted. You decide in 48 hours.`, [t`Undo`, () => saveSettings({ wishes: before })]);
  }
});

$("wishes-due").onclick = $("wishes-waiting").onclick = once(async (e) => {
  const { buy, skip } = e.target.dataset;
  const wish = wishes().find((w) => w.id === (buy || skip));
  if (!wish) return;
  if (skip) {
    if (await answer(skip, "no")) toast(t`${money(wish.amount)} not spent.`, [t`Undo`, () => answer(skip)]);
    return;
  }
  const { id } = wish;
  const entry = { date: today(), amount: wish.amount, category: "shopping", what: wish.name, created: Date.now() };
  if (!(await save("expenses", id, entry)) || !(await answer(buy, "yes"))) return;
  toast(t`${money(wish.amount)} added to ${categoryName("shopping")}`, [
    t`Undo`,
    async () => (await remove("expenses", id)) && answer(buy),
  ]);
});

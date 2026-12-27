import { t, money, euros, monthName } from "./i18n.js";
import { state, saveSettings } from "./store.js";
import { once, toast } from "./ui.js";
import { $, addMonths } from "./util.js";
import { inMonth, monthToClose, plannedSaving, restOf } from "./budget.js";

export function renderClosing() {
  const month = monthToClose();
  $("closing").hidden = !month;
  if (!month) return;
  const rest = restOf(month);
  const next = monthName(addMonths(month, 1));
  const planned = plannedSaving(month);
  const [carry, save] = $("closing").querySelectorAll("button");
  $("closing-title").textContent =
    rest < 0 ? t`${monthName(month)}: ${money(-rest)} over budget` : t`${monthName(month)}: ${money(rest)} left`;
  $("closing-text").textContent = [
    inMonth(state.expenses, month).length ? "" : t`Nothing was entered this month.`,
    rest < 0 ? t`How do you want to settle it?` : t`What do you want to do with it?`,
  ].join(" ");
  carry.textContent = rest < 0 ? t`Take the minus into ${next}` : t`Take it into ${next}`;
  save.textContent = rest < 0 ? t`Cover it from savings` : t`Move it to savings`;
  $("closing-planned").parentNode.hidden = !planned;
  $("closing-planned").nextElementSibling.textContent = t`The planned ${euros(planned)} also went into savings`;
}

$("closing").onclick = once(async (e) => {
  const rest = e.target.value;
  if (e.target.tagName !== "BUTTON") return;
  const closed = state.settings.closed;
  const month = monthToClose();
  if (await saveSettings({ closed: { ...closed, [month]: { rest, planned: $("closing-planned").checked } } }))
    toast({ carry: t`Carried over`, save: t`Emergency fund updated`, none: t`Saved` }[rest], [
      t`Undo`,
      () => saveSettings({ closed: closed ?? null }),
    ]);
  // The next month may appear under the finger. once() ignores the second tap of a double tap until this is over.
  await new Promise((done) => setTimeout(done, 400));
});

export async function reopenMonth(month) {
  const { [month]: _, ...closed } = state.settings.closed;
  if (!(await saveSettings({ closed }))) return;
  location.hash = "add";
  toast(t`You can decide again on the first page.`);
}

// Appended to messages when a change touches a month that is already closed.
export function closingNote(...dates) {
  const closed = state.settings.closed ?? {};
  const month = dates
    .map((d) => d.slice(0, 7))
    .filter((m) => closed[m])
    .sort()[0];
  if (!month) return "";
  let last = month;
  while (closed[last]?.rest === "carry") last = addMonths(last, 1);
  const note = `. ${t`The ${monthName(month)} closing has been recalculated.`}`;
  return closed[last]?.rest === "save" ? `${note} ${t`Adjust the amount in your savings account too.`}` : note;
}

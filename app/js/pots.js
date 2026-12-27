import { t, money, monthLabel } from "./i18n.js";
import { bar, tone } from "./ui.js";
import { esc, thisMonth, today } from "./util.js";
import { findPot, potRate, potStatus } from "./budget.js";

export function potSummary(pot, until = today()) {
  const { limit, spent, left } = potStatus(pot, until);
  if (pot.kind === "yearly")
    return left < 0
      ? t`${money(spent)} of ${money(limit)} spent, ${money(-left)} over`
      : t`${money(spent)} of ${money(limit)} spent, ${money(left)} left`;

  const parts = [left < 0 ? t`${money(-left)} more spent than saved` : t`${money(left)} of ${money(limit)} saved`];
  if (pot.due) parts.push(t`needed by ${monthLabel(pot.due)}`);
  if (until !== today()) return parts.join(", ");
  if (left >= limit) return `${parts.join(", ")}. ${t`Goal reached.`}`;
  if (pot.due > thisMonth()) return `${parts.join(", ")}. ${t`Put aside ${money(potRate(pot))} a month.`}`;
  return `${parts.join(", ")}. ${t`${money(limit - left)} still missing.`}`;
}

export function potBar(pot, until) {
  const { limit, spent, left } = potStatus(pot, until);
  return pot.kind === "yearly" ? bar(spent / limit, tone(spent, limit)) : bar(left / limit, left < 0 ? "down" : "");
}

export function potChoice(pot, amount) {
  const { left } = potStatus(pot);
  const text = left < 0 ? t`${money(-left)} over` : pot.kind === "goal" ? t`${money(left)} saved up` : t`${money(left)} left`;
  return `<button class="target" value="${esc(pot.id)}"><span>${esc(pot.name)}</span><b class="num ${left < amount ? "down" : ""}">${text}</b></button>`;
}

export function potText(id, date = today()) {
  const until = date.slice(0, 4) < today().slice(0, 4) ? `${date.slice(0, 4)}-12-31` : today();
  const { name } = findPot(id);
  const { left } = potStatus(findPot(id), until);
  return left < 0 ? t`“${name}” is ${money(-left)} over!` : t`“${name}”: ${money(left)} left.`;
}

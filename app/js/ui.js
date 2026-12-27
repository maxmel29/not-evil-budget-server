import { t, tr } from "./i18n.js";
import { $, esc, hasIban } from "./util.js";

let toastTimer;
export function toast(text, ...actions) {
  const box = $("toast");
  box.textContent = text;
  for (const [label, onclick] of actions) {
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = () => {
      box.hidden = true;
      onclick();
    };
    box.append(button);
  }
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), actions.length ? 9000 : 4500);
}

// Draws a list again. On a PC, one or two rows fade in or out. More than that is another view, which just appears.
export function drawRows(box, html) {
  const old = [...box.children];
  box.innerHTML = html;
  const rows = [...box.children];
  const missing = (from, list) => {
    const texts = new Set(list.map((row) => row.textContent));
    const found = from.filter((row) => !texts.has(row.textContent));
    return found.length <= 2 ? found : [];
  };
  for (const row of missing(rows, old)) row.classList.add("new");
  for (const row of missing(old, rows)) {
    row.className += " gone";
    row.inert = true;
    box.insertBefore(row, box.children[old.indexOf(row)] ?? null);
    row.onanimationend = () => row.remove();
    if (!row.getAnimations().length) row.remove();
  }
}

// Resolves with the value of the pressed button, or "" on Escape.
export const openDialog = (dialog) =>
  new Promise((done) => {
    dialog.returnValue = "";
    dialog.onclose = () => done(dialog.returnValue);
    dialog.showModal();
  });

export async function ask(question, hint, yes, danger = false) {
  $("ask-title").textContent = question;
  $("ask-hint").textContent = hint;
  $("ask-yes").textContent = yes;
  $("ask-yes").className = danger ? "danger" : "primary";
  return (await openDialog($("ask"))) === "yes";
}
export const confirmDelete = (name, hint = t`You can still undo it right after.`) =>
  ask(t`Really delete ${name}?`, hint, t`Yes, delete`, true);

export function once(fn) {
  let busy = false;
  return async (e) => {
    if (busy) return;
    busy = true;
    try {
      await fn(e);
    } finally {
      busy = false;
    }
  };
}

export function onSubmit(form, fn) {
  const run = once(fn);
  form.onsubmit = (e) => {
    e.preventDefault();
    run();
  };
}

export function rejectIban(text) {
  if (!hasIban(text)) return false;
  toast(t`Bank details do not belong here.`);
  return true;
}

export const tone = (spent, budget) => (spent > budget + 0.004 ? "down" : !budget ? "" : spent >= budget * 0.8 ? "warn" : "up");
export const bar = (share, cls = "") => `<span class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, share * 100))}%"></i></span>`;
export const options = (list, selected) =>
  list.map(([value, label]) => `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${label}</option>`).join("");

// A form that adds entries and also changes existing ones. The reset button cancels.
export function editForm(id, onsave) {
  const form = $(id);
  const [title, submit, cancel] = ["h4", ".primary", "[type=reset]"].map((s) => form.querySelector(s));
  const heading = title.textContent;
  const label = submit.textContent;
  const editor = {
    form,
    fields: form.elements,
    item: null,
    edit(item, name) {
      form.reset();
      editor.item = item;
      title.textContent = t`Change ${name}`;
      submit.textContent = t`Save`;
      cancel.hidden = false;
      form.hidden = false;
      form.scrollIntoView({ block: "center" });
    },
    translate() {
      if (editor.item) return;
      title.textContent = tr(heading);
      submit.textContent = tr(label);
    },
  };
  form.addEventListener("reset", () => {
    editor.item = null;
    cancel.hidden = true;
    editor.translate();
  });
  onSubmit(form, async () => {
    if (await onsave(editor.fields, editor.item)) form.reset();
  });
  return editor;
}

import { sparkline } from "./charts.js";
import { fill, h } from "./dom.js";
import { icon } from "./icons.js";

export const TONES = {
  green: "#34d399",
  orange: "#f5a524",
  accent: "#7aa7ff",
  rose: "#fb5875",
  sky: "#5ee6ff",
  white: "#eaf2ff",
};

export const KINDS = {
  command: { label: "Commandes", icon: "send", tone: TONES.accent },
  play: { label: "Lecture", icon: "music", tone: TONES.green },
  voice: { label: "Vocal", icon: "mic", tone: TONES.sky },
  warn: { label: "Avertissements", icon: "alert", tone: TONES.orange },
  error: { label: "Erreurs", icon: "ban", tone: TONES.rose },
  info: { label: "Infos", icon: "info", tone: "#94a3bd" },
};

export function chip(text, tone = "") {
  return h("span", { class: `chip ${tone}`.trim(), text });
}

export function card({ title, sub = null, tone = null, tools = null, className = "" }, ...body) {
  const subLine = h("div", { class: "card-sub" });
  if (sub) fill(subLine, sub);
  const head = title ? h("div", { class: "card-head" },
    h("div", { class: "grow" }, h("div", { class: "card-title", text: title }), subLine),
    tools) : null;
  const element = h("section", { class: `card ${className}`.trim(), vars: tone ? { "--tone": tone } : null }, head, ...body);
  return { element, subLine };
}

export function emptyState(iconName, text) {
  return h("div", { class: "empty" }, icon(iconName, 30), h("div", { text }));
}

export function statCard({ title, sub, tone, iconName }) {
  const value = h("div", { class: "stat-value", text: "—" });
  const deltaLine = h("div", { class: "stat-delta" });
  const sparkHolder = h("div");
  const meter = h("span");
  const meterBox = h("div", { class: "meter", hidden: true }, meter);
  const { element } = card({ title, sub, tone, className: "stat", tools: iconName ? h("span", { class: "stat-icon" }, icon(iconName, 19)) : null },
    value, deltaLine, meterBox, sparkHolder);
  let lastSpark = "";
  return {
    element,
    set({ text, suffix = null, delta = null, note = "", spark = null, sparkFloor = 1, ratio = null }) {
      fill(value, text, suffix ? h("small", { text: suffix }) : null);
      fill(deltaLine, delta ? h("b", { class: delta.tone, text: delta.text }) : null, note);
      if (ratio === null) meterBox.hidden = true;
      else {
        meterBox.hidden = false;
        meter.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
      }
      const signature = spark ? `${sparkFloor}:${spark.join(",")}` : "";
      if (signature !== lastSpark) {
        lastSpark = signature;
        fill(sparkHolder, spark && spark.length > 1 ? sparkline(spark, tone, { floor: sparkFloor }) : null);
      }
    },
  };
}

export function actionButton({ label, iconName = null, className = "", confirm = null, run }) {
  const text = h("span", { text: label });
  const button = h("button", { type: "button", class: `button ${className}`.trim() }, iconName ? icon(iconName, 17) : null, text);
  let armed = null;
  const disarm = () => {
    clearTimeout(armed);
    armed = null;
    button.classList.remove("arming");
    text.textContent = label;
  };
  button.addEventListener("click", async () => {
    if (button.classList.contains("busy")) return;
    if (confirm && !armed) {
      button.classList.add("arming");
      text.textContent = confirm;
      armed = setTimeout(disarm, 5_000);
      return;
    }
    disarm();
    button.classList.add("busy");
    try {
      await run();
    } finally {
      button.classList.remove("busy");
    }
  });
  return button;
}

export function tabs(items, onChange) {
  const buttons = new Map();
  let active = items[0]?.id ?? null;
  const element = h("div", { class: "tabs", role: "tablist" });
  for (const item of items) {
    const count = h("span", { class: "count" });
    const button = h("button", { type: "button", role: "tab", onclick: () => select(item.id) }, item.label, count);
    buttons.set(item.id, { button, count });
    element.append(button);
  }
  function select(id) {
    active = id;
    for (const [key, { button }] of buttons) {
      button.classList.toggle("on", key === id);
      button.setAttribute("aria-selected", String(key === id));
    }
    onChange(id);
  }
  return {
    element,
    get active() {
      return active;
    },
    select,
    counts(values) {
      for (const [key, { count }] of buttons) count.textContent = values[key] === undefined ? "" : String(values[key]);
    },
  };
}

export function segmented(options, initial, onChange) {
  const element = h("div", { class: "segmented", role: "group" });
  const buttons = options.map(([value, label]) => {
    const button = h("button", { type: "button", text: label, class: value === initial ? "on" : "", onclick: () => {
      for (const other of buttons) other.classList.toggle("on", other === button);
      onChange(value);
    } });
    return button;
  });
  element.append(...buttons);
  return element;
}

export function rows(container, list, build, emptyIcon, emptyText) {
  if (!list.length) return fill(container, emptyState(emptyIcon, emptyText));
  return fill(container, list.map(build));
}

export function signature(value) {
  return JSON.stringify(value);
}

import { fill, h } from "./dom.js";
import { icon } from "./icons.js";

const SNOWFLAKE = /^\d{15,21}$/;

function mediaUrl(id) {
  return `/api/media/${encodeURIComponent(id)}`;
}

export function imageUrl(option, currentTheme) {
  if (option.image) return mediaUrl(option.image);
  if (!option.preview || option.preview === "nfo") return null;
  const theme = option.preview === "theme:current" ? currentTheme() : option.preview.slice(6);
  return `/api/preview/theme/${encodeURIComponent(theme)}`;
}

function picture(url, { cover = false, iconName = "chart" } = {}) {
  const placeholder = icon(iconName, 26);
  const box = h("div", { class: `option-media${cover ? " cover" : ""}` }, placeholder);
  if (!url) return box;
  const image = h("img", { alt: "", decoding: "async", loading: "lazy", class: "pending" });
  image.addEventListener("load", () => {
    box.classList.add("ready");
    image.classList.remove("pending");
    placeholder.remove();
  }, { once: true });
  image.addEventListener("error", () => {
    box.classList.add("ready");
    image.remove();
    placeholder.replaceWith(icon("alert", 22));
  }, { once: true });
  image.src = url;
  box.append(image);
  return box;
}

let nfoText = null;
function nfoPreview() {
  const box = h("div", { class: "option-media" });
  const show = (text) => {
    box.classList.add("ready");
    fill(box, h("pre", { class: "nfo", text }));
  };
  if (nfoText !== null) show(nfoText);
  else {
    fetch("/api/preview/nfo", { credentials: "same-origin" })
      .then((response) => response.json())
      .then((result) => {
        nfoText = result.ok ? result.text : "";
        show(nfoText);
      })
      .catch(() => show(""));
  }
  return box;
}

function switchControl(field, onChange) {
  const label = h("span", { class: "switch-label" });
  const button = h("button", { type: "button", class: "switch", role: "switch", "aria-label": field.label });
  let value = false;
  button.addEventListener("click", () => {
    value = !value;
    paint();
    onChange(value);
  });
  const paint = () => {
    button.setAttribute("aria-checked", String(value));
    label.textContent = value ? "Oui" : "Non";
  };
  return {
    element: h("div", { class: "setting-control" }, label, button),
    set(next) {
      value = Boolean(next);
      paint();
    },
  };
}

function numberControl(field, onChange) {
  const input = h("input", { class: "field", type: "number", inputmode: "numeric", min: field.min, max: field.max, step: 1, "aria-label": field.label });
  const slider = field.slider ? h("input", { class: "range", type: "range", min: field.min, max: field.max, step: 1, "aria-label": field.label }) : null;
  const paintSlider = (value) => {
    if (!slider) return;
    slider.value = String(value);
    slider.style.setProperty("--fill", `${((Number(slider.value) - field.min) / (field.max - field.min)) * 100}%`);
  };
  input.placeholder = field.default === null ? field.defaultLabel ?? "auto" : String(field.default);
  input.addEventListener("input", () => {
    const text = input.value.trim();
    if (!text) {
      paintSlider(field.default ?? field.min);
      onChange(null);
      return;
    }
    const number = Number(text);
    paintSlider(Number.isFinite(number) ? number : field.min);
    onChange(Number.isFinite(number) ? number : text);
  });
  slider?.addEventListener("input", () => {
    input.value = slider.value;
    paintSlider(slider.value);
    onChange(Number(slider.value));
  });
  return {
    element: h("div", { class: "setting-control" }, h("div", { class: "number" }, slider, input, field.unit ? h("span", { class: "unit", text: field.unit }) : null)),
    set(next, defined) {
      if (document.activeElement === input) return;
      input.value = defined && next !== null && next !== undefined ? String(next) : "";
      paintSlider(next ?? field.default ?? field.min);
    },
  };
}

function textControl(field, onChange) {
  const input = h("input", { class: "field text-field", type: "text", autocomplete: "off", spellcheck: "false", placeholder: field.placeholder ?? "", "aria-label": field.label, maxlength: 400 });
  input.addEventListener("input", () => onChange(input.value.trim() ? input.value.trim() : null));
  return {
    element: h("div", { class: "setting-control" }, input),
    set(next, defined) {
      if (document.activeElement === input) return;
      input.value = defined ? String(next ?? "") : "";
    },
  };
}

function segmentedControl(field, onChange) {
  let value = null;
  const buttons = field.options.map((option) => {
    const button = h("button", { type: "button" }, option.tone ? h("span", { class: "tone", vars: { "--tone": option.tone } }) : null, option.label);
    button.addEventListener("click", () => {
      value = option.value;
      paint();
      onChange(value);
    });
    return [option.value, button];
  });
  const paint = () => {
    for (const [optionValue, button] of buttons) button.classList.toggle("on", optionValue === value);
  };
  return {
    element: h("div", { class: "setting-control" }, h("div", { class: "segmented wrap" }, buttons.map(([, button]) => button))),
    set(next) {
      value = next;
      paint();
    },
  };
}

function cardsControl(field, onChange, { currentTheme, running }) {
  let value = null;
  const grid = h("div", { class: `option-cards${field.display === "gallery" ? " gallery" : ""}` });
  const cards = new Map();
  const build = () => {
    cards.clear();
    fill(grid, field.options.map((option) => {
      const media = option.preview === "nfo" ? nfoPreview() : picture(imageUrl(option, currentTheme), { cover: Boolean(option.image), iconName: option.icon ?? "chart" });
      const card = h("button", { type: "button", class: "option-card", "aria-label": option.label },
        h("span", { class: "option-check" }, icon("check", 15)),
        running() === option.value ? h("span", { class: "option-flag chip green", text: "en service" }) : null,
        media,
        h("div", { class: "option-name", text: option.label }),
        option.hint ? h("div", { class: "option-hint", text: option.hint }) : null);
      card.addEventListener("click", () => {
        value = option.value;
        paint();
        onChange(value);
      });
      cards.set(option.value, card);
      return card;
    }));
    paint();
  };
  const paint = () => {
    for (const [optionValue, card] of cards) card.classList.toggle("on", optionValue === value);
  };
  build();
  return {
    wide: true,
    element: h("div", { class: "setting-control" }, grid),
    set(next) {
      value = next;
      paint();
    },
    refresh: build,
  };
}

function multiControl(field, onChange) {
  let values = [];
  const chips = field.options.map((option) => {
    const chip = h("button", { type: "button", class: "check-chip" }, option.label, option.hint ? h("small", { text: option.hint }) : null);
    chip.addEventListener("click", () => {
      values = values.includes(option.value) ? values.filter((value) => value !== option.value) : [...values, option.value];
      paint();
      onChange(values.slice());
    });
    return [option.value, chip];
  });
  const note = h("span", { class: "tag-empty" });
  const paint = () => {
    for (const [value, chip] of chips) chip.classList.toggle("on", values.includes(value));
    note.textContent = values.length ? "" : `Aucun coché : ${field.emptyLabel ?? "tous"}.`;
  };
  return {
    wide: true,
    element: h("div", { class: "setting-control" }, h("div", { class: "tags" }, chips.map(([, chip]) => chip), note)),
    set(next) {
      values = Array.isArray(next) ? next.slice() : [];
      paint();
    },
  };
}

function tagsControl(field, onChange) {
  let values = [];
  const list = h("div", { class: "tags" });
  const error = h("div", { class: "field-error", hidden: true });
  const input = h("input", { class: "field", type: "text", autocomplete: "off", spellcheck: "false", placeholder: field.type === "ids" ? "Colle un ID Discord puis Entrée" : `${field.placeholder ?? "valeur"} puis Entrée`, "aria-label": field.label });
  const valid = (value) => (field.type === "ids" ? SNOWFLAKE.test(value) : true);
  const clean = (value) => (field.strip && value.startsWith(field.strip) ? value.slice(field.strip.length) : value);
  const add = () => {
    const pieces = input.value.split(/[\s,]+/).map((piece) => clean(piece.trim())).filter(Boolean);
    if (!pieces.length) return;
    const bad = pieces.find((piece) => !valid(piece));
    if (bad) {
      error.hidden = false;
      error.textContent = `« ${bad.slice(0, 30)} » n'est pas un ID Discord (15 à 21 chiffres).`;
      return;
    }
    if (field.max && new Set([...values, ...pieces]).size > field.max) {
      error.hidden = false;
      error.textContent = `${field.max} au plus.`;
      return;
    }
    error.hidden = true;
    values = [...new Set([...values, ...pieces])];
    input.value = "";
    paint();
    onChange(values.slice());
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    } else if (event.key === "Backspace" && !input.value && values.length) {
      values = values.slice(0, -1);
      paint();
      onChange(values.slice());
    }
  });
  input.addEventListener("blur", add);
  const paint = () => {
    fill(list,
      values.length ? values.map((value) => h("span", { class: "tag" }, value,
        h("button", { type: "button", title: "Retirer", "aria-label": `Retirer ${value}`, onclick: () => {
          values = values.filter((entry) => entry !== value);
          paint();
          onChange(values.slice());
        } }, icon("close", 13)))) : h("span", { class: "tag-empty", text: field.emptyLabel ? `Vide : ${field.emptyLabel}.` : "Vide." }),
      input);
  };
  return {
    wide: true,
    element: h("div", { class: "setting-control" }, list, error),
    set(next) {
      values = Array.isArray(next) ? next.slice() : [];
      if (document.activeElement !== input) paint();
    },
  };
}

function secretControl(field, onChange) {
  const multiple = field.type === "secret-list";
  const status = h("div", { class: "secret-row" });
  const editor = h("div", { class: "secret-row", hidden: true });
  const input = multiple
    ? h("textarea", { class: "field", spellcheck: "false", autocomplete: "off", placeholder: "Un token par ligne", "aria-label": field.label })
    : h("input", { class: "field", type: "password", autocomplete: "new-password", spellcheck: "false", placeholder: "Colle la nouvelle valeur", "aria-label": field.label });
  let reading = { set: false };
  let draft;
  const reveal = multiple ? null : h("button", { type: "button", class: "icon-button", title: "Afficher", "aria-label": "Afficher", onclick: () => {
    input.type = input.type === "password" ? "text" : "password";
  } }, icon("search", 16));
  const apply = () => {
    const raw = input.value.trim();
    if (!raw) return;
    draft = multiple ? raw.split(/[\s,]+/).filter(Boolean) : raw;
    input.value = "";
    editor.hidden = true;
    paint();
    onChange(draft);
  };
  fill(editor, input, reveal,
    h("button", { type: "button", class: "button primary small", onclick: apply }, icon("check", 15), "Garder"),
    h("button", { type: "button", class: "button small", onclick: () => {
      input.value = "";
      editor.hidden = true;
    } }, "Annuler"));
  const paint = () => {
    const pending = draft !== undefined;
    const label = pending
      ? draft === null ? "Sera effacé" : multiple ? `${draft.length} nouveau${draft.length > 1 ? "x" : ""} token${draft.length > 1 ? "s" : ""} prêt${draft.length > 1 ? "s" : ""}` : "Nouvelle valeur prête"
      : reading.set ? multiple ? `${reading.count} enregistré${reading.count > 1 ? "s" : ""}` : "Enregistré" : "Vide";
    fill(status,
      h("span", { class: `chip ${pending ? "accent" : reading.set ? "green" : ""}`.trim() }, icon(pending ? "dot" : reading.set ? "lock" : "close", 13), label),
      h("button", { type: "button", class: "button small", onclick: () => {
        editor.hidden = false;
        input.focus();
      } }, icon("refresh", 15), reading.set || pending ? "Remplacer" : "Ajouter"),
      !field.required && (reading.set || (pending && draft !== null))
        ? h("button", { type: "button", class: "button small danger", onclick: () => {
          draft = null;
          paint();
          onChange(null);
        } }, icon("trash", 15), "Effacer")
        : null);
  };
  paint();
  return {
    wide: multiple,
    element: h("div", { class: "setting-control" }, h("div", { class: "secret" }, status, editor)),
    set(_value, _defined, nextReading, pendingDraft) {
      reading = nextReading ?? { set: false };
      draft = pendingDraft;
      paint();
    },
  };
}

export function createControl(field, onChange, helpers) {
  if (field.type === "boolean") return switchControl(field, onChange);
  if (field.type === "integer") return numberControl(field, onChange);
  if (field.type === "enum" && (field.display === "cards" || field.display === "gallery")) return cardsControl(field, onChange, helpers);
  if (field.type === "enum" && field.display === "segmented") return segmentedControl(field, onChange);
  if (field.type === "enum") return segmentedControl(field, onChange);
  if (field.type === "multi") return multiControl(field, onChange);
  if (field.type === "ids" || field.type === "list") return tagsControl(field, onChange);
  if (field.type === "secret" || field.type === "secret-list") return secretControl(field, onChange);
  return textControl(field, onChange);
}

export { mediaUrl };

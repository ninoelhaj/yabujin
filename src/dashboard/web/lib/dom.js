const SVG_NS = "http://www.w3.org/2000/svg";

function safeUrl(value) {
  return typeof value === "string" && /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}

function safeSrc(value) {
  return typeof value === "string" && (/^https:\/\/[^\s]+$/i.test(value) || /^\/(?:assets|api\/media|api\/preview\/theme)\/[\w.%-]+$/.test(value) || /^\/api\/images\/[a-z]{2,20}\/apercu\?v=\d+$/.test(value) || /^\/api\/vault\/file\/\d{15,21}\/\d{1,7}(?:\/mini)?\?v=\d+$/.test(value)) ? value : null;
}

function nodes(children) {
  const list = [];
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    list.push(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return list;
}

function apply(element, props) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") element.setAttribute("class", value);
    else if (key === "text") element.textContent = String(value);
    else if (key === "dataset") Object.assign(element.dataset, value);
    else if (key === "style") Object.assign(element.style, value);
    else if (key === "vars") for (const [name, setting] of Object.entries(value)) element.style.setProperty(name, setting);
    else if (key.startsWith("on") && typeof value === "function") element.addEventListener(key.slice(2), value);
    else if (key === "href") {
      const safe = safeUrl(value) ?? (/^#\/[\w-]*$/.test(value) ? value : null);
      if (safe) element.setAttribute("href", safe);
    } else if (key === "src") {
      const safe = safeSrc(value);
      if (safe) element.setAttribute("src", safe);
    } else element.setAttribute(key, value === true ? "" : String(value));
  }
}

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  apply(element, props);
  element.append(...nodes(children));
  return element;
}

export function s(tag, props = {}, ...children) {
  const element = document.createElementNS(SVG_NS, tag);
  apply(element, props);
  element.append(...nodes(children));
  return element;
}

export function fill(element, ...children) {
  element.replaceChildren(...nodes(children));
  return element;
}

export function avatar(person, size = 32) {
  const label = String(person?.name ?? person?.handle ?? person?.id ?? "?").trim();
  const box = h("span", { class: "avatar", style: { width: `${size}px`, height: `${size}px` } },
    h("span", { class: "avatar-initial", text: (label.charAt(0) || "?").toUpperCase() }));
  const src = safeSrc(person?.avatar);
  if (src) {
    const image = h("img", { src, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    image.addEventListener("error", () => image.remove(), { once: true });
    box.append(image);
  }
  return box;
}

export function matches(query, ...values) {
  if (!query) return true;
  const haystack = values.filter((value) => value !== null && value !== undefined).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

import { fill, h, s } from "./dom.js";

let sequence = 0;

function uid(prefix) {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

export function smoothPath(points) {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M${points[0][0]},${points[0][1]}`;
  const slopes = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = points[i + 1][0] - points[i][0];
    slopes.push(dx === 0 ? 0 : (points[i + 1][1] - points[i][1]) / dx);
  }
  const tangents = [slopes[0]];
  for (let i = 1; i < n - 1; i += 1) {
    tangents.push(slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2);
  }
  tangents.push(slopes[n - 2]);
  for (let i = 0; i < n - 1; i += 1) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slopes[i];
    const b = tangents[i + 1] / slopes[i];
    const total = a * a + b * b;
    if (total > 9) {
      const factor = 3 / Math.sqrt(total);
      tangents[i] = factor * a * slopes[i];
      tangents[i + 1] = factor * b * slopes[i];
    }
  }
  let path = `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const third = (x1 - x0) / 3;
    path += `C${(x0 + third).toFixed(2)},${(y0 + tangents[i] * third).toFixed(2)} ${(x1 - third).toFixed(2)},${(y1 - tangents[i + 1] * third).toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}`;
  }
  return path;
}

function niceMax(value) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (step * power >= value) return step * power;
  }
  return 10 * power;
}

function gradient(id, color, top = 0.38) {
  return s("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
    s("stop", { offset: "0%", "stop-color": color, "stop-opacity": top }),
    s("stop", { offset: "100%", "stop-color": color, "stop-opacity": 0 }));
}

export function sparkline(values, color, { width = 160, height = 64, floor = 1 } = {}) {
  const id = uid("spark");
  const max = Math.max(floor, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((value, index) => [index * step, height - 4 - (value / max) * (height - 12)]);
  const line = smoothPath(points);
  const svg = s("svg", { class: "spark", viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", "aria-hidden": "true" },
    s("defs", {}, gradient(id, color, 0.45)),
    s("path", { d: `${line}L${width},${height}L0,${height}Z`, fill: `url(#${id})`, stroke: "none" }),
    s("path", { class: "spark-line", d: line, fill: "none", stroke: color, "stroke-width": 2, "vector-effect": "non-scaling-stroke" }));
  svg.style.color = color;
  return svg;
}

export function gauge(ratio, color, { size = 168 } = {}) {
  const id = uid("gauge");
  const clamped = Math.min(1, Math.max(0, Number(ratio) || 0));
  const radius = size / 2 - 12;
  const centre = size / 2;
  const arc = (part) => {
    const angle = Math.PI * (1 - part);
    const x = centre + radius * Math.cos(angle);
    const y = centre - radius * Math.sin(angle);
    return `M${centre - radius},${centre} A${radius},${radius} 0 0 1 ${x.toFixed(2)},${y.toFixed(2)}`;
  };
  const svg = s("svg", { class: "gauge", viewBox: `0 0 ${size} ${size / 2 + 8}`, "aria-hidden": "true" },
    s("defs", {}, s("linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 0 },
      s("stop", { offset: "0%", "stop-color": color, "stop-opacity": 0.35 }),
      s("stop", { offset: "100%", "stop-color": color, "stop-opacity": 1 }))),
    s("path", { d: arc(1), class: "gauge-track", fill: "none", "stroke-width": 9, "stroke-linecap": "round" }),
    clamped > 0.001 ? s("path", { d: arc(clamped), class: "gauge-value", fill: "none", stroke: `url(#${id})`, "stroke-width": 9, "stroke-linecap": "round" }) : null);
  svg.style.color = color;
  return svg;
}

export function areaChart({ height = 260, format = String, describe = () => "", axis = () => "" } = {}) {
  const pad = { left: 40, right: 14, top: 18, bottom: 30 };
  const canvas = s("svg", { class: "chart-svg", height, "aria-hidden": "true" });
  const tip = h("div", { class: "chart-tip", hidden: true });
  const pill = h("div", { class: "chart-pill", hidden: true });
  const element = h("div", { class: "chart", style: { height: `${height}px` } }, canvas, tip, pill);
  let data = { series: [], length: 0 };
  let width = 0;
  let layout = null;

  function draw() {
    width = element.clientWidth;
    if (!width || !data.length) {
      fill(canvas);
      layout = null;
      return;
    }
    canvas.setAttribute("width", width);
    canvas.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const innerWidth = width - pad.left - pad.right;
    const innerHeight = height - pad.top - pad.bottom;
    const max = niceMax(Math.max(0, ...data.series.flatMap((serie) => serie.values)));
    const step = data.length > 1 ? innerWidth / (data.length - 1) : innerWidth;
    const xOf = (index) => pad.left + index * step;
    const yOf = (value) => pad.top + innerHeight - (value / max) * innerHeight;
    layout = { xOf, yOf, step, innerWidth };
    const defs = s("defs", {});
    const layers = [];
    for (let tick = 0; tick <= 4; tick += 1) {
      const value = (max / 4) * tick;
      const y = yOf(value);
      layers.push(s("line", { class: "grid-line", x1: pad.left, x2: width - pad.right, y1: y, y2: y }));
      layers.push(s("text", { class: "axis-label", x: pad.left - 10, y: y + 4, "text-anchor": "end" }, format(value)));
    }
    const labels = Math.max(2, Math.min(7, Math.floor(innerWidth / 110)));
    for (let index = 0; index < labels; index += 1) {
      const position = Math.round((index / (labels - 1)) * (data.length - 1));
      layers.push(s("text", { class: "axis-label", x: xOf(position), y: height - 8, "text-anchor": index === 0 ? "start" : index === labels - 1 ? "end" : "middle" }, axis(position)));
    }
    for (const serie of data.series) {
      const id = uid("area");
      defs.append(gradient(id, serie.color, serie.fillOpacity ?? 0.32));
      const points = serie.values.map((value, index) => [xOf(index), yOf(value)]);
      const line = smoothPath(points);
      const floor = pad.top + innerHeight;
      layers.push(s("path", { d: `${line}L${xOf(data.length - 1)},${floor}L${pad.left},${floor}Z`, fill: `url(#${id})` }));
      const stroke = s("path", { class: "chart-line", d: line, fill: "none", stroke: serie.color, "stroke-width": 2.2 });
      stroke.style.color = serie.color;
      layers.push(stroke);
    }
    const cursor = s("g", { class: "chart-cursor", visibility: "hidden" },
      s("line", { class: "cursor-line", y1: pad.top - 6, y2: pad.top + innerHeight }),
      ...data.series.map((serie) => {
        const dot = s("circle", { class: "cursor-dot", r: 5, fill: "#0a0404", stroke: serie.color, "stroke-width": 2.4 });
        dot.style.color = serie.color;
        return dot;
      }));
    fill(canvas, defs, ...layers, cursor);
    layout.cursor = cursor;
  }

  function point(event) {
    if (!layout) return;
    const bounds = canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const index = Math.min(data.length - 1, Math.max(0, Math.round((x - pad.left) / layout.step)));
    const cx = layout.xOf(index);
    const [line, ...dots] = layout.cursor.children;
    line.setAttribute("x1", cx);
    line.setAttribute("x2", cx);
    data.series.forEach((serie, position) => {
      dots[position].setAttribute("cx", cx);
      dots[position].setAttribute("cy", layout.yOf(serie.values[index] ?? 0));
    });
    layout.cursor.setAttribute("visibility", "visible");
    fill(tip, h("div", { class: "chart-tip-title", text: describe(index) }),
      ...data.series.map((serie) => h("div", { class: "chart-tip-row" },
        h("span", { class: "dot", vars: { "--tone": serie.color } }),
        h("span", { text: serie.name }),
        h("strong", { text: format(serie.values[index] ?? 0) }))));
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    const top = Math.min(...data.series.map((serie) => layout.yOf(serie.values[index] ?? 0)));
    tip.style.left = `${Math.min(width - tipWidth - 4, Math.max(4, cx + 14))}px`;
    tip.style.top = `${Math.max(4, top - 64)}px`;
    pill.textContent = axis(index, true);
    pill.hidden = false;
    pill.style.left = `${Math.min(width - pill.offsetWidth / 2 - 2, Math.max(pill.offsetWidth / 2 + 2, cx))}px`;
  }

  function leave() {
    layout?.cursor?.setAttribute("visibility", "hidden");
    tip.hidden = true;
    pill.hidden = true;
  }

  element.addEventListener("pointermove", point);
  element.addEventListener("pointerleave", leave);
  const observer = new ResizeObserver(() => {
    if (element.clientWidth !== width) draw();
  });
  observer.observe(element);

  return {
    element,
    update(series) {
      const length = Math.max(0, ...series.map((serie) => serie.values.length));
      data = { series, length };
      leave();
      draw();
    },
  };
}

const NUMBER = new Intl.NumberFormat("fr-FR");
const DECIMAL = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const CLOCK = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const DATE = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const STAMP = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function number(value) {
  return NUMBER.format(Number(value) || 0);
}

export function decimal(value) {
  return DECIMAL.format(Number(value) || 0);
}

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

export function span(milliseconds) {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days} j ${hours} h`;
  if (hours) return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${minutes} min`;
}

export function ago(at, now = Date.now()) {
  const seconds = Math.round((now - at) / 1000);
  if (seconds < 5) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return `il y a ${Math.floor(hours / 24)} j`;
}

export function until(at, now = Date.now()) {
  if (!at) return "définitif";
  const left = at - now;
  if (left <= 0) return "terminé";
  return `encore ${span(Math.max(left, 60_000))}`;
}

export function clock(at) {
  return CLOCK.format(at);
}

export function hour(at) {
  return HOUR.format(at);
}

export function day(at) {
  return DAY.format(at);
}

export function date(at) {
  return DATE.format(at);
}

export function stamp(at) {
  return STAMP.format(at);
}

export function bytes(value) {
  const size = Number(value) || 0;
  if (size >= 1024 ** 3) return `${DECIMAL.format(size / 1024 ** 3)} Go`;
  if (size >= 1024 ** 2) return `${NUMBER.format(Math.round(size / 1024 ** 2))} Mo`;
  if (size >= 1024) return `${NUMBER.format(Math.round(size / 1024))} Ko`;
  return `${NUMBER.format(size)} o`;
}

export function delta(current, previous) {
  if (!previous) return current ? { text: "nouveau", tone: "up" } : { text: "stable", tone: "flat" };
  const change = ((current - previous) / previous) * 100;
  if (Math.abs(change) < 0.5) return { text: "stable", tone: "flat" };
  return { text: `${change > 0 ? "+" : "−"}${DECIMAL.format(Math.abs(change))} %`, tone: change > 0 ? "up" : "down" };
}

export function plural(count, word, many = `${word}s`) {
  return `${number(count)} ${count > 1 ? many : word}`;
}

import { promises as dns } from "node:dns";
import { isIP } from "node:net";
import { fetchJson } from "../media/http.js";
import { isPrivateAddress, isPrivateHostname } from "../security/network.js";
import { view } from "../ui/views.js";

const IANA = "https://data.iana.org/rdap";
const USER_AGENT = "Yabujin (commandes whois et ip, RDAP)";
const DIRECTORY_TTL_MS = 24 * 60 * 60_000;
const directories = new Map();
const LOOKUP_SECONDS = 60;
const RDAP_TIMEOUT_MS = 12_000;
const DNS_TIMEOUT_MS = 6_000;
const RDAP_BYTES = 512 * 1024;
const DOMAIN = /^(?=.{4,253}$)(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+[a-z][a-z0-9-]{1,62}$/;
const RECORDS_SHOWN = 6;
const TXT_LENGTH = 90;
const DATE_FORMAT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function domainOf(text) {
  const raw = String(text ?? "").trim().replace(/^<|>$/g, "");
  if (!raw || raw.includes("@") || /^\d+$/.test(raw)) return null;
  let host;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  if (isIP(host) || isPrivateHostname(host)) return null;
  return DOMAIN.test(host) ? host : null;
}

export function addressOf(text) {
  const raw = String(text ?? "").trim().replace(/^\[|\]$/g, "");
  return isIP(raw) ? raw : null;
}

function dateOf(value) {
  const time = Date.parse(value ?? "");
  return Number.isFinite(time) ? DATE_FORMAT.format(new Date(time)) : null;
}

function eventOf(data, action) {
  return dateOf(data?.events?.find((event) => event?.eventAction === action)?.eventDate);
}

function vcardName(entity) {
  const card = Array.isArray(entity?.vcardArray?.[1]) ? entity.vcardArray[1] : [];
  const field = card.find((entry) => entry?.[0] === "fn") ?? card.find((entry) => entry?.[0] === "org");
  const value = Array.isArray(field?.[3]) ? field[3].join(" ") : field?.[3];
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : null;
}

function entityWith(data, role) {
  const stack = [...(data?.entities ?? [])];
  while (stack.length) {
    const entity = stack.shift();
    if (entity?.roles?.includes(role)) return entity;
    stack.push(...(entity?.entities ?? []));
  }
  return null;
}

function within(promise, milliseconds) {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, milliseconds, null); })]).finally(() => clearTimeout(timer));
}

async function records(resolve) {
  return within(Promise.resolve().then(resolve).catch(() => []), DNS_TIMEOUT_MS).then((list) => list ?? []);
}

function ask(url) {
  return fetchJson(url, { maxBytes: RDAP_BYTES, signal: AbortSignal.timeout(RDAP_TIMEOUT_MS), headers: { accept: "application/rdap+json, application/json", "user-agent": USER_AGENT } }).catch(() => null);
}

function directory(kind) {
  const cached = directories.get(kind);
  if (cached && Date.now() - cached.at < DIRECTORY_TTL_MS) return cached.task;
  const task = ask(`${IANA}/${kind}.json`).then((data) => {
    if (!Array.isArray(data?.services)) directories.delete(kind);
    return data;
  });
  directories.set(kind, { at: Date.now(), task });
  return task;
}

function ipv4Number(address) {
  return address.split(".").reduce((total, part) => total * 256n + BigInt(Number(part)), 0n);
}

function ipv6Number(address) {
  const [head, tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return groups.reduce((total, group) => (total << 16n) + BigInt(Number.parseInt(group || "0", 16)), 0n);
}

export function insideBlock(address, block) {
  const [base, size] = String(block).split("/");
  const version = isIP(address);
  if (!size || version !== isIP(base)) return false;
  const bits = version === 4 ? 32n : 128n;
  const toNumber = version === 4 ? ipv4Number : ipv6Number;
  const shift = bits - BigInt(Number(size));
  return toNumber(address) >> shift === toNumber(base) >> shift;
}

export function serverFor(services, test) {
  let best = null;
  for (const [keys, urls] of services ?? []) {
    for (const key of keys ?? []) {
      const weight = test(key);
      if (weight !== false && (!best || weight > best.weight)) best = { weight, url: (urls ?? []).find((url) => url.startsWith("https://")) ?? null };
    }
  }
  return best?.url ? best.url.replace(/\/?$/, "/") : null;
}

async function rdap(kind, value) {
  if (kind === "domain") {
    const data = await directory("dns");
    const ending = value.split(".").at(-1);
    const base = serverFor(data?.services, (key) => (String(key).toLowerCase() === ending ? 1 : false));
    return base ? ask(`${base}domain/${value}`) : null;
  }
  const data = await directory(isIP(value) === 6 ? "ipv6" : "ipv4");
  const base = serverFor(data?.services, (block) => (insideBlock(value, block) ? Number(String(block).split("/")[1]) : false));
  return base ? ask(`${base}ip/${value}`) : null;
}

export function domainFields(domain, data) {
  const registrar = entityWith(data, "registrar");
  const statuses = (data?.status ?? []).map((status) => String(status).replace(/^client\s+/i, "")).slice(0, 4);
  const servers = (data?.nameservers ?? []).map((server) => String(server?.ldhName ?? "").toLowerCase()).filter(Boolean).slice(0, 4);
  return [
    ["Domaine", domain],
    ["Bureau d'enregistrement", vcardName(registrar)],
    ["Créé le", eventOf(data, "registration")],
    ["Expire le", eventOf(data, "expiration")],
    ["Modifié le", eventOf(data, "last changed")],
    ["Statut", statuses.length ? statuses.join(", ") : null],
    ["Serveurs DNS", servers.length ? servers.join(", ") : null],
  ].filter(([, value]) => value);
}

export function addressFields(address, data, reverse) {
  const owner = entityWith(data, "registrant") ?? entityWith(data, "administrative");
  const range = data?.startAddress && data?.endAddress ? `${data.startAddress} – ${data.endAddress}` : null;
  const cidr = (data?.cidr0_cidrs ?? []).map((block) => `${block.v4prefix ?? block.v6prefix}/${block.length}`).filter((block) => !block.startsWith("undefined"))[0] ?? null;
  return [
    ["Adresse", address],
    ["Nom inverse", reverse ?? null],
    ["Réseau", [data?.name, data?.handle].filter(Boolean).join(" · ") || null],
    ["Organisation", vcardName(owner)],
    ["Bloc", cidr ?? range],
    ["Pays d'enregistrement", data?.country ?? null],
    ["Type", data?.type ?? null],
  ].filter(([, value]) => value);
}

export const networkCommands = [
  {
    names: ["dns"],
    async run(ctx) {
      const domain = domainOf(ctx.argv[0]);
      if (!domain) return ctx.fail("Usage : dns exemple.fr (un nom de domaine public)");
      const [a, aaaa, mx, ns, txt, cname] = await Promise.all([
        records(() => dns.resolve4(domain)),
        records(() => dns.resolve6(domain)),
        records(() => dns.resolveMx(domain)),
        records(() => dns.resolveNs(domain)),
        records(() => dns.resolveTxt(domain)),
        records(() => dns.resolveCname(domain)),
      ]);
      const fields = [
        ["A (IPv4)", a],
        ["AAAA (IPv6)", aaaa],
        ["CNAME", cname],
        ["MX (mails)", mx.sort((left, right) => left.priority - right.priority).map((entry) => (entry.exchange ? `${entry.priority} ${entry.exchange}` : "aucun : ce domaine refuse les mails"))],
        ["NS", ns],
        ["TXT", txt.map((parts) => parts.join("").slice(0, TXT_LENGTH))],
      ].filter(([, list]) => list.length).map(([label, list]) => [label, list.slice(0, RECORDS_SHOWN).join(", ") + (list.length > RECORDS_SHOWN ? ` +${list.length - RECORDS_SHOWN}` : "")]);
      if (!fields.length) return ctx.fail(`Aucun enregistrement DNS trouvé pour ${domain}.`);
      return ctx.reply(view.lookup({ kicker: "DNS", command: "dns", title: domain, subtitle: `${fields.length} type${fields.length > 1 ? "s" : ""} d'enregistrement`, fields }), LOOKUP_SECONDS);
    },
  },
  {
    names: ["ip"],
    async run(ctx) {
      const address = addressOf(ctx.argv[0]);
      if (!address) return ctx.fail("Usage : ip 1.1.1.1 (une adresse IPv4 ou IPv6 publique)");
      if (isPrivateAddress(address)) return ctx.fail("Adresse privée ou réservée : elle n'appartient à aucun réseau public.");
      const [data, names] = await Promise.all([rdap("ip", address), records(() => dns.reverse(address))]);
      if (!data) return ctx.fail("Registre injoignable pour l'instant, réessaie.");
      const fields = addressFields(address, data, names[0] ?? null);
      return ctx.reply(view.lookup({ kicker: "IP", command: "ip", title: address, subtitle: "réseau, organisation et pays d'enregistrement", fields }), LOOKUP_SECONDS);
    },
  },
  {
    names: ["domaine", "domain", "rdap"],
    async run(ctx) {
      const domain = domainOf(ctx.argv[0]);
      if (!domain) return ctx.fail("Usage : whois exemple.fr (un nom de domaine public)");
      const data = await rdap("domain", domain);
      if (!data) return ctx.fail(`Rien trouvé pour ${domain} : il n'existe pas, ou son registre ne répond pas.`);
      const fields = domainFields(domain, data);
      return ctx.reply(view.lookup({ kicker: "Whois", command: "whois", title: domain, subtitle: "données publiques du registre", fields }), LOOKUP_SECONDS);
    },
  },
];

const COMMON_ENDINGS = new Set(["com", "net", "org", "fr", "be", "ch", "ca", "de", "es", "it", "uk", "eu", "us", "io", "co", "gg", "tv", "me", "dev", "app", "xyz", "info", "biz", "ru", "cn", "jp", "br", "nl", "pl", "pt", "ma", "dz", "tn", "sn", "ci", "re", "gp", "mq", "edu", "gov", "fm", "ly", "to", "cc", "ai", "so", "sh", "site", "online", "store", "shop", "tech", "pro", "live", "club", "games", "lol", "moe", "one"]);

export function looksLikeDomain(text) {
  const domain = domainOf(text);
  if (!domain) return null;
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(String(text ?? "").trim());
  return scheme || COMMON_ENDINGS.has(domain.split(".").at(-1)) ? domain : null;
}

export function whoisCommand(fallback) {
  const [, ip, domain] = networkCommands;
  return {
    names: ["whois"],
    run(ctx) {
      const first = ctx.argv[0];
      if (first && ctx.argv.length === 1 && addressOf(first)) return ip.run(ctx);
      if (first && ctx.argv.length === 1 && looksLikeDomain(first)) return domain.run(ctx);
      return fallback.run(ctx);
    },
  };
}

export async function registeredAt(domain) {
  const data = await rdap("domain", domain);
  const time = Date.parse(data?.events?.find((event) => event?.eventAction === "registration")?.eventDate ?? "");
  return Number.isFinite(time) ? time : null;
}

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const LOOKUP_TIMEOUT_MS = 4_000;
const LOCAL_NAMES = /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa)$/;

const PRIVATE_V4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];
const PRIVATE_V6 = [
  ["::", 127], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["100::", 64],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
];

const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const [address, prefix] of PRIVATE_V4) blockedV4.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of PRIVATE_V6) blockedV6.addSubnet(address, prefix, "ipv6");

function bare(hostname) {
  return String(hostname ?? "").trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

export function isPrivateAddress(address) {
  const host = bare(address);
  const version = isIP(host);
  if (version === 4) return blockedV4.check(host, "ipv4");
  if (version === 6) return blockedV6.check(host, "ipv6");
  return false;
}

export function isPrivateHostname(hostname) {
  const host = bare(hostname);
  if (!host) return true;
  if (isIP(host)) return isPrivateAddress(host);
  return LOCAL_NAMES.test(host) || !host.includes(".");
}

export async function resolvesToPrivate(hostname) {
  const host = bare(hostname);
  if (isPrivateHostname(host)) return true;
  if (isIP(host)) return false;
  let timer;
  try {
    const records = await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise((resolve) => { timer = setTimeout(resolve, LOOKUP_TIMEOUT_MS, null); }),
    ]);
    if (records === null) return true;
    return records.some(({ address }) => isPrivateAddress(address));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

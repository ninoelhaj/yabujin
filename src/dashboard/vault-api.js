import { readFile } from "node:fs/promises";
import { nameLabel } from "../fold.js";
import { Vault, VaultError } from "../vault.js";

const SNOWFLAKE = /^\d{15,21}$/;
const PAGE_SIZE = 24;
const KINDS = new Set(["image", "text"]);
const SPANS = new Set(["24h", "7j", "30j"]);

function webAvatar(user) {
  try {
    const url = user?.displayAvatarURL?.({ format: "png", size: 64, dynamic: false });
    return typeof url === "string" && /^https:\/\/[^\s]+$/i.test(url) ? url : null;
  } catch {
    return null;
  }
}

export function createVaultApi({ vault, fleet, names = null, holder, unlimited = () => false }) {
  function person(id) {
    for (const worker of fleet?.workers ?? []) {
      const user = worker.client?.user?.id === id ? worker.client.user : worker.client?.users?.cache?.get?.(id);
      if (user) return { id, name: nameLabel(user.globalName ?? user.username ?? id, 40), handle: user.username ? nameLabel(user.username, 40) : null, avatar: webAvatar(user) };
    }
    const history = names?.history?.(id) ?? [];
    const latest = (kind) => history.find((entry) => entry.kind === kind)?.value ?? null;
    const name = latest("display") ?? latest("username");
    return { id, name: name ? nameLabel(name, 40) : null, handle: latest("username") ? nameLabel(latest("username"), 40) : null, avatar: null };
  }

  function ownerOf(params) {
    const id = String(params.get("owner") ?? holder() ?? "").trim();
    if (!SNOWFLAKE.test(id)) throw new VaultError("Coffre inconnu.");
    return id;
  }

  return {
    holder,
    store: vault,
    vaults() {
      const mine = holder();
      const list = vault.vaults();
      const own = list.findIndex((entry) => entry.ownerId === mine);
      if (mine) list.unshift(own >= 0 ? list.splice(own, 1)[0] : { ownerId: mine, items: 0, bytes: 0, lastAt: null });
      return {
        holder: mine,
        limits: vault.limits,
        vaults: list.map((entry) => ({ ...entry, ...person(entry.ownerId), mine: entry.ownerId === mine })),
      };
    },
    items(params) {
      const ownerId = ownerOf(params);
      const usage = { ...vault.usage(ownerId), unlimited: unlimited(ownerId) };
      if (params.get("trash") === "1") {
        const page = Math.max(1, Math.min(10_000, Math.floor(Number(params.get("page")) || 1)));
        const found = vault.trash(ownerId, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
        return {
          owner: person(ownerId),
          mine: ownerId === holder(),
          trash: true,
          page,
          pages: Math.max(1, Math.ceil(found.total / PAGE_SIZE)),
          total: found.total,
          items: found.items.map(({ file, mini, ...item }) => item),
          categories: vault.categories(ownerId),
          usage,
          defaultBytes: vault.limits.maxBytes,
        };
      }
      const kind = KINDS.has(params.get("kind")) ? params.get("kind") : null;
      const span = SPANS.has(params.get("span")) ? params.get("span") : null;
      const category = String(params.get("category") ?? "").trim() || null;
      const page = Math.max(1, Math.min(10_000, Math.floor(Number(params.get("page")) || 1)));
      const query = String(params.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
      const found = vault.list(ownerId, { category, kind, query, since: Vault.since(span), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
      return {
        owner: person(ownerId),
        mine: ownerId === holder(),
        page,
        pages: Math.max(1, Math.ceil(found.total / PAGE_SIZE)),
        total: found.total,
        items: found.items.map(({ file, mini, ...item }) => item),
        categories: vault.categories(ownerId),
        usage,
        defaultBytes: vault.limits.maxBytes,
      };
    },
    exportPlan(ownerId, category) {
      if (!SNOWFLAKE.test(ownerId)) throw new VaultError("Coffre inconnu.");
      const items = vault.exportItems(ownerId, { category: String(category ?? "").trim() || null });
      return {
        items,
        bytes: items.reduce((total, item) => total + item.bytes, 0),
        entries: () => vault.exportEntries(ownerId, items),
        fileName: `coffre-${new Date().toISOString().slice(0, 10)}.zip`,
      };
    },
    async file(ownerId, number, mini) {
      if (!SNOWFLAKE.test(ownerId)) return null;
      const item = vault.peek(ownerId, number);
      const file = item ? vault.filePath(ownerId, item, mini) : null;
      return file ? readFile(file).catch(() => null) : null;
    },
    upload(buffer, { category, caption = "", name = "image", lifetime = null }) {
      const ownerId = holder();
      if (!ownerId) throw new VaultError("Aucun owner pour ce coffre : renseigne OWNER_IDS.");
      return vault.add(ownerId, { category, text: caption, images: [{ name, data: buffer }], lifetime }, { isOwner: true });
    },
  };
}

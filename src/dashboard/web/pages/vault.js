import { fill, h } from "../lib/dom.js";
import { ago, bytes, number, stamp, until } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { actionButton, card, emptyState, segmented } from "../lib/ui.js";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/avif";
const SPANS = [["", "Tout"], ["24h", "24 h"], ["7j", "7 jours"], ["30j", "30 jours"]];
const SEARCH_DELAY_MS = 280;
const MEGABYTE = 1024 * 1024;
const QUOTA_STEPS = [2048, 5120, 10240, 25600, 51200, 102400];
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const LIFETIMES = [["", "Garder pour toujours"], [String(HOUR_MS), "S'efface dans 1 h"], [String(DAY_MS), "S'efface dans 24 h"], [String(7 * DAY_MS), "S'efface dans 7 jours"], [String(30 * DAY_MS), "S'efface dans 30 jours"]];

export function createVault(ctx) {
  let vaults = [];
  let holder = null;
  let limits = null;
  let owner = null;
  let data = null;
  let items = [];
  let page = 1;
  let token = 0;
  let searchTimer = null;
  let trashMode = false;
  const filters = { category: "", kind: "", span: "", q: "" };

  async function read(path) {
    try {
      const response = await fetch(path, { credentials: "same-origin", headers: { "x-yabujin": "1" }, cache: "no-store" });
      const result = await response.json().catch(() => ({ ok: false, error: "Réponse illisible du bot." }));
      if (response.status === 401) {
        ctx.toast("Session fermée : rouvre le lien de la console.", "error");
        return null;
      }
      if (!result.ok) {
        ctx.toast(result.error ?? "Coffre illisible.", "error");
        return null;
      }
      return result;
    } catch {
      ctx.toast("Bot injoignable : il redémarre peut-être.", "error");
      return null;
    }
  }

  const ownerSelect = h("select", { class: "field", "aria-label": "Coffre affiché" });
  ownerSelect.addEventListener("change", () => {
    owner = ownerSelect.value;
    filters.category = "";
    trashMode = false;
    void loadItems(true);
  });
  const searchInput = h("input", { class: "field grow", type: "search", maxlength: 80, autocomplete: "off", spellcheck: "false", placeholder: "Chercher un mot dans les textes et les catégories" });
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      filters.q = searchInput.value.trim();
      void loadItems(true);
    }, SEARCH_DELAY_MS);
  });
  const categorySelect = h("select", { class: "field", "aria-label": "Catégorie" });
  categorySelect.addEventListener("change", () => {
    filters.category = categorySelect.value;
    void loadItems(true);
  });
  const spanSelect = h("select", { class: "field", "aria-label": "Période" }, SPANS.map(([value, label]) => h("option", { value, text: label })));
  spanSelect.addEventListener("change", () => {
    filters.span = spanSelect.value;
    void loadItems(true);
  });
  const kinds = segmented([["", "Tout"], ["image", "Images"], ["text", "Textes"]], "", (value) => {
    filters.kind = value;
    void loadItems(true);
  });

  const summary = h("div", { class: "row-sub grow" });
  const quotaSelect = h("select", { class: "field", "aria-label": "Place de ce coffre" });
  quotaSelect.addEventListener("change", async () => {
    const value = quotaSelect.value;
    const result = await ctx.act("vault.setQuota", { owner, megabytes: value === "" ? null : Number(value) });
    if (result.ok) await loadItems(true);
    else renderUsage();
  });
  const quotaBox = h("label", { class: "vault-quota", hidden: true }, h("span", { text: "Place" }), quotaSelect);
  const meter = h("span");
  const meterBox = h("div", { class: "meter", hidden: true }, meter);
  const chipsHolder = h("div", { class: "vault-categories" });
  const trashBar = h("div", { class: "vault-trash-bar", hidden: true });
  const trashToggle = h("button", { type: "button", class: "button small", onclick: () => {
    trashMode = !trashMode;
    void loadItems(true);
  } });
  const exportButton = h("button", { type: "button", class: "button small", onclick: () => {
    if (!owner) return;
    const query = filters.category ? `?category=${encodeURIComponent(filters.category)}` : "";
    const link = document.createElement("a");
    link.href = `/api/vault/export/${owner}${query}`;
    link.download = "";
    document.body.append(link);
    link.click();
    link.remove();
    ctx.toast("Préparation du .zip : le téléchargement démarre.");
  } });
  const grid = h("div", { class: "vault-grid" });
  const moreHolder = h("div", { class: "toolbar", style: { justifyContent: "center", marginTop: "16px" } });
  const searchRow = h("div", { class: "form", style: { marginBottom: "12px" } }, icon("search", 18), searchInput, categorySelect, spanSelect, kinds);
  const browse = card({ title: "Contenu", sub: "Clique sur un objet pour l'ouvrir", tools: h("div", { class: "toolbar" }, exportButton, trashToggle) },
    searchRow, h("div", { class: "vault-usage" }, summary, quotaBox), meterBox, trashBar, chipsHolder, grid, moreHolder);

  const categoryInput = h("input", { class: "field", maxlength: 24, list: "vault-category-list", placeholder: "Catégorie", autocomplete: "off", "aria-label": "Catégorie" });
  const lifetimeSelect = h("select", { class: "field", "aria-label": "Durée" }, LIFETIMES.map(([value, label]) => h("option", { value, text: label })));
  const categoryList = h("datalist", { id: "vault-category-list" });
  const textInput = h("textarea", { class: "field vault-text", maxlength: 2000, rows: 4, placeholder: "Texte à ranger, ou légende des images envoyées" });
  const picker = h("input", { type: "file", accept: ACCEPT, multiple: true, hidden: true });
  const dropZone = h("div", { class: "drop-zone" }, icon("upload", 24),
    h("div", { class: "drop-title", text: "Glisse tes images ici" }),
    h("div", { class: "drop-sub", text: "ou clique pour choisir · PNG, JPEG, WebP, GIF, AVIF · 10 Mo max chacune" }));
  dropZone.addEventListener("click", () => picker.click());
  const deposit = card({ title: "Ranger dans mon coffre", sub: "Textes et images, rangés par catégorie", className: "vault-deposit" },
    h("div", { class: "form", style: { marginBottom: "10px" } }, categoryInput, lifetimeSelect, categoryList),
    textInput,
    h("div", { class: "toolbar", style: { margin: "10px 0 14px" } }, actionButton({ label: "Ranger le texte", iconName: "plus", className: "primary", run: async () => {
      const category = categoryInput.value.trim();
      if (!category) return ctx.toast("Choisis une catégorie.", "error");
      if (!textInput.value.trim()) return ctx.toast("Écris d'abord un texte.", "error");
      const result = await ctx.act("vault.addText", { category, text: textInput.value, lifetime: Number(lifetimeSelect.value) || null });
      if (result.ok) {
        textInput.value = "";
        await loadItems(true);
      }
    } })),
    dropZone, picker);

  const overlay = h("div", { class: "vault-lightbox", role: "dialog", "aria-modal": "true" });
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && overlay.isConnected) close();
  });
  window.addEventListener("hashchange", () => close());

  const element = h("div", {},
    h("div", { class: "page-head" }, h("h1", { text: "Coffre" }), h("div", { class: "spacer" }), ownerSelect),
    h("div", { class: "grid split", style: { alignItems: "start" } }, browse.element, h("div", { class: "grid", style: { alignContent: "start" } }, deposit.element)));

  function fileUrl(item, mini = false) {
    return `/api/vault/file/${owner}/${item.number}${mini ? "/mini" : ""}?v=${item.createdAt}`;
  }

  function close() {
    overlay.remove();
    fill(overlay);
  }

  async function download(item) {
    try {
      const response = await fetch(fileUrl(item), { credentials: "same-origin" });
      if (!response.ok) throw new Error("absent");
      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `coffre-${item.number}.webp`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 4_000);
    } catch {
      ctx.toast("Téléchargement impossible.", "error");
    }
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast("Texte copié.");
    } catch {
      ctx.toast("Copie impossible dans ce navigateur.", "error");
    }
  }

  function open(item) {
    const media = item.kind === "image"
      ? h("img", { class: "vault-full", src: fileUrl(item), alt: item.text || `n°${item.number}`, decoding: "async" })
      : h("div", { class: "vault-full-text", text: item.text });
    const tools = h("div", { class: "toolbar" },
      item.kind === "image"
        ? h("button", { type: "button", class: "button small", onclick: () => download(item) }, icon("upload", 16, "flip"), h("span", { text: "Télécharger" }))
        : h("button", { type: "button", class: "button small", onclick: () => copy(item.text) }, icon("check", 16), h("span", { text: "Copier" })),
      trashMode
        ? actionButton({ label: "Restaurer", iconName: "back", className: "small primary", run: async () => {
          if ((await ctx.act("vault.restore", { owner, number: item.number })).ok) {
            close();
            await loadItems(true);
          }
        } })
        : actionButton({ label: "Mettre à la corbeille", iconName: "trash", className: "small danger", confirm: "Sûr ?", run: async () => {
          if ((await ctx.act("vault.remove", { owner, number: item.number })).ok) {
            close();
            await loadItems(true);
          }
        } }),
      h("button", { type: "button", class: "icon-button", title: "Fermer", "aria-label": "Fermer", onclick: close }, icon("close", 18)));
    fill(overlay, h("div", { class: "vault-sheet card" },
      h("div", { class: "card-head" },
        h("div", { class: "grow" }, h("div", { class: "card-title", text: `n°${item.number} · ${item.category}` }),
          h("div", { class: "card-sub", text: [item.kind === "image" ? `${item.animated ? "GIF" : "Image"} ${number(item.width)} × ${number(item.height)} · ${bytes(item.bytes)}` : `${number(item.text.length)} caractères`, `rangé le ${stamp(item.createdAt)}`, item.deletedAt ? `dans la corbeille, effacé pour de bon le ${stamp(item.purgeAt)}` : null, item.expiresAt ? `s'efface le ${stamp(item.expiresAt)}` : null].filter(Boolean).join(" · ") })),
        tools),
      media,
      item.kind === "image" && item.text ? h("div", { class: "vault-caption", text: item.text }) : null));
    document.body.append(overlay);
  }

  function tileOf(item) {
    const body = item.kind === "image"
      ? h("div", { class: "vault-thumb" }, h("img", { src: fileUrl(item, true), alt: item.text || `n°${item.number}`, loading: "lazy", decoding: "async" }), item.animated ? h("span", { class: "vault-badge", text: "GIF" }) : null)
      : h("div", { class: "vault-note", text: item.text.length > 260 ? `${item.text.slice(0, 259)}…` : item.text });
    return h("button", { type: "button", class: "vault-tile", onclick: () => open(item) },
      body,
      h("div", { class: "vault-foot" },
        h("span", { class: "mono", text: `n°${item.number}` }),
        h("span", { class: "vault-cat", text: item.category }),
        trashMode
          ? h("span", { class: "vault-when", text: until(item.purgeAt, ctx.now()) })
          : item.expiresAt
            ? h("span", { class: "vault-when ephemeral", title: `S'efface le ${stamp(item.expiresAt)}`, text: until(item.expiresAt, ctx.now()) })
            : h("span", { dataset: { ago: String(item.createdAt) }, text: ago(item.createdAt, ctx.now()) })));
  }

  function renderCategories() {
    const categories = data?.categories ?? [];
    const current = filters.category;
    fill(categorySelect, h("option", { value: "", text: "Toutes les catégories" }), categories.map((category) => h("option", { value: category.label, text: `${category.locked ? "🔒 " : ""}${category.label} (${category.items})` })));
    categorySelect.value = categories.some((category) => category.label === current) ? current : "";
    fill(categoryList, categories.map((category) => h("option", { value: category.label })));
    fill(chipsHolder, categories.map((category) => {
      const lockButton = h("button", { type: "button", class: `vault-lock${category.locked ? " on" : ""}`, title: category.locked === 2 ? "Verrouillée par un owner : clique pour ouvrir" : category.locked ? "Verrouillée : clique pour ouvrir" : "Verrouiller (lecture seule)", "aria-label": "Verrou", onclick: async (event) => {
        event.stopPropagation();
        const name = category.locked ? "vault.unlock" : "vault.lock";
        if ((await ctx.act(name, { owner, category: category.label })).ok) await loadItems(true);
      } }, icon("lock", 14));
      const pill = h("div", { class: `vault-chip${filters.category === category.label ? " on" : ""}`, role: "button", tabindex: "0", onclick: () => {
        filters.category = filters.category === category.label ? "" : category.label;
        void loadItems(true);
      } }, lockButton, h("span", { text: category.label }), h("small", { text: number(category.items) }),
        category.items === 0 ? h("button", { type: "button", class: "vault-drop", title: "Retirer la catégorie vide", "aria-label": "Retirer", onclick: async (event) => {
          event.stopPropagation();
          if ((await ctx.act("vault.dropCategory", { owner, category: category.label })).ok) await loadItems(true);
        } }, icon("close", 12)) : null);
      return pill;
    }));
  }

  function renderUsage() {
    const usage = data?.usage;
    if (!usage) return;
    const unlimited = Boolean(usage.unlimited);
    summary.textContent = `${data.mine ? "Ton coffre" : `Coffre de ${data.owner?.name ?? data.owner?.id}`} · ${number(data.total)} objet${data.total > 1 ? "s" : ""} affiché${data.total > 1 ? "s" : ""} sur ${number(usage.items)} · ${bytes(usage.bytes)}${unlimited ? " · place illimitée (owner)" : ` sur ${bytes(usage.maxBytes)}${usage.custom ? " (agrandie)" : ""}`}`;
    meterBox.hidden = unlimited;
    quotaBox.hidden = unlimited;
    if (!unlimited) {
      const choices = [["", `Par défaut (${bytes(data.defaultBytes)})`], ...QUOTA_STEPS.map((megabytes) => [String(megabytes), bytes(megabytes * MEGABYTE)])];
      const current = usage.custom ? String(Math.round(usage.maxBytes / MEGABYTE)) : "";
      if (current && !choices.some(([value]) => value === current)) choices.push([current, bytes(usage.maxBytes)]);
      fill(quotaSelect, choices.map(([value, label]) => h("option", { value, text: label })));
      quotaSelect.value = current;
    }
    meter.style.width = `${Math.round(Math.min(1, usage.bytes / Math.max(1, usage.maxBytes)) * 100)}%`;
  }

  function renderMode() {
    const waiting = data?.usage?.trashItems ?? 0;
    fill(trashToggle, icon(trashMode ? "back" : "trash", 15), h("span", { text: trashMode ? "Retour au coffre" : `Corbeille${waiting ? ` (${number(waiting)})` : ""}` }));
    fill(exportButton, icon("upload", 15, "flip"), h("span", { text: filters.category ? `Télécharger « ${filters.category} »` : "Tout télécharger" }));
    exportButton.hidden = trashMode || !data?.usage?.items;
    searchRow.hidden = trashMode;
    chipsHolder.hidden = trashMode;
    trashBar.hidden = !trashMode;
    if (trashMode) {
      fill(trashBar,
        h("span", { class: "row-sub grow", text: `${number(data?.total ?? 0)} objet${(data?.total ?? 0) > 1 ? "s" : ""} dans la corbeille · chaque objet y reste ${limits?.trashDays ?? 30} jours, puis il est effacé pour de bon` }),
        data?.total ? actionButton({ label: "Vider la corbeille", iconName: "trash", className: "small danger", confirm: "Effacer pour de bon ?", run: async () => {
          if ((await ctx.act("vault.emptyTrash", { owner })).ok) await loadItems(true);
        } }) : null);
    }
  }

  function renderItems() {
    renderMode();
    if (!items.length) {
      fill(grid, emptyState(trashMode ? "trash" : "lock", trashMode ? "Corbeille vide." : filters.q || filters.category || filters.kind || filters.span ? "Rien ne correspond à ces filtres." : "Coffre vide pour l'instant."));
    } else {
      fill(grid, items.map(tileOf));
    }
    fill(moreHolder, data && page < data.pages ? actionButton({ label: `Voir plus (${number(data.total - items.length)})`, iconName: "plus", run: () => loadItems(false) }) : null);
  }

  function renderOwners() {
    fill(ownerSelect, vaults.map((entry) => h("option", { value: entry.ownerId, text: `${entry.mine ? "Mon coffre" : entry.name ?? entry.ownerId} · ${number(entry.items)}` })));
    if (owner) ownerSelect.value = owner;
    ownerSelect.hidden = vaults.length < 2;
    deposit.element.hidden = !holder || owner !== holder;
  }

  async function loadVaults() {
    const result = await read("/api/vault/vaults");
    if (!result) return;
    vaults = result.vaults;
    holder = result.holder;
    limits = result.limits;
    if (!owner || !vaults.some((entry) => entry.ownerId === owner)) owner = holder ?? vaults[0]?.ownerId ?? null;
    renderOwners();
  }

  async function loadItems(reset) {
    if (!owner) return fill(grid, emptyState("lock", "Aucun coffre : renseigne OWNER_IDS pour avoir le tien."));
    const ticket = ++token;
    const next = reset ? 1 : page + 1;
    const params = new URLSearchParams({ owner, page: String(next) });
    if (trashMode) params.set("trash", "1");
    else for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    const result = await read(`/api/vault/items?${params}`);
    if (!result || ticket !== token) return;
    data = result;
    page = next;
    items = reset ? result.items : [...items, ...result.items];
    renderCategories();
    renderUsage();
    renderItems();
    renderOwners();
  }

  async function upload(files) {
    const category = categoryInput.value.trim();
    if (!category) return ctx.toast("Choisis une catégorie avant d'envoyer.", "error");
    const maximum = limits?.imageBytes ?? 10 * 1024 * 1024;
    let stored = 0;
    dropZone.classList.add("busy");
    try {
      for (const file of files) {
        if (!file.type.startsWith("image/")) {
          ctx.toast(`${file.name} : pas une image.`, "error");
          continue;
        }
        if (file.size > maximum) {
          ctx.toast(`${file.name} : trop lourde (${bytes(maximum)} max).`, "error");
          continue;
        }
        const lifetime = lifetimeSelect.value ? `&lifetime=${lifetimeSelect.value}` : "";
        const response = await fetch(`/api/vault/upload?category=${encodeURIComponent(category)}${lifetime}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/octet-stream", "x-yabujin": "1", "x-file-name": encodeURIComponent(file.name), "x-caption": encodeURIComponent(textInput.value.trim()) },
          body: file,
        }).catch(() => null);
        const result = response ? await response.json().catch(() => ({ ok: false, error: "Réponse illisible." })) : { ok: false, error: "Envoi interrompu." };
        if (result.ok) stored += 1;
        else ctx.toast(`${file.name} : ${result.error}`, "error");
      }
    } finally {
      dropZone.classList.remove("busy");
    }
    if (stored) {
      ctx.toast(`${stored} image${stored > 1 ? "s" : ""} rangée${stored > 1 ? "s" : ""} dans « ${category} ».`);
      await loadVaults();
      await loadItems(true);
    }
  }

  picker.addEventListener("change", () => {
    const files = [...(picker.files ?? [])];
    picker.value = "";
    void upload(files);
  });
  let depth = 0;
  deposit.element.addEventListener("dragenter", (event) => {
    event.preventDefault();
    depth += 1;
    deposit.element.classList.add("dropping");
  });
  deposit.element.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  deposit.element.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (!depth) deposit.element.classList.remove("dropping");
  });
  deposit.element.addEventListener("drop", (event) => {
    event.preventDefault();
    depth = 0;
    deposit.element.classList.remove("dropping");
    void upload([...(event.dataTransfer?.files ?? [])]);
  });

  return {
    element,
    subtitle: () => (data?.usage ? `${number(data.usage.items)} objets · ${bytes(data.usage.bytes)} · ${vaults.length} coffre${vaults.length > 1 ? "s" : ""}` : "Coffres privés : textes et images par catégorie"),
    badge: () => null,
    update(reason) {
      if (reason === "show") {
        void loadVaults().then(() => loadItems(true));
      }
    },
  };
}

import { avatar, fill, h, matches } from "../lib/dom.js";
import { bytes, duration, number } from "../lib/format.js";
import { icon } from "../lib/icons.js";
import { actionButton, card, chip, emptyState, segmented, signature } from "../lib/ui.js";

const SEEK_STEP = 10;
const MAX_ROWS_PER_FOLDER = 150;
const AUTOPLAY_KEY = "yabujin.library.autoplay";
const MEDIA_EXTENSIONS = new Set(["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "wma", "aiff", "alac", "mp4", "mkv", "webm", "mov", "avi", "m4v"]);
const ACCEPT = [...MEDIA_EXTENSIONS].map((extension) => `.${extension}`).join(",");

function extensionOf(name) {
  const dot = String(name).lastIndexOf(".");
  return dot > 0 ? String(name).slice(dot + 1).toLowerCase() : "";
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function recall(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function sendFile(file, onProgress) {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/upload");
    request.setRequestHeader("content-type", "application/octet-stream");
    request.setRequestHeader("x-yabujin", "1");
    request.setRequestHeader("x-file-name", encodeURIComponent(file.name));
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    request.addEventListener("load", () => {
      try {
        resolve({ status: request.status, ...JSON.parse(request.responseText) });
      } catch {
        resolve({ status: request.status, ok: false, error: "Réponse illisible du bot." });
      }
    });
    request.addEventListener("error", () => resolve({ ok: false, error: "Envoi interrompu." }));
    request.send(file);
  });
}

function pickAccount(accounts, wanted) {
  const online = accounts.filter((account) => account.online);
  if (online.some((account) => account.index === wanted)) return wanted;
  return (online.find((account) => account.voice) ?? online[0] ?? accounts[0])?.index ?? null;
}

function launcherCard(ctx, target) {
  const input = h("input", {
    class: "field grow",
    placeholder: "Lien YouTube, Spotify, Deezer, SoundCloud, Apple Music… ou une recherche",
    autocomplete: "off",
    spellcheck: "false",
    maxlength: 300,
    "aria-label": "Lien ou recherche",
  });
  let mode = "music";
  const accountSelect = h("select", { class: "field", "aria-label": "Compte", hidden: true });
  accountSelect.addEventListener("change", () => { target.account = Number(accountSelect.value); });
  let accountsSignature = "";

  async function launch(now) {
    const query = input.value.trim();
    if (!query) {
      ctx.toast("Colle un lien ou tape une recherche.", "warn");
      input.focus();
      return;
    }
    if (target.account === null) {
      ctx.toast("Aucun compte connecté.", "error");
      return;
    }
    const result = await ctx.act("player.play", { account: target.account, query, mode, now });
    if (result.ok) input.value = "";
  }

  const playNow = actionButton({ label: "Jouer maintenant", iconName: "resume", className: "primary", run: () => launch(true) });
  const addLater = actionButton({ label: "Ajouter à la file", iconName: "plus", run: () => launch(false) });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      (event.shiftKey ? addLater : playNow).click();
    }
  });

  const { element } = card({ title: "Lancer un son", sub: "Entrée joue tout de suite, Maj + Entrée ajoute à la file. Le bot rejoint ton vocal Discord s'il n'y est pas.", className: "launcher" },
    h("div", { class: "form" }, input, segmented([["music", "Musique"], ["video", "Vidéo"]], mode, (value) => { mode = value; }), accountSelect),
    h("div", { class: "form launcher-actions" }, playNow, addLater));

  return {
    element,
    update(accounts) {
      target.account = pickAccount(accounts, target.account);
      const next = signature(accounts.map((account) => [account.index, account.name, account.online, Boolean(account.voice)]));
      if (next !== accountsSignature) {
        accountsSignature = next;
        fill(accountSelect, accounts.map((account) => h("option", {
          value: account.index,
          text: `${account.name}${account.voice ? " · en vocal" : account.online ? "" : " · hors ligne"}`,
        })));
      }
      accountSelect.hidden = accounts.length < 2;
      if (target.account !== null) accountSelect.value = String(target.account);
    },
  };
}

function accountCard(ctx, account) {
  const index = account.index;
  const headAvatar = h("span");
  const name = h("div", { class: "card-title" });
  const place = h("div", { class: "card-sub" });
  const state = h("div");
  const nowBox = h("div");
  const queueTitle = h("div", { class: "card-title" });
  const queueList = h("div", { class: "list" });
  const volumeValue = h("output", { text: "" });
  const slider = h("input", { type: "range", class: "range", min: 0, max: 200, step: 1, "aria-label": "Volume" });
  let draggingVolume = false;
  let progress = null;
  let nowSignature = "";
  let queueSignature = "";
  let headSignature = "";
  let latest = account;

  const paint = () => {
    slider.style.setProperty("--fill", `${(Number(slider.value) / Number(slider.max)) * 100}%`);
    volumeValue.textContent = `${slider.value} %`;
  };
  slider.addEventListener("input", () => {
    draggingVolume = true;
    paint();
  });
  slider.addEventListener("change", async () => {
    await ctx.act("player.volume", { account: index, volume: Number(slider.value) });
    draggingVolume = false;
  });
  slider.addEventListener("blur", () => { draggingVolume = false; });

  function position() {
    if (!progress) return 0;
    const { track, paused, pending } = progress;
    if (pending) return pending.seconds + (paused ? 0 : (Date.now() - pending.at) / 1000);
    const elapsed = (track.elapsed ?? 0) + (paused ? 0 : (Date.now() - ctx.store.receivedAt) / 1000);
    return track.duration ? Math.min(track.duration, elapsed) : elapsed;
  }

  async function seekTo(seconds) {
    if (!progress?.seekable) return;
    const limit = progress.track.duration ? Math.max(0, progress.track.duration - 2) : Infinity;
    const target = Math.max(0, Math.min(limit, seconds));
    progress.pending = { seconds: target, at: Date.now() };
    tick();
    const result = await ctx.act("player.seek", { account: index, seconds: Math.floor(target) });
    if (!result.ok && progress) {
      progress.pending = null;
      tick();
    }
  }

  const backButton = h("button", { type: "button", class: "button icon-only", title: `Reculer de ${SEEK_STEP} s`, "aria-label": `Reculer de ${SEEK_STEP} s`, onclick: () => seekTo(position() - SEEK_STEP) }, icon("back", 18));
  const forwardButton = h("button", { type: "button", class: "button icon-only", title: `Avancer de ${SEEK_STEP} s`, "aria-label": `Avancer de ${SEEK_STEP} s`, onclick: () => seekTo(position() + SEEK_STEP) }, icon("forward", 18));
  const pauseIcon = h("span", { class: "button-icon" });
  const pauseText = h("span");
  const pauseButton = h("button", { type: "button", class: "button" }, pauseIcon, pauseText);
  pauseButton.addEventListener("click", async () => {
    if (pauseButton.classList.contains("busy")) return;
    pauseButton.classList.add("busy");
    try {
      await ctx.act(latest.player.paused ? "player.resume" : "player.pause", { account: index });
    } finally {
      pauseButton.classList.remove("busy");
    }
  });

  const controls = h("div", { class: "controls" },
    h("div", { class: "transport" }, backButton, pauseButton, forwardButton),
    actionButton({ label: "Passer", iconName: "skip", run: () => ctx.act("player.skip", { account: index }) }),
    actionButton({ label: "Stop", iconName: "stop", confirm: "Vider la file ?", className: "danger", run: () => ctx.act("player.stop", { account: index }) }),
    actionButton({ label: "Quitter", iconName: "leave", confirm: "Quitter le vocal ?", className: "danger", run: () => ctx.act("player.leave", { account: index }) }),
    h("div", { class: "volume" }, icon("volume", 19), slider, volumeValue));

  const { element } = card({ className: "player-card" },
    h("div", { class: "card-head" }, headAvatar, h("div", { class: "grow" }, name, place), state),
    nowBox, controls,
    h("div", {}, h("div", { class: "card-head" }, h("div", { class: "grow" }, queueTitle)), queueList));

  function renderHead(data) {
    const next = signature([data.name, data.avatar, data.online, data.voice, data.player.feed, data.player.feedKind, data.player.paused]);
    if (next === headSignature) return;
    headSignature = next;
    fill(headAvatar, avatar(data, 42));
    name.textContent = data.name;
    place.textContent = !data.online ? "hors ligne" : data.voice
      ? `${data.voice.place}${data.voice.others !== null ? ` · ${data.voice.others} autre${data.voice.others > 1 ? "s" : ""} dans l'appel` : ""}${data.voice.linked === false ? " · lecteur pas encore relié" : ""}`
      : "pas en vocal";
    fill(state, !data.online ? chip("Hors ligne", "rose")
      : data.player.paused ? chip("En pause", "orange")
        : data.player.feed ? chip(`${data.player.feedKind === "quran" ? "Coran" : "Défilé TikTok"} · ${data.player.feed}`, "accent")
          : data.voice ? chip("En vocal", "sky") : chip("Libre", "green"));
  }

  function bindSeek(trackBar, tip) {
    let dragging = false;
    const ratioAt = (event) => {
      const box = trackBar.getBoundingClientRect();
      return box.width ? Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) : 0;
    };
    const show = (ratio) => {
      if (!progress?.track.duration) return;
      tip.textContent = duration(ratio * progress.track.duration);
      tip.style.left = `${ratio * 100}%`;
    };
    trackBar.addEventListener("pointermove", (event) => {
      if (!progress?.seekable) return;
      const ratio = ratioAt(event);
      show(ratio);
      if (dragging) {
        progress.fillBar.style.width = `${ratio * 100}%`;
        progress.knob.style.left = `${ratio * 100}%`;
      }
    });
    trackBar.addEventListener("pointerdown", (event) => {
      if (!progress?.seekable || !progress.track.duration || event.button !== 0) return;
      dragging = true;
      progress.dragging = true;
      trackBar.classList.add("dragging");
      trackBar.setPointerCapture(event.pointerId);
      const ratio = ratioAt(event);
      show(ratio);
      progress.fillBar.style.width = `${ratio * 100}%`;
      progress.knob.style.left = `${ratio * 100}%`;
    });
    const release = (event, apply) => {
      if (!dragging) return;
      dragging = false;
      trackBar.classList.remove("dragging");
      if (progress) progress.dragging = false;
      if (apply && progress?.track.duration) void seekTo(ratioAt(event) * progress.track.duration);
    };
    trackBar.addEventListener("pointerup", (event) => release(event, true));
    trackBar.addEventListener("pointercancel", (event) => release(event, false));
    trackBar.addEventListener("keydown", (event) => {
      if (!progress?.seekable) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        void seekTo(position() + (event.key === "ArrowLeft" ? -SEEK_STEP : SEEK_STEP));
      }
    });
  }

  function renderNow(data) {
    const track = data.player.current;
    const { paused, seekable } = data.player;
    const next = signature(track ? [track.title, track.url, track.thumbnail, track.artist, track.requester, track.duration, track.live, track.mode, seekable] : []);
    if (next !== nowSignature) {
      nowSignature = next;
      if (!track) {
        progress = null;
        fill(nowBox, h("div", { class: "now" }, h("div", { class: "cover" }, icon("music", 30)),
          h("div", {}, h("div", { class: "now-title", text: "Rien en lecture" }), h("div", { class: "now-meta", text: data.voice ? "Lance un son juste au-dessus" : "Rejoins un vocal ou un appel sur Discord puis lance un son ici" }))));
      } else {
        const cover = h("div", { class: "cover" }, icon(track.mode === "music" ? "music" : "video", 30));
        if (track.thumbnail) {
          const image = h("img", { src: track.thumbnail, alt: "", referrerpolicy: "no-referrer", decoding: "async" });
          image.addEventListener("error", () => image.remove(), { once: true });
          cover.append(image);
        }
        const title = track.url
          ? h("a", { class: "now-title", href: track.url, target: "_blank", rel: "noopener noreferrer", text: track.title })
          : h("div", { class: "now-title", text: track.title });
        const fillBar = h("div", { class: "progress-fill" });
        const knob = h("div", { class: "progress-knob" });
        const tip = h("div", { class: "progress-tip" });
        const canSeek = seekable && Boolean(track.duration);
        const trackBar = h("div", {
          class: `progress-track${canSeek ? " seekable" : ""}`,
          role: canSeek ? "slider" : null,
          tabindex: canSeek ? 0 : null,
          "aria-label": canSeek ? "Position dans le titre" : null,
          title: canSeek ? "Clique ou glisse pour te déplacer" : null,
        }, fillBar, knob, tip);
        bindSeek(trackBar, tip);
        const elapsedText = h("span");
        const totalText = h("span", { text: track.live ? "direct" : duration(track.duration) });
        progress = { fillBar, knob, elapsedText, track, paused, seekable: canSeek, pending: null, dragging: false, trackBar };
        fill(nowBox, h("div", { class: "now" }, cover, h("div", { class: "grow" },
          title,
          h("div", { class: "now-meta", text: [track.artist, `demandé par ${track.requester}`, track.mode === "video" ? "Go Live" : track.mode === "camera" ? "Caméra" : null].filter(Boolean).join(" · ") }),
          h("div", { class: "progress" }, trackBar, h("div", { class: "progress-times" }, elapsedText, totalText)))));
      }
    }
    if (progress) {
      progress.track = track;
      progress.paused = paused;
      progress.pending = null;
    }
    const canMove = Boolean(progress?.seekable);
    backButton.disabled = !canMove;
    forwardButton.disabled = !canMove;
    pauseButton.disabled = !(track && (paused || seekable));
    fill(pauseIcon, icon(paused ? "resume" : "pause", 17));
    pauseText.textContent = paused ? "Reprendre" : "Pause";
    tick();
  }

  function renderQueue(data, query) {
    const items = data.player.queue.filter((item) => matches(query, item.title, item.requester, item.artist));
    const next = signature([items.map((item) => [item.title, item.requester, item.duration]), data.player.queueLength, query]);
    if (next === queueSignature) return;
    queueSignature = next;
    queueTitle.textContent = `File d'attente · ${number(data.player.queueLength)}`;
    if (!items.length) {
      fill(queueList, emptyState("journal", query && data.player.queueLength ? "Aucun titre ne correspond à la recherche." : "File vide."));
      return;
    }
    fill(queueList, items.map((item, position) => h("div", { class: "queue-row" },
      h("span", { class: "queue-index", text: String(position + 1) }),
      h("div", { class: "row-main" },
        h("div", { class: "row-title", text: item.title }),
        h("div", { class: "row-sub", text: [item.artist, item.requester].filter(Boolean).join(" · ") })),
      h("span", { class: "mono", text: item.live ? "direct" : duration(item.duration) }))));
  }

  function tick() {
    if (!progress || progress.dragging) return;
    const { track, fillBar, knob, elapsedText, trackBar } = progress;
    const shown = position();
    elapsedText.textContent = duration(shown);
    const width = track.duration ? `${Math.min(100, (shown / track.duration) * 100)}%` : track.live ? "100%" : "0%";
    fillBar.style.width = width;
    knob.style.left = width;
    trackBar.classList.toggle("paused", Boolean(progress.paused));
    if (progress.seekable) {
      trackBar.setAttribute("aria-valuemin", "0");
      trackBar.setAttribute("aria-valuemax", String(Math.round(track.duration)));
      trackBar.setAttribute("aria-valuenow", String(Math.round(shown)));
      trackBar.setAttribute("aria-valuetext", `${duration(shown)} sur ${duration(track.duration)}`);
    }
  }

  return {
    element,
    update(data, query) {
      latest = data;
      renderHead(data);
      renderNow(data);
      renderQueue(data, query);
      if (!draggingVolume && document.activeElement !== slider) {
        slider.value = String(data.player.volume);
        paint();
      }
    },
    tick,
  };
}

function libraryCard(ctx, target) {
  let folders = null;
  let loading = null;
  let listSignature = "";
  let maxUploadBytes = 512 * 1_048_576;
  let autoplay = recall(AUTOPLAY_KEY, "1") === "1";
  const list = h("div", { class: "library-list" });
  const uploads = h("div", { class: "upload-list" });
  const picker = h("input", { type: "file", multiple: true, accept: ACCEPT, hidden: true });
  const autoplaySwitch = h("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(autoplay), "aria-label": "Lancer dès l'envoi" });
  autoplaySwitch.addEventListener("click", () => {
    autoplay = !autoplay;
    autoplaySwitch.setAttribute("aria-checked", String(autoplay));
    remember(AUTOPLAY_KEY, autoplay ? "1" : "0");
  });
  const dropZone = h("div", { class: "drop-zone" },
    icon("upload", 26),
    h("div", { class: "drop-title", text: "Glisse tes mp3 ici" }),
    h("div", { class: "drop-sub", text: "ou clique pour choisir · mp3, wav, flac, m4a, ogg, mp4, mkv…" }));
  dropZone.addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    const files = [...picker.files];
    picker.value = "";
    void upload(files);
  });

  const refresh = h("button", { type: "button", class: "icon-button", title: "Actualiser la liste", "aria-label": "Actualiser la liste", onclick: () => load(true) }, icon("refresh", 18));
  const tools = h("div", { class: "library-tools" },
    h("label", { class: "toggle-line" }, autoplaySwitch, h("span", { text: "Lancer dès l'envoi" })),
    refresh);
  const { element } = card({ title: "Bibliothèque", sub: "Tes fichiers audio et vidéo, lancés dans le vocal en un clic. Double-clic sur une ligne pour jouer tout de suite.", className: "library-card", tools },
    picker, dropZone, uploads, list);

  let dragDepth = 0;
  element.addEventListener("dragenter", (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
    event.preventDefault();
    dragDepth += 1;
    element.classList.add("dropping");
  });
  element.addEventListener("dragover", (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  element.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) element.classList.remove("dropping");
  });
  element.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    element.classList.remove("dropping");
    void upload([...(event.dataTransfer?.files ?? [])]);
  });

  async function play(file, now) {
    if (target.account === null) {
      ctx.toast("Aucun compte connecté.", "error");
      return { ok: false };
    }
    return ctx.act("player.playFile", { account: target.account, file, now });
  }

  async function upload(files) {
    if (!files.length) return;
    const accepted = [];
    for (const file of files) {
      if (!MEDIA_EXTENSIONS.has(extensionOf(file.name))) ctx.toast(`${file.name} : format non pris en charge.`, "warn");
      else if (file.size > maxUploadBytes) ctx.toast(`${file.name} : trop lourd (${bytes(maxUploadBytes)} max).`, "warn");
      else if (!file.size) ctx.toast(`${file.name} : fichier vide.`, "warn");
      else accepted.push(file);
    }
    let first = true;
    for (const file of accepted) {
      const bar = h("span");
      const percent = h("span", { class: "mono", text: "0 %" });
      const row = h("div", { class: "upload-row" },
        h("div", { class: "row-main" },
          h("div", { class: "row-title", text: file.name }),
          h("div", { class: "upload-bar" }, bar)),
        percent);
      uploads.append(row);
      const result = await sendFile(file, (ratio) => {
        bar.style.width = `${Math.round(ratio * 100)}%`;
        percent.textContent = `${Math.round(ratio * 100)} %`;
      });
      row.remove();
      if (result.status === 401) {
        ctx.toast("Session fermée : rouvre le lien de la console.", "error");
        return;
      }
      if (!result.ok) {
        ctx.toast(`${file.name} : ${result.error ?? "envoi refusé"}`, "error");
        continue;
      }
      if (autoplay) {
        await play(result.file.id, first);
        first = false;
      } else {
        ctx.toast(result.message);
      }
    }
    await load(true);
  }

  function fileRow(folder, file) {
    const kindIcon = h("span", { class: "file-icon" }, icon(file.kind === "video" ? "video" : "music", 17));
    const buttons = h("div", { class: "library-actions" },
      actionButton({ label: "Jouer", iconName: "resume", className: "small primary", run: () => play(file.id, true) }),
      actionButton({ label: "File", iconName: "plus", className: "small", run: () => play(file.id, false) }),
      folder.removable ? actionButton({ label: "", iconName: "trash", className: "small danger icon-only", confirm: "Supprimer ?", run: async () => {
        const result = await ctx.act("library.remove", { file: file.id });
        if (result.ok) await load(true);
      } }) : null);
    const row = h("div", { class: "library-row", title: file.name },
      kindIcon,
      h("div", { class: "row-main" },
        h("div", { class: "row-title", text: file.name.replace(/\.[^.]+$/, "") }),
        h("div", { class: "row-sub", text: [file.folder, extensionOf(file.name).toUpperCase(), bytes(file.size)].filter(Boolean).join(" · ") })),
      buttons);
    row.addEventListener("dblclick", (event) => {
      if (event.target.closest("button")) return;
      void play(file.id, true);
    });
    return row;
  }

  function render() {
    const query = ctx.store.query;
    const next = signature([folders?.map((folder) => [folder.id, folder.files.map((file) => [file.id, file.size, file.modified])]), query]);
    if (next === listSignature) return;
    listSignature = next;
    if (!folders) {
      fill(list, emptyState("folder", loading ? "Lecture des dossiers…" : "Bibliothèque indisponible."));
      return;
    }
    const sections = [];
    for (const folder of folders) {
      const files = folder.files.filter((file) => matches(query, file.name, file.folder));
      if (!files.length && folder.removable && !folder.files.length) continue;
      const shown = files.slice(0, MAX_ROWS_PER_FOLDER);
      sections.push(h("div", { class: "library-folder" },
        h("div", { class: "library-folder-head" },
          icon("folder", 17),
          h("span", { class: "library-folder-name", text: folder.label }),
          h("span", { class: "library-folder-path mono", text: folder.path }),
          h("span", { class: "library-folder-count", text: query ? `${files.length} / ${folder.files.length}` : String(folder.files.length) })),
        files.length
          ? shown.map((file) => fileRow(folder, file))
          : h("div", { class: "library-empty", text: query ? "Aucun fichier ne correspond à la recherche." : "Aucun fichier audio ou vidéo dans ce dossier." }),
        files.length > shown.length ? h("div", { class: "library-empty", text: `${files.length - shown.length} autres fichiers : affine avec la recherche (Ctrl K).` }) : null));
    }
    if (!sections.length) fill(list, emptyState("folder", "Aucun fichier pour l'instant : glisse un mp3 au-dessus."));
    else fill(list, sections);
  }

  async function load(force = false) {
    if (loading) return loading;
    if (folders && !force) return null;
    refresh.classList.add("spinning");
    loading = (async () => {
      try {
        const response = await fetch("/api/library", { credentials: "same-origin", headers: { "x-yabujin": "1" } });
        const result = await response.json().catch(() => ({ ok: false }));
        if (result.ok) {
          folders = result.folders;
          maxUploadBytes = result.maxUploadBytes ?? maxUploadBytes;
        } else if (response.status === 401) {
          ctx.toast("Session fermée : rouvre le lien de la console.", "error");
        } else if (result.error) {
          ctx.toast(result.error, "error");
        }
      } catch {
        ctx.toast("Bibliothèque injoignable.", "error");
      } finally {
        loading = null;
        refresh.classList.remove("spinning");
        listSignature = "";
        render();
      }
    })();
    render();
    return loading;
  }

  return { element, load, render };
}

export function createPlayers(ctx) {
  const cards = new Map();
  const target = { account: null };
  const launcher = launcherCard(ctx, target);
  const library = libraryCard(ctx, target);
  const grid = h("div", { class: "grid halves" });
  const holder = h("div");
  const element = h("div", { class: "player-page" },
    h("div", { class: "page-head" }, h("h1", { text: "Lecture" }), h("div", { class: "spacer" })),
    launcher.element, holder, library.element);

  function render() {
    const accounts = ctx.store.snapshot?.accounts;
    if (!accounts) return fill(holder, emptyState("music", "En attente du bot."));
    if (!accounts.length) return fill(holder, emptyState("users", "Aucun compte connecté."));
    launcher.update(accounts);
    if (holder.firstChild !== grid) fill(holder, grid);
    const seen = new Set();
    for (const account of accounts) {
      seen.add(account.index);
      if (!cards.has(account.index)) {
        const entry = accountCard(ctx, account);
        cards.set(account.index, entry);
        grid.append(entry.element);
      }
      cards.get(account.index).update(account, ctx.store.query);
    }
    for (const [index, entry] of cards) {
      if (!seen.has(index)) {
        entry.element.remove();
        cards.delete(index);
      }
    }
  }

  return {
    element,
    subtitle: () => {
      const accounts = ctx.store.snapshot?.accounts ?? [];
      const queued = accounts.reduce((total, account) => total + account.player.queueLength, 0);
      return `${accounts.filter((account) => account.player.current).length} en lecture · ${number(queued)} titre${queued > 1 ? "s" : ""} en file`;
    },
    badge: () => null,
    update(reason) {
      if (reason === "tick") {
        for (const entry of cards.values()) entry.tick();
        return;
      }
      if (reason === "show") void library.load();
      if (reason === "query") library.render();
      if (reason === "show" || reason === "snapshot" || reason === "query") render();
    },
  };
}

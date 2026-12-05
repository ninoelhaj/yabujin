export const THEMES = ["verre-noir", "laque", "rouge", "profil", "retro", "givre", "givre-simple", "terminal", "neon", "polaris", "aurore", "blizzard", "minuit", "cristal", "sang"];

const SNOWFLAKE = /^\d{15,21}$/;
const STATUS_EMOJI = /^(?:<a?:\w{2,32}:\d{17,20}>|:\w{2,32}:|[^\p{L}\p{N}<>:\s]{1,16})$/u;
const TIKTOK_HANDLE = new RegExp("^[A-Za-z0-9_.]{2,24}$");
const SNAP_HANDLE = new RegExp("^[A-Za-z][A-Za-z0-9._-]{2,29}$");
export const TOKEN_PATTERN = /^(?:mfa\.[\w-]{20,}|[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,})$/;

export const CATEGORIES = [
  { id: "discord", label: "Comptes Discord", icon: "users", tone: "#e2b866", hero: "banniere", title: null, summary: "Tokens, owners et préfixe des commandes" },
  { id: "access", label: "Accès & serveurs", icon: "shield", tone: "#ff4d5e", hero: "banniere", title: "whitelist", summary: "Où le bot répond et comment il rejoint des serveurs" },
  { id: "replies", label: "Réponses & cartes", icon: "journal", tone: "#f2a65a", hero: "banniere", title: "commandes", summary: "Style, thème, animation et durée des réponses" },
  { id: "presence", label: "Présence", icon: "user", tone: "#e2b866", hero: "banniere", title: "etat", summary: "Ce que le compte affiche sur Discord" },
  { id: "music", label: "Musique", icon: "music", tone: "#e2b866", hero: "banniere", title: "musique", summary: "Scène, visualiseur, volume et qualité du son" },
  { id: "video", label: "Vidéo & Go Live", icon: "video", tone: "#ff4d5e", hero: "banniere", title: "stream", summary: "Encodeur, définition, images par seconde, débit" },
  { id: "queue", label: "File & limites", icon: "sliders", tone: "#f2a65a", hero: "banniere", title: "file", summary: "Taille de la file, durée max, départ automatique" },
  { id: "spam", label: "Anti-spam", icon: "ban", tone: "#ff2a36", hero: "banniere", title: "gardien", summary: "Rafales, répétitions, silences et bans automatiques" },
  { id: "tiktok", label: "TikTok", icon: "play", tone: "#ff2a36", hero: "banniere", title: "plateformes", summary: "Comptes humour, underground et actu du mode TikTok" },
  { id: "vault", label: "Coffre-fort", icon: "lock", tone: "#e2b866", hero: "banniere", title: null, summary: "Coffre privé de chaque membre : place, quotas et mots interdits" },
  { id: "dashboard", label: "Dashboard", icon: "home", tone: "#e2b866", hero: "banniere", title: null, summary: "Ce panneau : port et ouverture automatique" },
  { id: "tools", label: "Outils & chemins", icon: "tools", tone: "#a8968a", hero: "banniere", title: "ombre", summary: "ffmpeg, yt-dlp et Python sur ce PC" },
];

const integer = (key, category, label, help, fallback, min, max, unit = "", extra = {}) => ({ key, category, label, help, type: "integer", default: fallback, min, max, unit, ...extra });
const boolean = (key, category, label, help, fallback, extra = {}) => ({ key, category, label, help, type: "boolean", default: fallback, ...extra });

export const FIELDS = [
  { key: "DISCORD_TOKEN", category: "discord", label: "Token du compte principal", help: "Le compte qui fait tourner le bot. Ne le donne jamais à personne : il ouvre ton compte en entier.", type: "secret", required: true, pattern: TOKEN_PATTERN, patternHelp: "trois morceaux séparés par des points" },
  { key: "EXTRA_TOKENS", category: "discord", label: "Comptes en plus", help: "Un token par ligne. Chaque compte en plus peut tenir un vocal de plus en même temps.", type: "secret-list", pattern: TOKEN_PATTERN, max: 8 },
  { key: "OWNER_IDS", category: "discord", label: "Owners", help: "IDs Discord qui ont tous les droits, en plus des comptes du bot.", type: "ids", max: 20 },
  { key: "PREFIX", category: "discord", label: "Préfixe des commandes", help: "Ce qu'on tape avant chaque commande. Avec un mot, un espace suit : « yabujin play ».", type: "text", default: "yabujin", pattern: /^[^\s#'"`\\]{1,16}$/u, patternHelp: "1 à 16 caractères, sans espace ni guillemet", placeholder: "yabujin" },

  { key: "ALLOWED_GUILD_IDS", category: "access", label: "Serveurs autorisés", help: "Vide : tous les serveurs. Sinon, les membres ne peuvent commander que dans ces serveurs (les groupes et MP ne changent pas).", type: "ids", max: 50, emptyLabel: "tous les serveurs" },
  boolean("ALLOW_PRIVATE_CALLS", "access", "Appels privés", "Lecture dans les appels de groupe et les appels en MP.", true),
  integer("JOIN_GAP_SECONDS", "access", "Pause entre deux comptes", "Quand plusieurs comptes rejoignent un serveur avec « join ».", 20, 5, 600, "s"),
  integer("JOIN_DAILY_LIMIT", "access", "Serveurs rejoints par jour", "Par compte, avec la commande console « join ».", 5, 1, 20),

  {
    key: "REPLY_STYLE", category: "replies", label: "Style des réponses", help: "Cartes image dessinées, ou texte façon NFO pour les salons qui bloquent les images.", type: "enum", default: "image", display: "cards",
    options: [
      { value: "image", label: "Cartes image", hint: "Le thème choisi plus bas", preview: "theme:current" },
      { value: "text", label: "Texte NFO", hint: "34 colonnes, couleurs ANSI", preview: "nfo" },
    ],
  },
  { key: "REPLY_THEME", category: "replies", label: "Thème des cartes", help: "Aperçus dessinés en direct par le bot avec une vraie carte « lecture en cours ». Verre noir : affiches, verre fumé et graphe de profil. Laque : le style du dashboard (noir, or, cartes rouges) avec des pétales animés, dessiné par Edge. Rouge : cartes paysage fixes.", type: "enum", default: "laque", display: "gallery", options: THEMES.map((value) => ({ value, label: value, preview: `theme:${value}` })) },
  {
    key: "REPLY_ANIMATION", category: "replies", label: "Animation", help: "Les thèmes rouge et retro ne s'animent jamais.", type: "enum", default: "readme", display: "cards",
    options: [
      { value: "readme", label: "Page README", hint: "En-tête animé, ruban, titre chromé", image: "page" },
      { value: "mille-pattes", label: "Mille-pattes", hint: "Le mille-pattes au Draco sur la carte", image: "draco" },
      { value: "off", label: "Fixe", hint: "Cartes sans animation, plus légères", preview: "theme:current" },
    ],
  },
  boolean("DELETE_COMMANDS", "replies", "Effacer les commandes", "Le message tapé disparaît, seule la réponse reste.", true),
  integer("REPLY_TTL_SECONDS", "replies", "Durée d'une réponse", "Avant qu'elle s'efface toute seule.", 12, 3, 600, "s"),
  integer("ERROR_TTL_SECONDS", "replies", "Durée d'une erreur", "", 8, 3, 600, "s"),
  integer("NOW_PLAYING_TTL_SECONDS", "replies", "Durée de « lecture en cours »", "Au plus la durée du titre.", 30, 5, 900, "s"),
  integer("OUTGOING_PER_5S", "replies", "Messages envoyés par 5 s", "Limite par compte, pour rester discret.", 4, 1, 10),

  boolean("PRESENCE", "presence", "Présence", "Écoute en cours avec pochette, ou texte tournant au repos.", true),
  {
    key: "PRESENCE_STATUS", category: "presence", label: "Statut du compte", help: "Discord ne montre aucune activité pour un compte invisible.", type: "enum", default: "online", display: "segmented",
    options: [
      { value: "online", label: "En ligne", tone: "#e2b866" },
      { value: "idle", label: "Absent", tone: "#f2a65a" },
      { value: "dnd", label: "Ne pas déranger", tone: "#ff2a36" },
      { value: "invisible", label: "Invisible", tone: "#8a8a94" },
    ],
  },
  { key: "PRESENCE_EMOJI", category: "presence", label: "Emoji du statut", help: "Devant le texte du statut perso. Un emoji normal, ou un emoji de serveur écrit :nom: (cherché dans tes serveurs) ou <:nom:id>. Il faut Nitro sur ce compte, sinon retour au 🩸. Logo prêt à envoyer comme emoji : assets/pp/emoji-yabujin.png.", type: "text", default: ":emojiyabujin:", pattern: STATUS_EMOJI, patternHelp: "un emoji, :nom: ou <:nom:id>", placeholder: ":emojiyabujin: ou <:yabujin:123456789012345678>" },
  { key: "PRESENCE_APP_ID", category: "presence", label: "Application Discord", help: "ID d'une application « Yabujin » : pochettes et bouton dans la présence.", type: "text", default: "", pattern: SNOWFLAKE, patternHelp: "un ID Discord (15 à 21 chiffres)", placeholder: "vide : pas de pochette" },

  {
    key: "MUSIC_DISPLAY", category: "music", label: "Affichage de la musique", help: "Ce que le vocal voit pendant un son.", type: "enum", default: "camera", display: "cards",
    options: [
      { value: "camera", label: "Caméra", hint: "Scène musicale 720p : pochette, spectre, progression", image: "camera" },
      { value: "go-live", label: "Go Live", hint: "Partage d'écran, comme la vidéo", image: "miniature" },
    ],
  },
  boolean("MUSIC_VISUALIZER", "music", "Visualiseur", "Pochette nette, halo qui pulse sur les basses, spectre en barres et chrono. Coupé : onde dorée sur la scène de ta bannière.", true, { image: "scene" }),
  boolean("MUSIC_LYRICS", "music", "Paroles karaoké", "Paroles synchronisées en bas du lecteur : la ligne chantée se remplit en néon à la couleur de la pochette, la suivante attend dessous. Trouvées sur LRCLIB. Il faut le visualiseur.", true),
  boolean("MUSIC_SNOW", "music", "Neige", "Neige qui tombe derrière la pochette et les textes du lecteur. Il faut le visualiseur.", true),
  integer("CROSSFADE_SECONDS", "music", "Fondu enchaîné", "La fin d'un son se mélange au début du suivant pendant ce temps. 0 coupe le fondu.", 6, 0, 12, "s", { slider: true }),
  integer("DEFAULT_VOLUME", "music", "Volume de départ", "", 60, 1, 200, "%", { slider: true }),
  integer("SAFE_VOLUME", "music", "Volume max des membres", "Les owners peuvent monter jusqu'à 200 %.", 80, 1, 200, "%", { slider: true }),
  integer("AUDIO_BITRATE_KBPS", "music", "Débit audio", "", 160, 64, 512, "kb/s"),
  integer("MEDIA_PREFETCH", "music", "Titres préparés d'avance", "Vide : un tiers des cœurs du processeur, six au plus.", null, 1, 6, "", { defaultLabel: "auto" }),

  {
    key: "VIDEO_ENCODER", category: "video", label: "Encodeur vidéo", help: "Auto prend la carte graphique si elle le permet.", type: "enum", default: "auto", display: "segmented",
    options: [
      { value: "auto", label: "Auto" }, { value: "amf", label: "AMD" }, { value: "nvenc", label: "NVIDIA" },
      { value: "qsv", label: "Intel" }, { value: "software", label: "Processeur" },
    ],
  },
  {
    key: "VIDEO_PRESET", category: "video", label: "Vitesse d'encodage (processeur)", help: "Plus rapide : moins de charge, image un peu moins fine.", type: "enum", default: "superfast", display: "segmented",
    options: ["ultrafast", "superfast", "veryfast", "faster", "fast"].map((value) => ({ value, label: value })),
  },
  integer("VIDEO_MAX_HEIGHT", "video", "Hauteur max (paysage)", "", 720, 360, 2160, "px"),
  integer("VIDEO_PORTRAIT_MAX_HEIGHT", "video", "Hauteur max (portrait)", "Pour les vidéos verticales (TikTok).", 1280, 480, 2160, "px"),
  integer("VIDEO_FPS", "video", "Images par seconde", "", 30, 15, 60, "ips", { slider: true }),
  integer("VIDEO_BITRATE_KBPS", "video", "Débit vidéo", "", 3000, 500, 20000, "kb/s"),
  integer("PACING_MBPS", "video", "Cadence d'envoi", "Vitesse max d'envoi des paquets vers Discord.", 20, 1, 200, "Mb/s"),

  integer("MAX_QUEUE_LENGTH", "queue", "Taille de la file", "", 50, 1, 500, "titres"),
  integer("MAX_PLAYLIST_ITEMS", "queue", "Titres par playlist", "", 50, 1, 500, "titres"),
  integer("MAX_QUEUE_PER_USER", "queue", "Titres par membre", "En même temps dans la file.", 3, 1, 100),
  integer("MAX_TRACK_MINUTES", "queue", "Durée max d'un titre", "", 180, 1, 1440, "min"),
  integer("MAX_QUERY_LENGTH", "queue", "Longueur max d'une recherche", "", 300, 20, 2000, "car."),
  integer("IDLE_LEAVE_SECONDS", "queue", "Départ si rien ne joue", "", 120, 10, 3600, "s"),
  integer("ALONE_LEAVE_SECONDS", "queue", "Départ si seul dans l'appel", "", 60, 10, 3600, "s"),

  integer("SPAM_COOLDOWN_MS", "spam", "Pause entre deux commandes", "", 1500, 100, 10000, "ms"),
  integer("SPAM_BURST_LIMIT", "spam", "Rafale max", "Commandes dans la fenêtre ci-dessous.", 6, 2, 50),
  integer("SPAM_BURST_WINDOW_SECONDS", "spam", "Fenêtre de rafale", "", 10, 1, 120, "s"),
  integer("SPAM_MUTE_SECONDS", "spam", "Premier silence", "Doublé à chaque récidive.", 60, 5, 3600, "s"),
  integer("SPAM_STRIKES_BEFORE_BAN", "spam", "Silences avant le ban", "Dans la même heure.", 3, 1, 20),
  integer("SPAM_AUTO_BAN_HOURS", "spam", "Durée du ban automatique", "", 24, 1, 720, "h"),
  integer("SPAM_GLOBAL_PER_10S", "spam", "Commandes de tout le monde par 10 s", "", 15, 1, 200),
  integer("SPAM_MINUTE_LIMIT", "spam", "Commandes par minute et par membre", "", 15, 1, 200),
  integer("SPAM_REPEAT_LIMIT", "spam", "Même commande répétée", "Fois de suite avant sanction.", 3, 2, 20),
  integer("SPAM_REPEAT_WINDOW_SECONDS", "spam", "Fenêtre des répétitions", "", 60, 5, 600, "s"),


  { key: "TIKTOK_HUMOUR", category: "tiktok", label: "Comptes humour (snaps FR)", help: "Comptes qui repostent des snaps français drôles. Les vidéos IA sont écartées d'office. Vide : la sélection Yabujin (best.of.snap1, topvid_fr, antwaz, louppocrit, 100.french…).", type: "list", pattern: TIKTOK_HANDLE, patternHelp: "pseudo TikTok (lettres, chiffres, point, _)", max: 20, strip: "@", emptyLabel: "sélection Yabujin", placeholder: "pseudo" },
  { key: "TIKTOK_POURTOI", category: "tiktok", label: "Comptes « Pour toi »", help: "Gros créateurs FR, de tout : seules leurs vidéos à plus de 50 000 vues passent. Vide : la sélection Yabujin (inoxtag, squeezie, kevadams, tiboinshape, maghla, gotaga, psg, om, rmcsport…).", type: "list", pattern: TIKTOK_HANDLE, patternHelp: "pseudo TikTok (lettres, chiffres, point, _)", max: 20, strip: "@", emptyLabel: "sélection Yabujin", placeholder: "pseudo" },
  { key: "TIKTOK_SNAP", category: "tiktok", label: "Comptes Snapchat (Spotlight)", help: "Créateurs Snapchat publics : leurs vidéos Spotlight passent dans le mode TikTok. Vide : la sélection Yabujin (nkofficiel9, ludonovytch, spaggiari33, lecomic_devarez, sketchfrancais).", type: "list", pattern: SNAP_HANDLE, patternHelp: "pseudo Snapchat (lettres, chiffres, point, _ ou -)", max: 20, strip: "@", emptyLabel: "sélection Yabujin", placeholder: "pseudo" },
  { key: "TIKTOK_MUSIQUE", category: "tiktok", label: "Comptes rap", help: "Underground et rap à l'ancienne. Vide : la sélection Yabujin (8ruki33, jolagreen23, ptitesoeur, yvnnis, la.feve, raplume, keryjamesofficial, mryouofficiel, lafouine, soprano, midiminuit.officiel).", type: "list", pattern: TIKTOK_HANDLE, patternHelp: "pseudo TikTok (lettres, chiffres, point, _)", max: 20, strip: "@", emptyLabel: "sélection Yabujin", placeholder: "pseudo" },
  { key: "TIKTOK_ACTU", category: "tiktok", label: "Comptes actualité", help: "Seules les vidéos de moins de 3 jours passent, les plus vues par heure d'abord. Vide : la sélection Yabujin (hugodecrypte, brutofficiel, konbini, franceinfo…).", type: "list", pattern: TIKTOK_HANDLE, patternHelp: "pseudo TikTok (lettres, chiffres, point, _)", max: 20, strip: "@", emptyLabel: "sélection Yabujin", placeholder: "pseudo" },
  integer("TIKTOK_ACTU_SECONDS", "tiktok", "Durée max d'une actu", "Un reportage plus long est coupé tout seul à cette durée, avec un fondu.", 20, 5, 180, "s", { slider: true }),
  integer("TIKTOK_MAX_SECONDS", "tiktok", "Durée max d'une vidéo", "Hors actu : plus longue, elle est sautée automatiquement.", 180, 15, 600, "s", { slider: true }),
  integer("TIKTOK_FEED_LIMIT", "tiktok", "Vidéos gardées par compte", "Les plus récentes de chaque compte, à chaque renouvellement (10 min).", 12, 1, 30, "vidéos", { slider: true }),

  boolean("DASHBOARD", "dashboard", "Dashboard web", "Couper le dashboard le fera disparaître au prochain démarrage : pour le remettre, il faudra éditer .env à la main.", true, { warnOff: true }),
  integer("DASHBOARD_PORT", "dashboard", "Port", "Sur 127.0.0.1 seulement. Après redémarrage, la page bascule sur le nouveau port.", 7177, 1024, 65535),
  boolean("DASHBOARD_OPEN", "dashboard", "Ouvrir au démarrage", "Ouvre ce panneau dans ton navigateur à chaque lancement du bot.", false),
  boolean("VAULT", "vault", "Coffre-fort", "Chaque owner et membre de la whitelist a son coffre privé : textes et images rangés par catégorie, réponses en MP.", true),
  integer("VAULT_MAX_MB", "vault", "Place par membre", "1 024 Mo = 1 Go, images comprises. Les owners n'ont pas de limite. Pour donner plus de place à un membre : page Coffre ou « coffre place @membre 5go ».", 1024, 10, 1048576, "Mo"),
  integer("VAULT_MAX_ITEMS", "vault", "Objets par membre", "Garde-fou contre le spam de petits textes. Les owners n'ont pas de limite.", 10000, 10, 1000000, "objets"),
  { key: "VAULT_CONTACT_ID", category: "vault", label: "Contact pour plus de place", help: "ID Discord de la personne à contacter quand un coffre est plein. Elle peut aussi donner de la place avec « coffre place @membre 5go » (si elle est owner ou dans la whitelist). Vide : aucun contact.", type: "text", default: "336328104693989376", pattern: /^(\d{15,21})?$/, patternHelp: "Un ID Discord : 15 à 21 chiffres." },
  { key: "VAULT_CONTACT_NAME", category: "vault", label: "Nom du contact", help: "Le nom affiché dans « contacte … pour plus de place ».", type: "text", default: "Pawel", pattern: /^[^\n]{1,32}$/u, patternHelp: "1 à 32 caractères." },
  { key: "VAULT_BANNED_WORDS", category: "vault", label: "Mots interdits", help: "Un texte ou un nom de catégorie qui contient un de ces mots est refusé. Majuscules, accents et polices fantaisie ne comptent pas. Les owners ne sont pas filtrés.", type: "list", pattern: /^[^,\s][^,]{0,39}$/u, patternHelp: "un mot ou une expression, sans virgule", max: 100, emptyLabel: "aucun", placeholder: "mot" },
  {
    key: "VPN_CHECK", category: "tools", label: "Vérifier le VPN au lancement", help: "Avec Mullvad : au démarrage, le bot attend que Mullvad soit connecté avant de toucher internet, puis prévient dans la console si le VPN se coupe. Ton IP réelle ne part jamais vers un lien piégé.", type: "enum", default: "off", display: "segmented",
    options: [{ value: "off", label: "Non" }, { value: "mullvad", label: "Mullvad" }],
  },
  { key: "DASHBOARD_MUSIC_DIR", category: "dashboard", label: "Dossier de musique", help: "Fichiers audio et vidéo proposés dans la bibliothèque de la page Lecture. Vide : ton dossier Musique.", type: "path", default: "", placeholder: "C:/Users/toi/Music" },

  { key: "FFMPEG_PATH", category: "tools", label: "ffmpeg", help: "Chemin de ffmpeg.exe, ou juste ffmpeg s'il est dans le PATH.", type: "path", default: "ffmpeg", placeholder: "ffmpeg" },
  { key: "YTDLP_PATH", category: "tools", label: "yt-dlp", help: "Utilisé seulement si le module Python n'est pas disponible.", type: "path", default: "yt-dlp", placeholder: "yt-dlp" },
  { key: "PYTHON_PATH", category: "tools", label: "Python", help: "Pour yt-dlp en module, plus rapide.", type: "path", default: "python", placeholder: "python" },
];

export const FIELD_BY_KEY = new Map(FIELDS.map((field) => [field.key, field]));

export class SettingError extends Error {}

function list(raw) {
  return String(raw ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
}

function fail(field, message) {
  throw new SettingError(`${field.label} : ${message}`);
}

export function readValue(field, raw) {
  const defined = raw !== undefined && raw !== "";
  const text = defined ? String(raw) : "";
  switch (field.type) {
    case "secret":
      return { defined, set: defined };
    case "secret-list":
      return { defined, set: defined, count: list(text).length };
    case "boolean":
      return { defined, value: defined ? text === "true" || text === "1" : field.default, invalid: defined && !["true", "false", "1", "0"].includes(text) };
    case "integer": {
      const number = Number(text);
      const valid = defined && Number.isFinite(number) && number > 0;
      return { defined, value: valid ? number : field.default, invalid: defined && !valid };
    }
    case "enum": {
      const valid = field.options.some((option) => option.value === text);
      return { defined, value: valid ? text : field.default, invalid: defined && !valid };
    }
    case "multi":
    case "list":
    case "ids":
      return { defined, value: list(text) };
    default:
      return { defined, value: defined ? text : field.default ?? "" };
  }
}

function listOf(field, input) {
  const items = Array.isArray(input) ? input : String(input ?? "").split(/[\s,]+/);
  const cleaned = [...new Set(items.map((item) => String(item).trim()).filter(Boolean)
    .map((item) => (field.strip && item.startsWith(field.strip) ? item.slice(field.strip.length) : item)))];
  if (field.max && cleaned.length > field.max) fail(field, `${field.max} au plus.`);
  return cleaned;
}

export function normalizeValue(field, input) {
  if (input === null) {
    if (field.required) fail(field, "obligatoire, il ne peut pas être vidé.");
    return null;
  }
  switch (field.type) {
    case "boolean":
      if (typeof input !== "boolean") fail(field, "oui ou non attendu.");
      return input ? "true" : "false";
    case "integer": {
      const number = typeof input === "number" ? input : Number(String(input).trim());
      if (!Number.isInteger(number) || number < field.min || number > field.max) fail(field, `nombre entier entre ${field.min} et ${field.max}.`);
      return String(number);
    }
    case "enum":
      if (!field.options.some((option) => option.value === input)) fail(field, "choix inconnu.");
      return input;
    case "multi": {
      const values = listOf(field, input);
      for (const value of values) if (!field.options.some((option) => option.value === value)) fail(field, `« ${value} » inconnu.`);
      return values.length ? values.join(",") : null;
    }
    case "ids": {
      const values = listOf(field, input);
      for (const value of values) if (!SNOWFLAKE.test(value)) fail(field, `« ${value.slice(0, 30)} » n'est pas un ID Discord.`);
      return values.length ? values.join(",") : null;
    }
    case "list": {
      const values = listOf(field, input);
      for (const value of values) if (!field.pattern.test(value)) fail(field, `« ${value.slice(0, 40)} » : ${field.patternHelp}.`);
      return values.length ? values.join(",") : null;
    }
    case "secret": {
      const value = String(input).trim();
      if (!value) fail(field, "vide : utilise « Effacer » pour le retirer.");
      if (!field.pattern.test(value)) fail(field, `format inattendu (${field.patternHelp}).`);
      return value;
    }
    case "secret-list": {
      const values = listOf(field, input);
      if (!values.length) fail(field, "vide : utilise « Effacer » pour tout retirer.");
      for (const value of values) if (!field.pattern.test(value)) fail(field, "un des tokens a un format inattendu.");
      return values.join(",");
    }
    case "text": {
      const value = String(input).trim();
      if (!value) return null;
      if (!field.pattern.test(value)) fail(field, `format inattendu (${field.patternHelp}).`);
      return value;
    }
    case "path": {
      const value = String(input).trim();
      if (!value) return null;
      if (value.length > 400 || /[\u0000-\u001f"'`]/.test(value)) fail(field, "chemin invalide (pas de guillemets).");
      return value;
    }
    default:
      fail(field, "type inconnu.");
  }
  return null;
}

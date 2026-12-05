<p align="center">
  <img src="assets/pp/banniere.png" alt="Bannière de Yabujin : soldat au masque de crâne" width="100%">
</p>

<p align="center">
  <img src="assets/titres/yabujin.png" alt="Yabujin" width="300">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.1.0-b3122b?style=flat-square&labelColor=5c0614" alt="version 2.1.0">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.13-b3122b?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=5c0614" alt="Node 22.13 ou plus">
  <img src="https://img.shields.io/badge/discord-selfbot-b3122b?style=flat-square&logo=discord&logoColor=white&labelColor=5c0614" alt="selfbot Discord">
  <img src="https://img.shields.io/badge/plateforme-windows-b3122b?style=flat-square&labelColor=5c0614" alt="Windows">
  <img src="https://img.shields.io/badge/tests-549%20OK-b3122b?style=flat-square&labelColor=5c0614" alt="549 tests">
  <a href="https://github.com/ninoelhaj"><img src="https://img.shields.io/badge/sk8rt-profil-b3122b?style=flat-square&logo=github&logoColor=white&labelColor=5c0614" alt="Profil"></a>
</p>

---

**Yabujin** est un selfbot Discord en français. Ton compte rejoint le vocal et joue ce que les gens demandent : musique avec un lecteur animé en caméra (pochette, spectre, paroles karaoké, neige), vidéos et lives en Go Live, TikTok et Snapchat, Coran récité. Il retrouve les anciens pseudos de n'importe qui, dresse des fiches détaillées avec un graphe de relations, se protège du spam et répond par des cartes en image. Tout se règle depuis un dashboard web local.

<table>
  <tr>
    <td><img src="apercus-rouge/aide.png" alt="Carte des commandes"></td>
    <td><img src="apercus-rouge/lecture.png" alt="Carte de lecture"></td>
  </tr>
  <tr>
    <td><img src="apercus-rouge/fiche.webp" alt="Fiche info animée avec le graphe de relations"></td>
    <td><img src="apercus-rouge/file.png" alt="Carte de la file"></td>
  </tr>
</table>

<sub>Aperçus réels du thème laque (la fiche est animée), avec de fausses données.</sub>

---

<details>
<summary><b>✦ Installation</b></summary>

<br>

Récupère le projet :

```powershell
git clone https://github.com/ninoelhaj/yabujin.git
cd yabujin
```

1. Node.js 22.13 ou plus récent (SQLite intégré sans option), et ffmpeg (`winget install Gyan.FFmpeg`). Pas besoin de toucher au PATH : au démarrage, Yabujin cherche ffmpeg dans le PATH, puis dans les dossiers WinGet, Scoop, Chocolatey, `C:\ffmpeg\bin` et `vendor/ffmpeg`. Il prend le plus récent et l'indique dans la checklist. S'il voit dans le PATH un dossier ffmpeg disparu (après une mise à jour winget), il le signale.
2. yt-dlp, installé **dans le dossier du projet** (`vendor/python`). Le bot l'y trouve tout seul, quel que soit le Python par défaut :

```powershell
npm run yt-dlp
```

Relance cette commande de temps en temps : YouTube change souvent, et elle met aussi yt-dlp à jour.

Installe aussi la version `.exe` : elle sert de secours et apporte Deno, dont yt-dlp a besoin pour YouTube.

```powershell
winget install yt-dlp.yt-dlp
```

3. Dépendances :

```powershell
npm install
```

npm peut signaler « install scripts blocked » pour `node-av` et `zeromq`. C'est normal : leurs binaires Windows précompilés suffisent.

Polices du thème rouge : leurs licences interdisent de les redistribuer, elles ne sont donc pas dans le dépôt. Télécharge [Clash Display](https://www.fontshare.com/fonts/clash-display) (`ClashDisplay-Semibold.ttf`) et [Satoshi](https://www.fontshare.com/fonts/satoshi) (`Satoshi-Regular.ttf`, `-Medium`, `-Bold`, `-Black`) sur Fontshare, et Ace Records (`AceRecords-Regular.ttf`, usage personnel) sur FontSpace, puis mets les fichiers dans `assets/fonts/`. Sans elles, les cartes s'affichent en Segoe UI.

4. Configuration :

```powershell
if (-not (Test-Path -LiteralPath .env)) { New-Item -ItemType File -Path .env }
```

Remplis au minimum `DISCORD_TOKEN` et `OWNER_IDS` (l'ID de ton compte principal). `.env` est exclu de git.

5. Lancement : double-clique sur **`Yabujin.bat`**. Ça ouvre la console d'owner, qu'on peut aussi lancer avec :

```powershell
npm start
```

La console a le même style que le dashboard (noir laqué, rouge et or) :
- un bandeau encadré de rouge : « CONSOLE OWNER » en or, le logo YABUJIN (rouge, U en or), et à droite un panneau rouge coupé en diagonale par un filet doré avec YABUJIN écrit à la verticale ;
- les sections (démarrage, activité, arrêt) en pastilles rouges suivies d'un filet doré ;
- la checklist de démarrage (token, ffmpeg, yt-dlp, données, connexion à Discord, prêt) avec une pastille dorée √, orange ! ou blanche × ;
- le journal en direct, chaque ligne avec son icône dans une pastille : commandes, lectures, refus, anti-spam, arrivées et départs du vocal ;
- le lien du dashboard web (voir plus bas), en or, à ouvrir dans ton navigateur.

Tout tient dans les 78 colonnes de la fenêtre de `Yabujin.bat` et s'élargit si la fenêtre est plus grande ; sous 74 colonnes, le bandeau devient une seule ligne. Hors d'un vrai terminal (sortie redirigée, `NO_COLOR`), le texte sort sans aucun code couleur.

Les messages des gens n'y sont jamais affichés.

La fenêtre ne se ferme jamais toute seule : il faut cliquer sur la croix.
- Si le bot s'arrête pour n'importe quelle raison, il est relancé automatiquement :
  - la fenêtre affiche le code d'arrêt et le temps qu'il a tourné ;
  - la pause dure 3 s, puis double à chaque arrêt survenu en moins de 2 min (6 s, 12 s, 24 s… 5 min au plus) : un bot qui plante en boucle ne martèle pas Discord de connexions ;
  - une touche relance tout de suite, et la pause revient à 3 s dès que le bot a tenu 2 min.
- Si le problème vient du réglage (token absent ou refusé, ffmpeg introuvable), la fenêtre attend que tu corriges le `.env`, puis relance le bot quand tu appuies sur une touche.
- Si Node.js est absent ou si `npm install` n'a pas été fait, `Yabujin.bat` le dit tout de suite au lieu de boucler.
- Les erreurs inattendues ne font pas planter le bot : elles s'affichent dans la console et sont notées dans `data/crash.log`.
- En cas de coupure Discord, le bot se reconnecte tout seul.

6. Dans Discord : `yabujin wl @ami` pour autoriser des gens.

</details>

<details>
<summary><b>✦ Dashboard web</b></summary>

Un panneau d'admin s'ouvre dans ton navigateur, sur ce PC seulement. Il montre tout le bot en direct et permet d'agir sans taper de commande.

**Le look.** Laque noire, rouge et or : mêmes panneaux rouges à liseré vif que les cartes du bot (Clash Display pour les titres, Satoshi pour le texte), titres de page en serif doré, et l'accueil en grand bandeau avec le nom en or, YABUJIN écrit à la verticale et une image rouge coupée en diagonale. Des pétales rouges bordés d'or tombent doucement et une poussière dorée monte, sans bloquer aucun clic. Si Windows demande moins d'animations (Paramètres → Accessibilité → Effets visuels), le décor reste figé. La page de connexion a le même décor. Les images du bandeau (`src/dashboard/web/decor/grues.webp` et `prunier.webp`) restent sur ce PC et ne sont pas dans le dépôt : sans elles, le bandeau garde son fond rouge. Le logo est le PNG détouré `assets/pp/yabujin-sang-net.png`, sans fond.

**L'ouvrir.** Au démarrage, la console affiche l'étape `dashboard` puis un lien en or, du type `http://127.0.0.1:7177/?k=…`. Ouvre-le une fois : le navigateur garde ensuite l'accès 30 jours, et la clé disparaît de la barre d'adresse. Tape `dashboard` dans la console pour réafficher le lien et ouvrir le navigateur. `DASHBOARD_OPEN=true` l'ouvre tout seul à chaque démarrage.

**Les pages**

| Page | Contenu |
|---|---|
| Vue d'ensemble | Titres joués, commandes, avertissements et erreurs des dernières 24 h, comparés à la veille. Graphe d'activité sur 24 h ou 7 jours (survole-le pour le détail). État des comptes et derniers événements |
| Lecture | Lecteur complet (détail juste en dessous) : lancer un lien ou une recherche, se déplacer dans le titre, pause, file d'attente, volume, et la bibliothèque de tes fichiers audio et vidéo |
| Journal | Tout ce que la console affiche, en direct, avec un filtre par type (commandes, lecture, vocal, avertissements, erreurs, infos) et un bouton **Pause** |
| Accès | Whitelist, blacklist et silences anti-spam, avec noms et avatars. Ajouter ou retirer de la whitelist, blacklister pour 1 h, 24 h, 7 jours ou définitivement, débannir, lever un silence. Clique sur un ID pour le copier |
| Collecte | Profils suivis, noms relevés, relevés du jour et doublons évités. Graphe des nouveaux profils et noms par jour (14 jours). Part de chaque compte et serveurs couverts. **Explorateur** : une grande barre de recherche (touche `/`) qui fouille tous les noms, avec des filtres et des suppressions de A à Z (détail plus bas). Fiche d'une personne avec chaque nom, sa source et ses dates, boutons **Oublier ces noms** et **Ne plus relever**. Derniers relevés en direct. Boutons **Scanner maintenant** et **Sauvegarder la base** |
| Comptes | Chaque compte Discord du bot : nom, avatar, en ligne, Nitro, serveurs et les 4 derniers caractères de son token. Ajouter un compte avec son token (testé, puis connecté sans redémarrer), retirer un compte en plus, copier le profil d'un compte modèle sur les autres (détail plus bas) |
| Coffre | Tous les coffres-forts (le tien en premier), avec la place utilisée et un sélecteur **Place** pour agrandir le coffre d'un membre : grille des textes et des miniatures, recherche en direct, filtres par catégorie, type et date. Clic sur un objet pour l'ouvrir en grand, télécharger l'image, copier le texte ou le supprimer. Verrouiller ou rouvrir une catégorie, retirer une catégorie vide. Ranger dans ton coffre un texte ou des images glissées |
| Images | Toutes les images du bot au même endroit : logo, emoji du statut, logo des autres thèmes, bannière, décors prunier et grues, épines, pochette, miniature Go Live et fond du lecteur. Glisser-déposer ou **Remplacer**, **Revenir à l'ancienne** (détail plus bas) |
| Système | Mémoire, processeur, réactivité du bot, taille de la base. Versions de Node, ffmpeg et yt-dlp, encodeur, réglages actifs (sans aucun secret) et contenu de la base |
| Réglages | Tout le `.env` de A à Z, rangé en 12 catégories illustrées (voir plus bas) |

**Lecture : jouer sans passer par Discord**

- **Lancer un son** : colle un lien YouTube, Spotify, Deezer, SoundCloud, Apple Music, Twitch… ou tape une recherche. **Jouer maintenant** (ou Entrée) le lance tout de suite à la place du titre en cours, **Ajouter à la file** (ou Maj + Entrée) le met à la suite. Le choix Musique / Vidéo marche comme `play` et `video`.
- **Le vocal** : si le bot n'est pas en vocal, il rejoint le salon vocal où tu es sur Discord (un compte owner), ou ton appel en MP ou en groupe si le bot en fait partie. Si l'appel a commencé avant le démarrage du bot, le panneau demande son état à Discord (vos 10 MP et groupes communs les plus récents, 1,5 s au plus). Les appels privés suivent `ALLOW_PRIVATE_CALLS`. Sinon le panneau demande de rejoindre un vocal.
- **Se déplacer dans le titre** : clique ou glisse sur la barre de progression (une bulle montre le temps visé), ou utilise les boutons −10 s / +10 s et les flèches du clavier sur la barre. La caméra recale son chrono et sa barre.
- **Pause** : met le son en pause à la seconde près, **Reprendre** repart au même endroit. Tu peux aussi te déplacer pendant la pause. La barre passe en orange. Pas de pause ni de déplacement dans un direct ou une vidéo TikTok.
- **Présence à jour** : une pause, une reprise ou un déplacement lancé depuis le panneau met aussi à jour l'activité Discord du compte (« En pause », barre de temps recalée).
- **Vocal** : la carte du compte lit aussi l'état vocal de Discord. Si le compte est dans un salon mais que le lecteur ne l'a pas encore pris en main, elle affiche le salon avec « lecteur pas encore relié » au lieu de « pas en vocal ».
- **Bibliothèque** : liste tous les fichiers audio et vidéo de ton dossier Musique (sous-dossiers compris, réglage `DASHBOARD_MUSIC_DIR`) et ceux envoyés depuis le panneau. **Jouer**, **File**, ou double-clic sur la ligne. La recherche `Ctrl K` filtre la liste.
- **Envoyer un mp3** : glisse un ou plusieurs fichiers sur la carte (ou clique dessus pour les choisir). Ils sont copiés dans `data/envois/`. Avec **Lancer dès l'envoi**, le premier part tout de suite et les suivants vont dans la file. Formats : mp3, wav, flac, m4a, aac, ogg, opus, wma, mp4, mkv, webm, mov, avi. 512 Mo max par fichier. La corbeille supprime un fichier envoyé (jamais ceux de ton dossier Musique).
- La durée d'un fichier local est lue par ffmpeg : la barre de progression marche aussi pour tes mp3, et le titre s'affiche sans `.mp3`.

**Comptes : ajouter, retirer, synchroniser**

- **Ajouter un compte** : colle son token puis **Tester** ou **Brancher**. Le bot demande d'abord à Discord à qui il appartient (token faux ou expiré, token de bot, compte déjà branché : refusé avec un message clair). **Brancher** l'ajoute à `EXTRA_TOKENS` dans le `.env` (avec une copie de l'ancien dans `data/env-backups/`), connecte le compte tout de suite et relève ses serveurs pour la collecte. Si la connexion échoue, le token est retiré du `.env`. 8 comptes en plus au maximum.
- **Retirer** un compte en plus : il se déconnecte et son token sort du `.env`. Le compte principal ne se retire pas d'ici (change `DISCORD_TOKEN` dans les réglages).
- **Le token ne ressort jamais** : la page n'affiche que ses 4 derniers caractères, et ni le journal ni la console ne l'écrivent.
- **Synchroniser le profil** : choisis un compte modèle et ce qu'il faut copier (photo de profil, bannière, nom affiché, bio, pronoms). Les autres comptes sont mis à jour **un par un, espacés de 45 s à 1 min**, avec quelques secondes entre chaque changement, pour ne pas alerter Discord. La page suit chaque compte (fait, en partie, raté) et **Arrêter** coupe après le compte en cours.
  - La bannière et une photo animée demandent Nitro sur le compte qui les reçoit : sans Nitro, la bannière est sautée et la photo est copiée en version fixe.
  - Si Discord demande un captcha, la synchro s'arrête aussitôt : connecte-toi une fois avec ce compte dans l'appli, puis relance.
  - Le pseudo (@) ne se copie pas : Discord demande le mot de passe du compte pour le changer.
  - La synchro ne part jamais toute seule : seulement quand tu cliques.

**Images : tout remplacer sans redémarrer**

- **Une carte par image**, avec son aperçu (damier sous les images transparentes), sa taille, son poids, ce qui l'utilise et la date du dernier changement.
- **Remplacer** : glisse une image sur la carte ou clique sur **Remplacer**. PNG, JPEG, WebP, GIF ou AVIF, 15 Mo au plus. Le bot vérifie que c'est une vraie image, la tourne selon sa photo d'origine, puis la réenregistre proprement : les métadonnées (position GPS, appareil, auteur) disparaissent.
- **Mise à la bonne taille** : l'emoji du statut devient un carré 128 × 128 à fond transparent (prêt à envoyer comme emoji `emojiyabujin` sur un serveur). La miniature Go Live et le fond du lecteur sont recadrés à la taille de l'ancienne image. Les autres sont seulement réduites si elles sont très grandes. Un message prévient si une image qui devrait être transparente ne l'est pas.
- **Appliqué tout de suite** : cartes laque et rouge, logo des autres thèmes, lecteur Coran, aperçus et dashboard utilisent la nouvelle image dès le message suivant. Seul un fond du lecteur ajouté alors qu'il n'existait pas au démarrage attend le prochain lancement.
- **Revenir à l'ancienne** : les 5 dernières versions de chaque image sont gardées dans `data/images-anciennes/`. Revenir en arrière garde aussi la version actuelle, donc un second clic la remet.

**Réglages : le `.env` sans ouvrir le fichier**

- **12 catégories** : comptes Discord, accès et serveurs, réponses et cartes, présence, musique, vidéo et Go Live, file et limites, anti-spam, TikTok, coffre-fort, dashboard, outils et chemins. Chacune a son en-tête illustré avec les visuels de Yabujin.
- **Chaque réglage** affiche son nom, une explication, sa variable (`DEFAULT_VOLUME`…) et sa valeur par défaut. Le contrôle dépend du réglage : interrupteur, curseur, choix en cartes illustrées, liste d'ID en pastilles, case à cocher.
- **Thème des cartes** : les 13 thèmes s'affichent en vrai. Le bot dessine pour chacun une carte « lecture en cours » avec ton profil. Le style texte montre un vrai aperçu NFO. La musique (caméra ou Go Live) et l'animation (page README, mille-pattes) ont aussi leurs images.
- **Secrets** (tokens Discord) : jamais affichés ni envoyés à la page. On voit seulement « Enregistré » ou « Vide ». **Remplacer** colle une nouvelle valeur, **Effacer** retire un secret facultatif. Le token principal ne peut pas être vidé.
- **Enregistrer** : les modifications restent en attente (surlignées, avec une barre en bas) jusqu'au clic. Le bot vérifie chaque valeur (format, bornes, ID Discord, noms de canaux) et refuse tout le lot avec un message clair si une valeur ne va pas.
- **Écriture sûre** :
  - seules les lignes concernées changent ; tes autres lignes, l'ordre et les fins de ligne restent tels quels ;
  - chaque valeur est relue par le lecteur `.env` de Node avant l'écriture ;
  - une copie de l'ancien `.env` part dans `data/env-backups/` (les 10 dernières) ;
  - l'écriture est atomique : un plantage en plein milieu ne laisse jamais de fichier à moitié écrit.
- **Si le `.env` a été modifié à la main** pendant que la page était ouverte, l'enregistrement est refusé : **Relire le .env** recharge sans perdre tes modifications en cours.
- **Redémarrage** : les réglages enregistrés s'appliquent au prochain démarrage. Un bandeau orange les compte, et **Redémarrer maintenant** relance le bot (Yabujin.bat le rouvre tout de suite, sans pause). La page attend puis se reconnecte toute seule. Si tu as changé `DASHBOARD_PORT`, elle bascule sur le nouveau port. Lancé avec `npm start`, le bot ne peut pas se relancer seul : le panneau le dit.
- **Recherche** (`Ctrl K`) : trouve un réglage dans toutes les catégories (« volume », « token », `SPAM_`…).
- Les lignes du `.env` que le panneau ne connaît pas sont gardées et listées dans « Outils & chemins ».

- **Recherche** (`Ctrl K`) : filtre la page ouverte (journal, membres, file). `Échap` l'efface.
- **Menu** : le bouton en haut de la barre la réduit à une colonne d'icônes. Le choix est retenu.
- **Actions sensibles** (retirer, stop, quitter) : un premier clic arme le bouton (« Confirmer ? »), un second dans les 5 s valide.
- Chaque action s'affiche aussi dans la console et le journal, signée « dashboard ».
- Les compteurs et graphes sont gardés 7 jours dans la base : ils survivent aux redémarrages. Le journal détaillé garde les 600 derniers événements en mémoire.
- Si le bot redémarre, la page se reconnecte toute seule.

**Sécurité**
- Le serveur n'écoute que sur `127.0.0.1` : il est invisible depuis le réseau, le téléphone ou internet.
- L'accès demande la clé de `data/dashboard.key`, créée au premier lancement. Pour couper tous les accès déjà donnés, supprime ce fichier et relance le bot : une nouvelle clé est créée.
- Le cookie de session est `HttpOnly` et `SameSite=Strict`, et ne contient pas la clé.
- Les requêtes qui viennent d'un autre site, d'une autre adresse (anti DNS rebinding) ou sans l'en-tête du panneau sont refusées.
- Les corps de requête sont limités à 4 Ko, et seule une liste fermée d'actions est acceptée, chacune vérifiée (ID Discord, compte, volume, durée, position).
- Les routes de la collecte (`/api/collect/search`, `person`, `recent`, `stats`) ne font que lire, avec la même session. Le scan, la sauvegarde et l'oubli passent par la liste fermée d'actions.
- Les images ne s'envoient que par `/api/images/<image>` (même session, même en-tête, même origine), dans une liste fermée de 10 images : aucun nom de fichier ne vient de la page. Les comptes se lisent par `/api/accounts` (sans aucun token) et se modifient seulement par la liste fermée d'actions.
- Les envois de fichiers ne passent que par `/api/upload`, avec les mêmes protections (cookie, en-tête du panneau, même origine). Le nom est nettoyé (pas de dossier, pas de nom réservé Windows), seuls les formats audio et vidéo sont acceptés, la taille est comptée pendant l'envoi et un fichier coupé ou trop lourd est effacé.
- La bibliothèque ne lit que son dossier Musique et `data/envois/` : un chemin qui en sort (`..`, chemin absolu, lecteur) est refusé.
- La page interdit tout script externe (CSP stricte), n'insère jamais de HTML venant des données, et n'ouvre que des liens `http` ou `https`.
- Le token Discord et le contenu du `.env` ne sortent jamais vers la page.
- Si le port est déjà pris (un autre Yabujin ouvert), la console le dit et le bot continue sans dashboard.

</details>

<details>
<summary><b>✦ Plateformes</b></summary>

<br>

Mesuré le 19/11/2026 sur de vrais liens, du lien jusqu'au premier paquet audio et vidéo prêt pour Discord :

| Source | Morceau | Album / playlist | 1er son | Comment |
|---|:---:|:---:|---|---|
| YouTube, YouTube Music | ✦ | ✦ | ~7 s | direct. Environ 4 s sont une attente imposée par YouTube avant que le flux soit valide |
| Recherche texte | ✦ | | ~9 s | premier résultat YouTube |
| SoundCloud | ✦ | ✦ | ~1,3 s | direct, recherche avec `sc:` |
| Spotify | ✦ | ✦ | ~10 s | titre et artiste lus sur Spotify (0,2 s), lecture via YouTube Music |
| Apple Music | ✦ | ✦ | ~10 s | via l'API iTunes, lecture via YouTube Music |
| Deezer | ✦ | ✦ | ~10 s | via l'API Deezer, lecture via YouTube Music |
| Dailymotion | ✦ | | | direct (demande `curl-cffi`) |
| Twitch | ✦ | ✦ | ~1,5 s | lives, VOD, clips, `twitch:nom` (testé le 04/12/2026) |
| Kick | ✦ | ✦ | ~0,8 s | lives, VOD, clips, `kick:nom` (testé le 04/12/2026) |
| Mixcloud, TikTok, X, Reddit… | ✦ | | | direct (pas testé un par un) |
| Tidal, Amazon Music, autres | ✦ | | | titre de la page, puis recherche (pas testé) |
| Liens directs mp3, mp4, m3u8, radios | ✦ | | | direct |
| Vimeo | ✖ | | | exige maintenant un compte connecté |
| Bandcamp | ✖ | | | bloqué en ce moment par un défi anti-bot du site (peut revenir après une mise à jour de yt-dlp) |

- Spotify, Apple Music et Deezer chiffrent leur audio (DRM) : personne ne peut le lire directement. Yabujin récupère donc le titre et l'artiste, puis joue la même chanson depuis YouTube Music. Dans de rares cas, ce n'est pas exactement la même version.
- Une playlist ajoute jusqu'à `MAX_PLAYLIST_ITEMS` titres (50 par défaut). Un membre est limité à `MAX_QUEUE_PER_USER` titres en file.
- Le titre suivant est préparé pendant la lecture du titre en cours. L'attente YouTube est donc déjà passée quand il démarre, et seul le premier titre la subit.
- La plaque « Lecture » s'affiche dès que le titre est trouvé, avant la fin de l'attente YouTube.

**Twitch et Kick**
- `yabujin video twitch:zerator` ou `yabujin video kick:westcol` lance le live de la chaîne. Les liens sans `https://` (`kick.com/westcol`) marchent aussi.
- Avec `play`, seul le son du live est joué.
- Live hors ligne : « Ce live est hors ligne pour le moment. » VOD réservée aux abonnés : « Vidéo réservée aux abonnés de la chaîne. »
- Un live est relu juste avant de démarrer s'il attendait dans la file depuis plus d'une minute : le lien est toujours frais.
- Un live s'arrête au bout de `MAX_TRACK_MINUTES` minutes (180 par défaut), comme tout le reste. Une VOD plus longue est refusée aux membres.
- Twitch peut afficher sa pub d'ouverture au début d'un live : elle vient de Twitch, pas du bot.
- Les lives Twitch et Kick arrivent en playlist HLS envoyée par morceaux. Le bot ne demande pas à ffmpeg de « reconnecter le flux » sur ces playlists : depuis ffmpeg 9, cette option lui fait relire la playlist sans fin et le live ne démarre jamais. La reconnexion reste active pour les flux classiques (YouTube, SoundCloud, radios).

</details>

<details>
<summary><b>✦ Commandes</b></summary>

<br>

Tape `yabujin`, un espace, puis la commande : `yabujin play nom du son`. Les majuscules ne comptent pas, et `yabujin` seul affiche l'aide.

**Où ça marche**

| Endroit | Lecture (`play`, `video`, `join`) | Autres commandes |
|---|---|---|
| Serveur | ✦ dans ton salon vocal | ✦ |
| Appel de groupe | ✦ si tu es dans l'appel | ✦ |
| Appel en MP | ✦ si tu es dans l'appel | ✦ |

- Le bot ne **lance jamais d'appel** lui-même : sinon le groupe se mettrait à sonner. Lance l'appel, puis tape la commande dans la conversation du groupe ou du MP.
- Go Live, musique, volume et file marchent pareil partout.
- Un compte Discord ne peut être que dans un seul vocal ou appel à la fois.
- En groupe et en MP, Discord ne laisse pas supprimer les messages des autres : seules les commandes du compte lui-même sont effacées.
- Le bot quitte le vocal tout seul s'il y reste seul pendant `ALONE_LEAVE_SECONDS` secondes.

**Musique** (membres)

| Commande | Raccourci | Effet |
|---|---|---|
| `yabujin play <titre ou lien>` | `p` | Joue une musique (stéréo, son façon Voicemeeter, fondu enchaîné, volume sûr) |
| `yabujin video <titre ou lien>` | `v` | Joue une vidéo ou un live (Twitch, Kick) en Go Live |
| `yabujin tiktoklive <pseudo ou lien>` | | Diffuse un live TikTok public |
| `yabujin tiktok` | | Mode TikTok : rejoint le vocal en caméra et enchaîne le meilleur du « pour toi » (snaps FR, gros créateurs, rap, Spotlight, actu), sans fin. Retape pour arrêter |
| `yabujin quran [sourate, récitateur, live]` | `coran` | Mode Coran : rejoint le vocal en caméra et enchaîne sourates et passages des plus belles voix, son tiré de la base coranique mp3quran. Retape pour arrêter |
| `yabujin skip` | `s` | Passe au suivant (un membre ne passe que ses titres) |
| `yabujin queue` | `q` | Titre en cours avec progression, puis la suite |
| `yabujin vol <0-80>` | | Volume (jusqu'à 200 pour un owner). `vol` seul affiche le volume |
| `yabujin join` | | Rejoint ton vocal |

**TikTok** (membres)

- `yabujin tiktoklive @pseudo` lance le live public d’un compte. Un lien `/live` ou un lien de partage du live fonctionne aussi.
- `yabujin tiktok` lance le **mode TikTok** : une seule commande, le bot rejoint ton vocal et fait défiler les vidéos tout seul, sans fin. Retape-la pour arrêter (celui qui l'a lancé, ou un owner). N'importe quel membre peut taper `skip` pour passer une vidéo. `stop` (owner) arrête tout et fait quitter le vocal.
- **En caméra** : tout le monde voit les vidéos directement dans le vocal, sans cliquer sur « Regarder le stream ». La vidéo verticale est posée nette à gauche, avec des coins arrondis, sur un fond fait d'elle-même floutée. Rien n'est rogné. À droite, un panneau affiche la plateforme (« TIKTOK » ou « SNAPCHAT », sans préciser le genre), le @compte, la légende sans le mur de hashtags, les vues, l'ancienneté, une barre de progression et un chrono.
- **Cinq catégories en alternance** :
  - **snaps FR drôles** repostés sur TikTok (best.of.snap1, topvid_fr, antwaz, fainetour, hmi_dehka, louppocrit, 100.french, 1jour1snapfrr, plus micro2rouen et charly.bse) ;
  - **« pour toi »**, de tout mais du bon : gros créateurs FR (Inoxtag, Squeezie, Kev Adams, Tibo InShape, Maghla, Gotaga, McFly & Carlito), foot (PSG, OM, RMC Sport) ;
  - **rap** : underground (8ruki, Jolagreen23, Ptite Soeur, Yvnnis, La Fève, Raplume) et à l'ancienne (Kery James, Mister You, La Fouine, Soprano, midiminuit) ;
  - **snaps Snapchat** (Spotlight publics d'humour : nkofficiel9, ludonovytch, spaggiari33, lecomic_devarez, sketchfrancais) ;
  - **actu** (HugoDécrypte, Brut, Konbini, Loopsider, franceinfo, TF1 Info, BFM, Le Parisien, Le Monde, Le Figaro, AFP).

  Les listes se changent dans le dashboard (Réglages → TikTok).
- **Que du bon** : une vidéo doit avoir déjà marché pour passer : 50 000 vues au moins en « pour toi », 20 000 en snaps FR, 10 000 en actu, 5 000 en Spotlight, 1 000 en rap (l'underground fait moins de vues). Parmi ce qui reste, le bot pioche dans le haut du classement.
- **Pas d'IA** : aucun compte de vidéos générées n'est dans la sélection. En plus, toute vidéo dont la légende parle d'IA (#ia, #ai, #sora, « clip en IA », « généré par IA », « intelligence artificielle »…) est écartée d'office.
- **Pas de faux ni de cringe** : les légendes d'appât (« attends la fin », « regarde jusqu'à la fin », « partie 2 », « suite en commentaire », « like si… ») et les vidéos marquées #fake, #scripted, « mise en scène » sont écartées.
- **Pas de pub déguisée** : codes promo, « lien en bio », concours, bandes-annonces (« billetterie », « au cinéma le… »), annonces de concert (« rdv le… », « en tournée ») sont retirés.
- **Snapchat** : le bot lit la page publique de chaque créateur (snapchat.com/@pseudo), sans compte ni connexion. Ce n'est pas une source officielle : si Snapchat change sa page, seuls les snaps s'arrêtent, le reste continue.
- **Pertinence** : les vidéos sont classées par vues par heure depuis leur sortie. Les actus de plus de 3 jours sont écartées. Les sons sortis depuis moins de 3 jours passent devant. Pour l'humour et le « pour toi », c'est la popularité qui compte.
- **Jamais deux fois la même** : une vidéo vue n'est pas reproposée pendant 14 jours, même après un redémarrage. Si tout a été vu, le mode reprend les moins récentes au lieu de s'arrêter.
- **Tri automatique** : la durée est lue dans le fichier. Une vidéo de plus de 3 min (`TIKTOK_MAX_SECONDS`) est sautée, tout comme une vidéo cassée ou supprimée. Une autre vidéo de la même catégorie prend sa place, pour garder l'alternance.
- **Actu courte** : un reportage n'est jamais sauté pour sa longueur, il est **coupé tout seul à 20 s** (`TIKTOK_ACTU_SECONDS`), avec un fondu au noir et une baisse du son sur la dernière demi-seconde. La barre de progression va jusqu'à 0:20.
- **Fluide** : la vidéo suivante est téléchargée (en 0,1 s environ, par le lien direct de TikTok) et préparée pendant que la vidéo en cours passe. yt-dlp ne sert qu'en secours. Aucun message n'est posté dans le salon à chaque vidéo : la caméra suffit.
- **Léger** : environ un tiers de cœur de processeur en 720p à 30 i/s. Les vidéos sont effacées après lecture.

**Coran** (membres)

- `yabujin quran` (ou `coran`) lance le **mode Coran** : le bot rejoint ton vocal, passe en caméra et enchaîne tout seul des récitations, sans fin. Retape `quran` pour arrêter (celui qui l'a lancé, ou un owner). N'importe quel membre peut taper `skip` pour passer à la suivante.
- **Choisir** :
  - `quran` seul : tirage libre, environ 85 % de sourates et 15 % de passages (Ayat al-Kursi, fin d'Al-Baqara) ;
  - `quran mulk`, `quran 67`, `quran sourate yasin`, `quran ar-rahman`, `quran kursi`, `quran baqara` : toujours ce passage, avec des voix qui tournent ;
  - `quran sudais`, `quran maher`, `quran alafasy`, `quran husary`, `quran abdelbasset` (ou le nom en arabe) : toujours cette voix, sur des sourates qui tournent ;
  - `quran live` : le direct de La Mecque (Masjid al-Haram), pris uniquement sur la chaîne officielle vérifiée KSA Qur'an TV, quand elle est en ligne.
- **D'où vient le son : la base coranique mp3quran.net**. Ce sont les fichiers de sourates complets, par récitateur, que des millions d'applis coraniques utilisent. Le bot ne cherche plus rien sur YouTube pour les récitations : il construit lui-même l'adresse du fichier (`https://cdn.mp3quran.net/audio/<dossier du récitateur>/<numéro>.mp3`).
  - **Pourquoi** : sur YouTube, de la magie ou des incantations peuvent être cachées dans le son d'une vidéo au titre parfait, et aucun filtre ne peut écouter le son. Ici, chaque fichier *est* la sourate demandée, dans la récitation Hafs (murattal) du récitateur. Rien d'autre ne peut passer.
  - **Figé dans le code** : le dossier de chaque voix est écrit en dur, vérifié à la main (bonne voix, récitation Hafs complète). L'adresse est contrôlée avant chaque lecture : un dossier ou un numéro trafiqué est refusé. Le bot n'appelle pas l'API de mp3quran pendant qu'il tourne.
  - **Passages découpés au verset près** : Ayat al-Kursi (2:255) et la fin d'Al-Baqara (2:285-286) sont coupés dans le fichier d'Al-Baqara grâce au minutage officiel de mp3quran, recopié dans le code et vérifié sur le signal (chaque coupe tombe dans la pause entre deux versets), avec un quart de seconde de marge avant et un peu après.
  - **Pas de douâs** : la base ne contient que le Coran. `quran dua` répond que les douâs n'y sont pas.
  - **Le direct reste à part** : `quran live` est le seul contenu YouTube. Il ne vient que de la chaîne officielle de l'État saoudien (identifiant fixe), avec le badge vérifié revérifié juste avant de jouer, et un filtre anti-magie sur le titre, les tags et la description.
- **Les voix** (19) : Mishary Alafasy, Abdul Rahman Al-Sudais, Maher Al-Muaiqly, Yasser Al-Dosari, Saad Al-Ghamdi, Abdul Basit Abdul Samad, Muhammad Siddiq Al-Minshawi, Mahmoud Khalil Al-Husary, Islam Sobhi, Raad Al-Kurdi, Nasser Al-Qatami, Hazza Al-Balushi, Bandar Baleela, Abdullah Al-Juhany, Saud Al-Shuraim, Ahmed Al-Ajmi, Idris Abkar, Muhammad Al-Luhaidan, Muhammad Al-Muhaisni. 33 sourates parmi les plus écoutées (Al-Kahf, Ya-Sin, Ar-Rahman, Al-Waqi'a, Al-Mulk, Juz Amma…).
  - Passages (Kursi, fin d'Al-Baqara) chez 13 voix. Pas chez Maher, Sobhi, Balushi, Luhaidan et Muhaisni (pas de minutage officiel), ni chez Juhany (minutage décalé par rapport à son fichier).
  - Hazza Al-Balushi n'a pas Al-Hashr dans la base : le bot ne la lui demande jamais.
  - Absents de la base, donc refusés avec la raison : Abdulrahman Mossad, Omar Hisham.
- **En caméra** : fond bleu nuit avec un motif d'étoiles à huit branches dorées en filigrane, une onde dorée qui suit la voix, le logo Yabujin en haut à droite, et en bas : le nom de la sourate en arabe, son nom et sa traduction en français, le récitateur en latin et en arabe, une barre de progression dorée et le chrono (durée lue dans le fichier). Pour le direct : la vidéo de La Mecque en plein écran, sans barre. Le son n'est pas modifié (pas de 8D ni d'effet).
- **Plus de 40 min** (ou plus que la limite de durée du `.env`) : la récitation est sautée plutôt que coupée.
- **Jamais deux fois de suite** : le bot évite les voix et sourates entendues juste avant. Si un fichier ne répond pas, il en prend un autre (5 essais), sinon il le dit : « Aucune récitation disponible pour l'instant sur mp3quran ».
- Aucun message n'est posté à chaque récitation : la caméra suffit. Le dashboard affiche « Coran · pseudo » sur la carte du compte, et la présence Discord affiche 📖 avec la sourate et le récitateur.

**Profils** (membres)

| Commande | Effet |
|---|---|
| `yabujin info @user` | Fiche complète en grande image, avec le graphe des relations (`infos`, `whois`, `ui` ; sans rien : la tienne). `whois` suivi d'un domaine ou d'une IP fait une recherche réseau (voir plus bas) |
| `yabujin info <pseudo>` | Recherche dans tous les noms vus par le bot : la fiche du résultat le plus probable, avec la liste des autres résultats |
| `yabujin info <id>` | Fiche d'un compte par son ID, même hors serveur |
| `yabujin prevnames @user` | Anciens pseudos, noms affichés et surnoms (`pn` en raccourci, sans @user : les tiens) |
| `yabujin pp [@user] [serveur]` | Photo de profil en grand (`avatar`, `av`, `pfp`). Avec `serveur` : la photo propre à ce serveur |
| `yabujin banniere [@user]` | Bannière du profil (`banner`, `bn`) |
| `yabujin id [@user]` · `yabujin age [@user]` | ID du compte et date exacte de création |
| `yabujin roles [@user]` | Ses rôles sur ce serveur, du plus haut au plus bas, avec leur couleur et sa date d'arrivée |
| `yabujin serveur` | Infos du serveur : membres, salons, rôles, emojis, boosts, date de création, propriétaire, avec son icône (`si`) |
| `yabujin emoji <:emoji:>` | Un emoji de serveur en grand, en fichier (5 au plus, ou ceux du message auquel tu réponds) |
| `yabujin couleur #e10613` | Un carré de la couleur, son code RGB et le nom de couleur le plus proche |
| `yabujin whois exemple.fr` · `yabujin whois 1.1.1.1` | Registre public (RDAP) : pour un domaine, bureau d'enregistrement, dates, statut et serveurs DNS ; pour une IP, comme `ip`. Un pseudo ou une mention donne la fiche Discord comme avant |
| `yabujin dns exemple.fr` | Enregistrements A, AAAA, CNAME, MX, NS et TXT |
| `yabujin ip 1.1.1.1` | Réseau, organisation, bloc d'adresses, pays d'enregistrement et nom inverse. Les adresses privées sont refusées |
| `yabujin url <lien>` | **Vérifie un lien suspect sans l'ouvrir** (`lien`, `scan`) : liens de traçage d'IP connus (grabify, iplogger…), raccourcisseurs, faux sites qui imitent Discord, Steam, PayPal… (même avec des chiffres ou des lettres d'autres alphabets), @ piégé, adresse IP, extensions à risque, mots d'appât (nitro, gift…) et âge du site lu au registre. Verdict : dangereux, suspect ou rien de louche vu. Le bot n'interroge que le registre officiel, jamais le site, donc ton IP ne part pas chez le piégeur |
| `yabujin invite <lien>` | Le serveur derrière une invitation Discord (nom, date de création, membres et en ligne, salon d'arrivée, expiration), **sans le rejoindre** |
| `yabujin snowflake <id>` | Date exacte de création de n'importe quel ID Discord (compte, serveur, salon, message, rôle), avec son type si le compte le connaît (`sf`) |
| `yabujin decode <texte>` | **Décode tout seul** base64, hexadécimal, binaire, adresse encodée ou morse, même en plusieurs couches, et dit lesquelles (`dec`, `auto`) |
| `yabujin b64` · `hex` · `bin` · `urlenc` · `morse` · `rot13` | Encoder un texte. Pour décoder : `b64d`, `hexd`, `bind`, `urldec`, `morsed` (ROT13 se décode avec ROT13) |
| `yabujin cesar 3 <texte>` · `yabujin cesar <texte>` | Chiffre de César avec un décalage, ou les 25 décalages d'un coup pour le casser |
| `yabujin vrai <texte>` | **Démasque** un texte piégé : polices fantaisie, petites capitales, caractères invisibles et zalgo remis en lettres normales (les accents restent) |
| `yabujin unicode <texte>` · `yabujin ascii <texte>` | Chaque caractère avec son code et son alphabet : repère un « а » cyrillique caché dans un mot latin |
| `yabujin hash <texte>` | Empreintes MD5, SHA-1, SHA-256 et SHA-512 |
| `yabujin qr <texte>` | QR code en image PNG (900 caractères au plus) |
| En réponse à un message | `info`, `prevnames`, `pp`, `banniere`, `id` et `roles` sans @user visent **la personne à qui tu réponds** (jamais le bot lui-même) |

**Coffre-fort** (owners et membres, chacun le sien ; `vault`, `coffre` ou `cf`). `vault` se tape aussi **sans le préfixe** : `vault add mon texte` suffit. Pour éviter les faux départs dans une conversation, ça ne marche que si le mot suivant est une vraie commande du coffre (`add`, `cherche`, `supprime`…), un numéro, une mention ou rien du tout : « vault c'est trop bien » est ignoré. Les gens hors whitelist sont ignorés sans bruit dans la console.

| Commande | Effet |
|---|---|
| `yabujin coffre` | Tes catégories, avec le nombre d'objets, ta place (par exemple 230 Mo sur 1 Go) et l'état de chaque verrou. Coffre vide : le mode d'emploi |
| `yabujin vault add <texte>` | **La commande à retenir.** Range un texte, ou les images jointes (10 au plus, le texte devient leur légende) : texte et image sont reconnus tout seuls et rangés dans « Textes » ou « Images ». En réponse à un message, range ses images ou son texte |
| `yabujin vault add #idées <texte>` | Facultatif : range dans une catégorie à toi |
| `yabujin coffre <catégorie> <texte>` | Raccourci pour ranger directement dans une catégorie. Catégorie de plusieurs mots entre guillemets : `"mes idées"` |
| En réponse à un message : `yabujin coffre <catégorie>` | Range les images de ce message, ou son texte |
| `yabujin coffre <catégorie>` · `yabujin coffre <n°>` | Ouvre une catégorie, ou un objet par son numéro |
| `yabujin coffre liste [catégorie] [images\|textes] [24h\|7j\|30j] [page 2]` | Parcourt avec des filtres, 12 objets par page, avec les miniatures des images |
| `yabujin coffre cherche <mots>` | Cherche dans les textes et les noms de catégorie |
| `yabujin coffre 2h <catégorie> <texte>` | Objet éphémère : il s'efface tout seul après ce délai (`30min`, `2h`, `24h`, `7j`…, de 5 min à 365 jours) |
| `yabujin coffre supprime <n°>` | Met un objet à la corbeille, récupérable 30 jours. Avec un nom de catégorie vide : retire la catégorie |
| `yabujin coffre corbeille` · `yabujin coffre corbeille vide oui` | Les objets supprimés, avec le temps qu'il leur reste · vider la corbeille pour de bon |
| `yabujin coffre restaure <n°>` | Remet un objet de la corbeille à sa place |
| `yabujin coffre partage <n°> @ami` | Envoie une copie de l'objet en MP à un ami qui utilise le bot (3 personnes au plus, 10 partages par heure). Il le garde en répondant avec `coffre <catégorie>` |
| `yabujin coffre export [catégorie]` | Ton coffre (ou une catégorie) en .zip dans tes MP, avec un sommaire.txt. Un export toutes les 10 min |
| `yabujin coffre verrou <catégorie>` · `deverrou <catégorie>` | Met une catégorie en lecture seule, ou la rouvre |
| `yabujin coffre place` · `yabujin coffre aide` | Ta place utilisée et ta limite · le mode d'emploi |
| `yabujin coffre @user [liste…]` | Owners seulement : ouvre le coffre d'un membre |
| `yabujin coffre place @user 5go` · `… défaut` | Owners et contact (Pawel) : donne plus de place à un membre, ou remet la place par défaut |

**Owner**

| Commande | Effet |
|---|---|
| `yabujin stop` | Arrête tout, vide la file et quitte le vocal |
| `yabujin wl @user` · `yabujin unwl @user` | Ajoute ou retire de la whitelist. `wl` seul : la liste |
| `yabujin bl @user [30m\|2h\|1d] [raison]` · `yabujin unbl @user` | Blacklist (définitive sans durée). `bl` seul : la liste |
| `yabujin delnames @user` | Efface ses anciens pseudos |
| `yabujin clean [n]` | Efface les n derniers messages du bot (20 par défaut, 50 max) |
| `yabujin status` | Temps en ligne, ping, mémoire, file, listes |
| `yabujin join <id du salon>` | Rejoint un salon précis |

| Rôle | Qui |
|---|---|
| Owner | le compte lui-même et `OWNER_IDS` |
| Membre | utilisateurs whitelistés |
| Blacklisté | ignoré en silence, même s'il est whitelisté |
| Autres | ignorés en silence |

</details>

<details>
<summary><b>✦ Fiches info, prevnames et graphe</b></summary>

<br>

**Prevnames** : `yabujin prevnames @user`
- Le bot retient chaque pseudo, nom affiché et surnom de serveur qu'il voit, avec sa date de première et de dernière apparition.
- Il les relève quand quelqu'un écrit ou modifie un message, réagit, commence à écrire, change de nom, arrive sur un serveur ou entre dans un vocal, et quand une fiche est ouverte.
- Chaque nom garde sa source : la façon dont il a été vu la première fois (message, vocal, arrivée, réaction, frappe, fiche, scan…).
- Seuls les noms sont gardés, jamais les messages.

**Collecte sans trou**
- **Scans** : au démarrage, le bot enregistre tous les profils déjà connus. Il recommence 5 s après chaque reconnexion à Discord, puis toutes les 2 h. Quand un compte rejoint un serveur, il relève aussitôt les membres déjà visibles. Les scans passent par lots de 2 000 profils pour ne jamais bloquer le bot (64 000 profils relevés sans gêner la musique).
- **Rien ne se perd à l'écriture** : si la base refuse une écriture (fichier verrouillé, disque plein), les relevés attendent en mémoire (50 000 au plus) et le bot réessaie après 1 s, puis 2 s, 4 s… jusqu'à 1 min. À l'arrêt, ce qui attend encore est gardé dans `data/prevnames-attente.json` et repris au lancement suivant.
- **Sauvegarde quotidienne** : une fois par jour, une copie de la base est faite dans `data/sauvegardes/quotidiennes/` (`yabujin-AAAA-MM-JJ.db`), sans arrêter le bot. Chaque copie est vérifiée par SQLite avant d'être gardée, et seules les 7 dernières restent (environ 35 Mo chacune aujourd'hui).
- **Contrôle dans le dashboard** : la page Santé a une carte « Collecte » avec les relevés du jour par source, le dernier événement reçu, le dernier scan (raison, profils vus, écrits), ce qui attend d'être écrit et la dernière sauvegarde. Une pastille verte dit que tout tourne ; elle passe à l'orange après 15 min sans rien recevoir ou si la sauvegarde rate, et au rouge si des relevés attendent d'être écrits.
- **Plusieurs comptes, une seule collecte** : tous les comptes écrivent dans la même base, et un seul coordinateur les gère.
  - Un relevé capté par deux comptes en même temps (même vocal, même message) n'est écrit qu'une fois. Le dashboard compte ces doublons évités.
  - Quand les comptes sont dans des serveurs différents, chaque surnom est gardé avec son serveur : la collecte réunit ce que chaque compte voit.
  - Les scans passent dans une seule file pour tous les comptes. Le scan régulier fusionne les caches de tous les comptes et retire les doublons avant d'écrire. Une reconnexion ne rescanne que le compte concerné.
  - Le cache d'un compte peut être en retard (un pseudo changé que ce compte n'a pas encore reçu). Un scan ou une réaction ne peut donc jamais faire repasser un ancien nom devant le nouveau : seuls les relevés en direct (message, vocal, arrivée, frappe, changement de profil, fiche) avancent la date de dernière vue d'un ancien nom.
  - La page Collecte montre ce que chaque compte voit et apporte, et combien de serveurs sont communs à plusieurs comptes ou propres à un seul.
- **Explorateur du dashboard** (page Collecte) :
  - **Fouiller** : pseudos, noms affichés, surnoms et noms de serveur, sans tenir compte des majuscules, des accents ni des polices fantaisie, ou un ID Discord pour tous les noms d'une personne.
  - **Filtrer** par type (pseudos, noms affichés, surnoms), par source (message, vocal, scan…), par serveur et par date : vus dans les 24 h, la semaine, le mois, ou pas vus depuis 90 jours. Trier par vus récemment, relevés récemment, pas vus depuis longtemps ou ordre alphabétique. 50 noms par page.
  - **Supprimer** un nom (corbeille de la ligne), une sélection (cases à cocher, toute la page d'un clic) ou tous les résultats d'une recherche. Sans aucun filtre, le bouton devient **Tout effacer**. Chaque suppression demande une confirmation.
  - **Garde-fous** : avant d'effacer plus de 1 000 noms, la base est sauvegardée. Si les résultats ont beaucoup grossi depuis l'affichage (plus de 10 % et 25 noms), rien n'est effacé et il faut relancer la recherche.
  - **Annuler** : la dernière suppression se remet d'un clic, avec ses dates et sa source d'origine, quelle que soit sa taille (même « Tout effacer »). La corbeille est gardée dans la base : l'annulation marche encore après un redémarrage. Annuler un « Ne plus relever » relâche aussi la personne.
  - **Ne plus relever** : depuis la fiche d'une personne. Ses noms sont oubliés et le bot n'en garde plus aucun, quel que soit le compte qui la voit. La carte « Ne plus relever » liste ces personnes, avec **Relever de nouveau**.
  - Un nom supprimé revient si le bot revoit la personne avec ce nom. Pour l'empêcher, utilise **Ne plus relever**.
- **Limite honnête** : Discord n'envoie au compte que ce qu'il voit. Une personne jamais croisée (aucun serveur commun, aucun message, aucun vocal) ne laisse aucun nom.

**Fiche et recherche** : `yabujin info` (ou `infos`, `whois`, `ui`). L'ancienne commande `whowas` est fondue dedans.
- Avec une mention ou un ID : la fiche de ce compte. Avec un texte : une recherche dans tous les noms relevés (pseudos, noms affichés, surnoms, anciens comme actuels). Les correspondances exactes passent d'abord, puis les noms qui commencent pareil, puis ceux qui le contiennent ; la fiche s'ouvre sur le résultat le plus probable (exact et vu le plus récemment), et un encadré « Recherche » liste les autres (6 au plus) avec le nom trouvé, le serveur pour un surnom et la date.
- Majuscules, accents et polices fantaisie ne comptent pas : `𝓶𝓪𝓽𝓬𝓱𝓪`, `ᴍᴀᴛᴄʜᴀ`, `Ｍａｔｃｈａ` et `Mâtcha` sont tous retrouvés avec `matcha`. Rapide même avec 150 000 noms (forme simplifiée et indexée).
- **En-tête** : avatar, nom en or, pastille OWNER (ou tag de serveur Discord), badges Discord, @pseudo, pronoms et bio, puis les chiffres : âge du compte, suivi par le bot depuis, noms portés (variantes d'un même nom comptées une fois), serveurs en commun, arrivée sur ce serveur, commandes.
- **Graphe des relations**, au style laque : fond laqué avec une branche de prunier dorée en filigrane et des vagues seigaiha qui glissent en bas, ensō doré au pinceau autour de l'avatar, liens courbes en or parcourus par un pouls de lumière qui part de la personne, halos qui respirent. Chaque type a sa forme : losange d'or pour un nom, vignette cerclée d'or pour un serveur, médaillon pour un ami, sceau rouge (hanko) pour un autre compte au même pseudo, anneau doré pour un compte lié. Rangement : noms portés en colonne à gauche (du plus récent en haut), serveurs en commun puis tag et comptes liés (Spotify, Steam…) en colonne à droite, autres comptes au même pseudo en sceaux rouges en haut à gauche, au-dessus du nom qu'ils partagent, amis en commun en bas. Au plus 6 noms, 6 serveurs, 4 mêmes pseudos et 4 amis sont dessinés pour rester lisibles : le reste est annoncé (« +2 autres noms ») et la légende donne toujours les vrais totaux. Un surnom est relié à son serveur, même si la personne l'a quitté.
- **Fiabilité des données** : un serveur n'est ajouté que si son identifiant est un vrai ID Discord ; la personne n'est jamais reliée à elle-même ; un ami qui porte aussi le même pseudo n'apparaît qu'une fois ; les variantes d'un même nom (polices fantaisie) forment un seul nœud ; les limites (8 noms, 8 serveurs, 10 mêmes pseudos, 8 amis, 4 comptes liés) sont annoncées dans la légende, rien n'est inventé.
- **Pseudos piégés** : caractères invisibles (espaces de largeur nulle, remplissage coréen, braille vide, sélecteurs de variante), inversions de sens d'écriture, zalgo (accents empilés à l'infini) et caractères géants sont nettoyés partout (fiche, recherche, graphe). Un nom vide une fois nettoyé s'affiche « (nom invisible) ». Les noms trop longs sont coupés proprement avec « … », mesurés à la vraie largeur dans le graphe.
- **Sources** : le profil Discord, celui qu'on voit en cliquant sur la personne (avec la liste des amis et serveurs en commun, gardé 10 minutes en mémoire), et ce que le bot a déjà : noms relevés, whitelist et blacklist, compteur de commandes. Pas de suivi de présence ni de messages.
- Si Discord ne répond pas, la fiche se fait avec l'historique du bot seul. Une grande fiche animée se calcule en 7 à 9 s.
- En mode réponses texte, la même fiche s'écrit au style NFO.

**Compteur de commandes**
- Le bot compte les commandes acceptées de chaque personne, sous leur vrai nom (`p` compte pour `play`). Il note seulement la commande, le nombre et les dates, jamais le texte tapé.
- « Sons demandés » additionne `play`, `video`, `tiktoklive`, `quran` et `tiktok`.

**Base de données**
- Tout est dans `data/yabujin.db` (SQLite intégré à Node, aucune dépendance) : whitelist, blacklist, prevnames, compteur de commandes, contenu du coffre-fort. Les images du coffre sont à part, dans `data/coffre/<ID du membre>/`.
- L'ancien `data/access.json` est importé au premier démarrage, puis renommé en `.migre`.
- Les notes ont été retirées le 5 décembre 2026 : leurs tables sont supprimées au démarrage suivant, et les notes existantes sont sauvegardées dans `data/sauvegardes/notes-avant-retrait-2026-12-05.zip`.

**Performances**
- L'extraction yt-dlp travaille en parallèle sur tous les cœurs (jusqu'à 16), et les prochains titres sont préparés à l'avance (`MEDIA_PREFETCH` : un tiers des cœurs logiques, six au plus).
- La réserve de threads de Node suit le nombre de cœurs.
- Le Go Live est encodé par la carte graphique, et la caméra musique par x264 en preset `medium`, pour une meilleure image au même débit.

</details>

<details>
<summary><b>✦ Coffre-fort</b></summary>

<br>

Chaque owner et chaque membre de la whitelist a son coffre privé : des textes et des images rangés par catégorie. Personne ne voit le coffre d'un autre, sauf les owners.

**Ranger**
- Dans Discord, le plus simple : `yabujin vault add <texte>`, ou `yabujin vault add` avec des images jointes. Le bot reconnaît tout seul un texte ou une image et range dans « Textes » ou « Images ». Pour choisir la catégorie : `vault add #idées <texte>`, ou le raccourci `yabujin coffre <catégorie> <texte>`. En réponse à un message, `yabujin coffre <catégorie>` range ses images, ou son texte s'il n'y en a pas. Dans le dashboard : page **Coffre**, un texte ou des images glissées (ton coffre d'owner).
- **Fautes de frappe** : `coffre chrche lait` ne range rien et répond « Tu voulais dire coffre cherche ? ». Une catégorie qui n'existe pas encore répond par un exemple au lieu de rester muette.
- **Images** : PNG, JPEG, WebP, GIF et AVIF, 10 Mo au plus chacune, 10 par envoi. Elles sont vérifiées (vraie image, pas plus de 40 mégapixels, GIF de 120 images au plus), redressées, réduites à 2 560 px au plus et réenregistrées en WebP. Toutes leurs métadonnées sont retirées (position GPS, appareil, auteur). Un GIF animé reste animé.
- **Doublons** : une image déjà présente dans ton coffre est refusée avec son numéro, et une image envoyée deux fois dans le même message n'est rangée qu'une fois.
- Les pièces jointes ne sont téléchargées que depuis le CDN de Discord, avec une limite de taille et de temps.
- Chaque objet reçoit un numéro qui ne sera jamais réutilisé, même après une suppression.

**Retrouver**
- `coffre <catégorie>` ouvre une catégorie, `coffre <n°>` un objet. Par type (images ou textes), par date (24 h, 7 jours, 30 jours) et par mots avec `liste` et `cherche`. Majuscules, accents et polices fantaisie ne comptent pas.
- Le dashboard montre tous les coffres (le tien en premier) en grille, avec la recherche en direct, les filtres et un clic pour ouvrir en grand, télécharger l'image ou copier le texte.

**Corbeille, objets éphémères, partage, export**
- **Corbeille** : `coffre supprime <n°>` ne détruit rien tout de suite. L'objet part à la corbeille pendant 30 jours, avec ses dates et sa catégorie, puis il est effacé pour de bon. `coffre corbeille` montre ce qu'elle contient et le temps qui reste à chaque objet, `coffre restaure <n°>` le remet à sa place (si sa catégorie a été verrouillée entre-temps, il faut d'abord la rouvrir). `coffre corbeille vide oui` efface tout de suite. Quand un envoi manque de place, les objets les plus anciens de la corbeille sont effacés d'abord : la corbeille ne bloque jamais un rangement.
- **Objets éphémères** : un délai devant la catégorie (`coffre 2h codes wifi : 1234`, de 5 min à 365 jours) fait disparaître l'objet tout seul. Le coffre affiche « s'efface dans 1 h 59 ». Un objet expiré est effacé pour de bon, sans passer par la corbeille. Le ménage tourne au démarrage puis toutes les 15 minutes.
- **Partage** : `coffre partage <n°> @ami` envoie une copie en MP (l'image ou le texte, avec ton nom et la catégorie) à une personne qui utilise le bot (owner ou whitelist). Elle la range dans son propre coffre en répondant au message avec `coffre <catégorie>`. 3 personnes au plus par partage, 10 partages par heure. On ne partage que depuis son propre coffre.
- **Export** : `coffre export` envoie tout ton coffre en MP, en fichiers .zip de 9,5 Mo au plus (25 fichiers au plus, sinon exporte une catégorie à la fois avec `coffre export <catégorie>`). Dans le .zip : un dossier par catégorie, les images en WebP, les textes en .txt et un `sommaire.txt` qui liste tout. Ces messages ne s'effacent pas tout seuls. Un export toutes les 10 minutes. Depuis le compte du bot lui-même, utilise le dashboard.
- **Dashboard** : bouton **Tout télécharger** (ou **Télécharger « catégorie »** avec un filtre) qui donne le .zip directement, bouton **Corbeille** avec **Restaurer** et **Vider la corbeille**, et choix de la durée (pour toujours, 1 h, 24 h, 7 jours, 30 jours) au moment de ranger.

**Protéger**
- **Réponses en MP** : quand un membre tape une commande du coffre dans un serveur, la réponse part en message privé et seul un petit avis reste dans le salon. La console note la commande sans son texte. Depuis le compte du bot lui-même, la réponse s'affiche là où la commande est tapée (Discord ne permet pas de s'écrire en MP) : utilise plutôt une conversation privée ou le dashboard.
- **Verrous** : `coffre verrou <catégorie>` met une catégorie en lecture seule (rien ne s'ajoute ni ne se supprime). Le membre la rouvre avec `deverrou`. Un owner peut verrouiller la catégorie d'un membre : seul un owner peut alors la rouvrir.
- **Mots interdits** (`VAULT_BANNED_WORDS`) : un texte ou un nom de catégorie qui en contient un est refusé, même écrit en majuscules, avec des accents ou en police fantaisie. Les owners n'y sont pas soumis.
- **Place : 1 Go par membre** (`VAULT_MAX_MB`, 1 024 Mo par défaut), images comprises. Chaque réponse montre la place utilisée (« 230 Mo sur 1 Go (22 %) »). À 90 %, le bot prévient : « bientôt plein : contacte Pawel pour plus de place ». Un envoi qui dépasse est refusé avec la place utilisée, la limite, le poids de l'envoi et le contact : « Pour plus de place, contacte Pawel ». Le contact se règle avec `VAULT_CONTACT_ID` (336328104693989376 par défaut) et `VAULT_CONTACT_NAME` (Pawel).
- **Agrandir un coffre** : `coffre place @membre 5go` (ou `2go`, `500mo`, `1,5 Go`, jusqu'à 1 To), `coffre place @membre défaut` pour revenir à 1 Go. Réservé aux owners et au contact (qui doit être owner ou dans la whitelist pour que le bot l'écoute). Dans le dashboard, la page **Coffre** a un sélecteur « Place » sur le coffre de chaque membre (par défaut, 2, 5, 10, 25, 50 ou 100 Go).
- **Garde-fous** : `VAULT_MAX_ITEMS` objets par membre (10 000 par défaut) contre le spam de petits textes, 30 catégories au plus, 2 000 caractères par texte. Les owners n'ont aucune limite.
- `VAULT=false` coupe le coffre. Le contenu reste sur le disque.
- **Sauvegarde** : la sauvegarde quotidienne de la base garde la liste du coffre et ses textes, mais pas les images de `data/coffre/`. Copie ce dossier si tu veux les garder ailleurs.

</details>

<details>
<summary><b>✦ Son</b></summary>

<br>

Chaque musique passe par le même traitement, calqué sur les réglages Voicemeeter de l'owner (bande Spotify : Color Panel en haut au centre, Modulation en bas à droite, 3D au centre) :

| Étape | Effet |
|---|---|
| Stéréo | gardée telle quelle : pas de 8D, pas de rotation, pas de mélange gauche-droite. Un son à gauche reste à gauche |
| Couleur (Color Panel) | brillance : +3,5 dB d'aigus au-dessus de 6,5 kHz et +1,5 dB de présence vers 3,2 kHz, graves et médiums inchangés |
| Modulation (chorus) | chorus profond sans feedback, réglé différemment à gauche et à droite : le son s'élargit sans quitter sa place |
| Petite réverbe | réverbération par convolution dans une salle de 1,7 s générée par le projet (`assets/reverb.wav`), dosée à 14 %, comme le « fx echo » du Color Panel |
| Compresseur | lisse les passages trop forts |
| Volume | `DEFAULT_VOLUME` (60 %) au départ, appliqué dès la première seconde |
| Limiteur | aucun pic au-dessus de -1 dBFS |

Le volume sort au même niveau qu'avec l'ancien 8D (mesuré sur le même extrait : -20,6 LUFS contre -21,2 LUFS à 60 %). Un master très fort à -13 LUFS sort donc toujours autour de -18 LUFS, le niveau d'une voix sur Discord, et la musique ne couvre pas les gens qui parlent. Le +12 dB du fader Voicemeeter n'est pas recopié : il ferait saturer, et `vol` sert à ça.

Pour comparer à l'oreille : `apercus-son/nouveau-son.html` (avant en 8D, maintenant, et une démo du fondu).

**Fondu enchaîné** (`CROSSFADE_SECONDS`, 6 s par défaut, 0 le coupe)
- La fin d'une musique se mélange au début de la suivante, à puissance constante : pas de creux de volume au milieu, pas de blanc entre les deux.
- **Préparation** : environ 12 s avant le fondu, le bot lance déjà la musique suivante en arrière-plan. Sa source ffmpeg lit aussi la fin de la musique en cours et fait le mélange elle-même.
- **Bascule** : le relais compte le son réellement envoyé à Discord, trame par trame (20 ms). Au moment exact du fondu, il arrête l'ancienne piste et la suivante prend la main sans silence. La caméra ou le Go Live restent allumés. Mesuré : bascule à 3 981 ms pour 4 000 ms visés, 32 ms au plus entre deux trames.
- **Raccord** : la fin de l'ancienne piste traverse les effets une seconde plus tôt, pour que le compresseur, le chorus et la réverbe soient déjà lancés au moment de la bascule. Sans ça, il y avait un creux d'une vingtaine de millisecondes.
- **Image** : la pochette du son suivant apparaît au début du fondu.
- **Pas de fondu** (enchaînement normal) quand : le son suivant n'est pas une musique (vidéo, live, TikTok, Coran), l'un des deux dure moins de 30 s, le son suivant reprend en cours de route, la file change pendant la préparation, ou la suite n'est pas prête à temps.
- `skip`, `stop`, un déplacement dans le titre ou une pause pendant la préparation annulent le fondu proprement. Pendant le fondu, `skip` passe le son qu'on entend arriver.
Les vidéos Go Live passent par le compresseur, le volume et le limiteur, mais pas par les effets ni le fondu enchaîné.

**Image du Go Live**
- **Codec envoyé** : H264 profil Baseline, comme les clients Discord. En profil High, les spectateurs affichaient « qualité réduite » (erreur 2002) et l'image saccadait.
- **Source** : la version H264 de YouTube est préférée, parce qu'elle est bien plus légère à décoder que l'AV1 ou le VP9.
- **Images par seconde** : celles de la vidéo d'origine, jusqu'à `VIDEO_FPS`. Une vidéo à 24 i/s n'est donc plus gonflée à 30 i/s.
- **Débit** : il s'adapte au contenu (CRF 24) et plafonne à `VIDEO_BITRATE_KBPS`.
- **Encodage** : par la carte graphique quand elle le permet (AMD AMF, NVIDIA NVENC, Intel Quick Sync), avec décodage matériel de la source. Si la lecture échoue, le même média est retenté avec x264. La console affiche l'encodeur choisi au démarrage.
- **Portrait** : les vidéos et les lives verticaux conservent leurs proportions, avec une limite de hauteur distincte pour le Go Live.
- **Envoi des paquets** : la librairie régulait l'envoi à peine au-dessus du débit moyen. Chaque image clé restait donc coincée jusqu'à 130 ms, ce qui faisait une petite saccade chaque seconde. Le bot envoie maintenant à au moins `PACING_MBPS` : 4 ms d'attente en médiane et 41 ms au pire.
- **Mesure** sur un clip très animé en 720p, encodé par une RX 6750 XT : environ 2,6 Mb/s, 24 i/s régulières.

**Volume** : un membre règle le volume jusqu'à `SAFE_VOLUME` (80 %), un owner jusqu'à 200 %.

</details>

<details>
<summary><b>✦ Thème des messages</b></summary>

<br>

Les comptes utilisateurs ne peuvent pas envoyer d'embeds. Yabujin répond donc en **images** : chaque réponse est dessinée en carte (`REPLY_STYLE=image`, réglage par défaut). Le logo est sur chaque image.

Le thème se choisit avec `REPLY_THEME` :

| Thème | Style |
|---|---|
| `verre-noir` | Affiches et verre fumé : chaque commande a sa propre affiche rouge et noire en fond (`assets/verre-noir/<commande>.webp`, fondue sur les bords), un grand titre blanc en Clash Display, des blocs en verre fumé pour la lecture (onde et durée), les stats, les tableaux et les résultats des outils, la fiche de profil avec son graphe de relations, et le guide des commandes rangé par famille (un membre ne voit pas les commandes owner). Toutes les réponses des commandes deviennent des images, même `pp`, `banniere`, `qr`, `emoji` et `couleur`. Image WebP de 1 280 px de large, aussi haute que le contenu. |
| `retro` | Lecteur rétro en métal brossé avec écran bordeaux, onglets par famille de commandes et progression de la file. Cartes WebP statiques. |
| `laque` (défaut) | Le style du dashboard : laque noire, or et cartes rouges. Chaque carte a un grand bandeau noir avec un titre en serif doré, ton image (grues ou prunier, ou la vraie pochette du son) coupée en diagonale par un filet d'or et YABUJIN écrit à la verticale en or, puis des cartes rouges ou noires à liseré vif (Clash Display, Satoshi). Des pétales rouges bordés d'or tombent et une poussière dorée scintille : la carte part en **WebP animé** (36 images, boucle de 4 s, 1500×955, 2 à 3 Mo, environ 5 s de calcul pour une grande carte, 0,3 s pour un bandeau). Avec `REPLY_ANIMATION=off`, elle part en PNG fixe transparent (0,7 s). Voir « Thème laque » plus bas. |
| `rouge` | Cartes paysage noires et rouges qui remplissent le cadre Discord (format 550×350 de l'aperçu Discord, dessinées en 2400×1528). Panneaux arrondis à liseré rouge vif, dégradés rouge et noir, grain fin, photos virées au rouge, tableaux numérotés `#1 #2`, lignes de stats, texte vertical et icône ≡. Titres en Clash Display, textes en Satoshi. Cartes WebP statiques. |
| `profil` | Calqué sur la page de profil Discord du compte : sa vraie bannière, son avatar en disque avec pastille de statut (vert, jaune pour un avertissement, rouge pour une erreur), nom et pseudo, onglet souligné, dégradé de son thème de profil (noir vers bleu acier), encadrés façon « Note » et boutons gris. La musique s'affiche comme une activité Discord (pochette avec badge du logo, titre, durée, barre de progression), l'aide et les prevnames passent sur deux colonnes, l'avatar de la personne accompagne « demandé par » et une neige légère tombe sur la bannière |
| `givre` | Givre amélioré : cristaux de glace qui poussent depuis les coins, titres en dégradé blanc vers cyan, pastilles hexagonales, séparateur scintillant, barre de progression lumineuse, logo cerclé, liseré de lumière sur le bord |
| `givre-simple` | L'ancien givre, plus sobre : nuit glacée, flocons, liseré cyan vers blanc, titres en Bahnschrift |
| `terminal` | Bloc de code : fenêtre de terminal, numéros de ligne, invite `❯ yabujin queue`, couleurs givre (cyan, lavande, menthe) |
| `neon` | Terminal cyberpunk : noir pur, lignes de balayage, cyan et magenta |
| `polaris` | Ciel étoilé, constellation et étoile polaire dorée |
| `aurore` | Aurore boréale verte, cyan et violette sur ciel étoilé |
| `blizzard` | Version claire : blanc glacé, flocons bleutés, texte sombre |
| `minuit` | Minimal : grille fine, coins en crochets néon cyan |
| `cristal` | Verre dépoli sur taches de couleur bleu et violet |
| `sang` | L'ancien thème carmin et or |

- **Grande carte** pour l'aide, la lecture en cours, la file, les prevnames, les listes et l'état. On y trouve :
  - un fond sombre avec un liseré carmin vers l'or ;
  - un titre en blanc ;
  - selon les cas, la pochette du titre ou la photo de profil ;
  - une barre de progression dessinée ;
  - des numéros dorés, des étiquettes, les pseudos en rouge et les dates en clair (« il y a 2 h »).
- **Petite carte** sur une ligne, pour les confirmations et les erreurs (liseré rouge vif pour une erreur).
- **Avec la carte** : le lien vers la source part en texte pour la lecture en cours, puisqu'on ne clique pas dans une image.

**Thème rouge.** Chaque réponse est une planche de panneaux :

- **aide** : une colonne photo, un en-tête « Commandes » avec le compte par famille, puis un tableau par famille où chaque commande a son icône (lecture, vidéo, live, Coran, passer, file, volume, note, corbeille, historique, fiche, loupe, bouclier, interdit…) ;
- **lecture** : la pochette virée au rouge, avec en bas des branches d'épines chromées détourées qui montent par-dessus puis se fondent dans le noir pour laisser « Musique / Vocal » lisibles, le titre en grand, une onde sonore avec la tête de lecture, les boutons précédent / pause / suivant et la durée, un encadré « En écoute » avec les commandes utiles en pastilles et un égaliseur, et les stats avec icônes (source, volume avec sa jauge, file, demandé par avec sa photo) ;
- **file** : le tableau des titres à venir avec la pochette de chaque titre, la photo de qui l'a demandé et la durée, au-dessus du titre en cours (onde remplie jusqu'à l'avancement `1:37 / 4:14`, boutons) et d'un encadré source / demandé par / volume ;
- **confirmations et erreurs** : un bandeau rouge seul, sans fond autour, avec une pastille d'icône (coche, croix, file, volume…) et la pochette du titre pour « Ajouté » ;
- **état** : en-tête uptime / ping / RAM / file avec icônes, puis des tuiles : le volume en jauge circulaire avec sa barre, la whitelist et la blacklist avec leur grand pictogramme ;
- **fiche, listes** : même grammaire, avec la photo de profil de chaque personne et une pastille d'icône à côté du titre.

Les icônes sont dessinées en code (`src/ui/rouge-icons.js`, traits arrondis, aucune image téléchargée) : elles restent nettes à toutes les tailles. Les pochettes de la file et du bandeau sont virées au rouge comme la grande. Une image absente ou illisible est simplement sautée.

Les polices sont dans `assets/fonts/` : Clash Display (titres) et Satoshi (textes), de Fontshare, sous licence ITF Free Font License (gratuite, usage perso et commercial, mais les fichiers de police ne doivent pas être redistribués : ils ne sont pas dans le dépôt, voir l'installation). Sans elles, le thème retombe sur Segoe UI. Le mot YABUJIN écrit à la verticale sur le panneau photo est en Ace Records (Jonathan S. Harris, TattooWoo), une police tribale gratuite en usage personnel seulement (licence dans `assets/fonts/AceRecords-Licence.txt`, une licence payante est demandée pour un usage commercial). Il est rouge, avec un halo sombre qui le garde lisible même sur une pochette rouge vif, et la paire U-J est resserrée à la main. **Qualité.** Toute la carte est dessinée en double résolution : 2400×1528 pour une mise en page pensée en 1200×764. Textes, dégradés, photos, bordures et filets sont nets sur téléphone (écrans 2× et 3×) et quand on ouvre l'image en grand. Les petits textes gardent des lettres bien espacées. Pour la pochette d'un titre YouTube, le bot cherche d'abord la vraie pochette d'album sur Deezer (1000×1000, la même que celle du lecteur caméra, gardée en cache) ; sinon il télécharge en même temps la miniature d'origine, la version 1280×720 et la version standard, puis garde la plus grande. Les photos de profil sont prises en 512 px pour la fiche et en 256 px ailleurs, les icônes de serveur en 128 px, pour ne jamais être agrandies. Une photo qui doit quand même être agrandie (la bannière du bot ne fait que 1024×361) reçoit un renforcement de netteté dosé selon l'agrandissement. Le WebP qualité 95 a été comparé au zoom à l'image d'origine : aucune différence visible, alors qu'un WebP sans perte pèserait trois fois plus et prendrait 1,5 s de plus.

**Typographie.** Clash Display n'a pas de table de crénage : les paires qui baillent (AV, LT, T., P., 11…) sont resserrées à la main. Chaque texte est calé sur sa ligne de base et sa hauteur de capitale, mesurées sur les polices au premier dessin : un titre commence pile à la marge du haut, les textes du bas posent leur ligne de base sur la marge du bas, les icônes se centrent sur les capitales, et une colonne reste alignée au pixel quel que soit le contenu (accents, jambages). Les titres sur plusieurs lignes sont équilibrés, jamais un mot seul sur la dernière. Règles françaises : espace insécable avant « : ; ! ? » et dans les guillemets, espace fine avant « % » et dans les milliers (1 800), apostrophe typographique, aucun mot d'une ou deux lettres en fin de ligne, tiret et flèche collés au mot qui suit, dates (« sept. 2026 ») et durées (« il y a 9 j ») jamais coupées, éléments courts d'une liste « a · b · c » gardés entiers, et le point médian ne commence jamais une ligne. Le gras est chargé avant le premier dessin, pour ne jamais tomber sur un gras simulé. Les textes évitent les doublons : pas de compteur quand le titre donne déjà le nombre, pas de pastille quand le grand pictogramme est là, « 3 affichés sur 3 » devient juste l'astuce.

Une carte est un **PNG sans perte à fond transparent** : seuls les panneaux arrondis sont dessinés, et dans Discord ils flottent directement sur le fond du salon, sans cadre noir autour. Le grain très léger ne touche que les panneaux. Une carte pèse 3 à 4 Mo et se dessine en 1,5 à 2,5 s. La limite d'envoi de Discord est de 10 Mo par fichier pour un compte sans Nitro. Le bot vise 8 Mo au plus : si un PNG dépasse, il repasse en WebP qualité 95, puis 90, 84 et 76, et en dernier recours en 1200×764. Le nom du fichier envoyé suit le format (`yabujin.png` ou `yabujin.webp`). Les aperçus du dashboard sont réduits à 1200 px de large. Aperçus : `apercus-rouge/` (les vrais fichiers envoyés).

**Mise en page du texte.** Les titres en Clash Display ont un espace entre les mots élargi de 0,12 em : sans ça, « SUR LA VILLE » ou « EN ÉCOUTE » paraissaient collés. La liste des plateformes du panneau photo est coupée entre deux plateformes, jamais au milieu d'un nom, et aucune ligne ne finit ni ne commence par un point médian. La fiche affiche « OWNER » dans la pastille à côté du pseudo quand la personne est owner du bot (sinon le tag de serveur Discord), et le logo Yabujin à côté du nom et sous le nom vertical.

Une carte se dessine en 10 à 150 ms et pèse 3 à 70 Ko (WebP). Si le dessin échoue, la réponse part en texte, comme avant.

**VPN.** Le bot tourne sur ton PC : tout ce qu'il ouvre sur internet (un lien de `play`, une miniature) part de ta connexion. Avec `VPN_CHECK=mullvad` :
- **Au lancement**, le bot lit l'état de Mullvad (commande `mullvad status`, ou le site de Mullvad si la commande n'est pas installée). S'il n'est pas connecté, la console affiche « le bot attend avant de toucher internet » et **rien ne démarre** (ni Discord, ni téléchargement) tant que Mullvad n'est pas connecté. Un rappel s'affiche chaque minute, et Ctrl+C quitte.
- **Pendant qu'il tourne**, il vérifie toutes les 30 s et prévient dans la console et le journal si Mullvad se coupe, puis quand il revient.
- **Le vrai filet de sécurité** est l'option de Mullvad « Bloquer le trafic sans VPN » (Paramètres → VPN, ou `mullvad lockdown-mode set on`). Sans elle, une coupure du VPN laisse passer ta vraie IP jusqu'à la reconnexion ; le bot le rappelle au lancement si elle est coupée.
- L'IP réelle n'est jamais écrite dans la console ni dans le journal.

**Salons qui bloquent les images.** Si le compte n'a pas le droit d'envoyer de fichiers dans le salon (ou si Discord refuse l'envoi), la carte part en MP à la personne qui a tapé la commande :

| Situation | Ce qui se passe |
|---|---|
| La personne est en ami avec le compte | Carte en MP, et un petit mot « réponse envoyée en MP » dans le salon (6 s, une fois par minute) |
| Pas en ami | Aucun MP. Dans le salon : « ajoute Yabujin en ami… sinon Snxking passe te tabasser 🥊 », suivi de la réponse en texte |
| Demande d'ami en attente (dans un sens ou dans l'autre) | Même chose, avec le message adapté : attendre l'acceptation ou accepter l'invitation |
| MP fermés (erreur 50007) | « tes MP sont fermés… », réponse en texte, plus d'essai de MP pendant 30 min |
| Personne bloquée par le compte, ou le compte lui-même | Réponse en texte, sans MP ni demande |
| Pas le droit d'écrire du tout | Rien n'est envoyé, l'erreur s'affiche dans la console |

Tous les outils de texte (`decode`, `b64d`, `vrai`…) affichent leur résultat dans un **bloc de code** : un lien décodé n'y est pas cliquable et une mention (`@everyone`) n'y notifie personne, même si le texte caché en contenait.

`pp` et `banniere` suivent les mêmes règles. Elles n'écrivent **jamais de lien** : l'image est téléchargée depuis le CDN de Discord (et seulement de là, avec un délai et 8 Mo au plus), puis envoyée comme fichier. Le texte d'accompagnement ne contient que le nom, sans mention ni adresse. Dans un serveur où poster un lien fait bannir, la réponse ne risque donc rien, et dans un salon sans images elle part en MP comme une carte.

Sécurités :
- MP seulement aux amis du compte, jamais à un inconnu : ça évite les alertes anti-spam de Discord.
- 6 MP par minute au plus pour une même personne, et 20 au total.
- Pause de 15 min des MP si Discord demande un captcha.
- L'avertissement ne revient qu'une fois toutes les 10 minutes par personne, et seule cette personne est mentionnée.
- Les cartes en MP restent au moins 60 s avant de s'effacer.

Le compte n'accepte jamais une demande d'ami tout seul : c'est à un owner de le faire.

**Thème verre noir (`REPLY_THEME=verre-noir`).** Même moteur que le thème laque (Edge ou Chrome invisible, sans aucun accès réseau, textes posés en texte et jamais en HTML). Les affiches de `assets/verre-noir/` sont gardées hors du dépôt public (certaines reprennent des œuvres existantes) : sans elles, les cartes s'affichent sans affiche. Une analyse dont le résultat est rouge (lien dangereux) garde son vrai titre : seules les vraies erreurs sont titrées « Commande refusée ».

**Thème laque (par défaut, `REPLY_THEME=laque`).** Les cartes sont dessinées en HTML, avec le même CSS que le dashboard, par un Edge (ou Chrome) invisible que le bot garde ouvert. Rien à installer : Edge est fourni avec Windows.
- **Sûr** : le navigateur n'a aucun accès réseau (toutes les adresses sont bloquées), les images (pochettes, avatars, icônes de serveur) sont téléchargées par le bot avec ses protections habituelles puis données à la page, et tous les textes venus de Discord sont posés comme du texte, jamais comme du HTML. Le seul HTML injecté vient des icônes du bot.
- **Mises en page** : lecture (bandeau avec pochette, progression, boutons, puis une barre noire laquée avec Source, Volume, File et Demandé par, séparés par des filets dorés), file (bandeau du titre en cours + liste noire des suivants, le prochain titre surligné de rouge, pochettes et avatars), aide (bandeau « Commandes » + une colonne par famille), fiche (avatar, nom en or, pastille OWNER, chiffres, noms portés, serveurs en commun, graphe de relations animé, recherche ou usage du bot), listes (bandeau + tableau avec avatars), état (tuiles avec jauge pour les pourcentages), et les bandeaux courts (ajouté, erreur…). Les listes trop longues passent en version serrée puis se terminent par « +N de plus », sans jamais couper un texte.
- **Pétales** : calculés une seule fois au démarrage (36 images), puis posés sur chaque carte, seulement sur les panneaux. Chaque pétale apparaît, descend et s'efface : la boucle de 4 s ne saute jamais.
- **Images de fond** : `src/dashboard/web/decor/grues.webp` et `prunier.webp` (tes images, gardées hors du dépôt). Sans elles, le bandeau garde son fond rouge.
- **Secours** : si Edge et Chrome sont absents, la console le dit au démarrage et les cartes partent dans le thème rouge fixe. Si un dessin plante, la carte part aussi en thème rouge. Le navigateur est fermé à l'arrêt du bot.

**Réponses en page README (par défaut, `REPLY_ANIMATION=readme`).** Chaque réponse est la page du README en animation, en format paysage pour que Discord l'affiche en grand (il limite la hauteur des images à environ 350 pixels) :
- à gauche : le logo YABUJIN au U doré, le Draco et le mille-pattes qui se balade, les gants rouges, et le titre de la réponse écrit sur le ruban doré ;
- à droite : un titre en gothique rouge chromé (Lecture, File, Commandes, Prevnames…) entre deux filets, comme « Projets », puis une carte bordeaux au style des cartes Projets (double bordure à coins coupés, gemmes aux angles, étiquettes en losange).

L'image a les proportions du cadre de Discord (environ 550 × 350). La taille du texte est choisie pour chaque réponse : la plus grande qui tient dans le cadre. Une lecture a donc un texte bien plus gros qu'une aide complète. L'en-tête YABUJIN garde toujours sa grande taille. Quand une réponse a plusieurs sections (aide, prevnames), elles s'écoulent sur deux colonnes équilibrées, comme dans un journal. Dans l'aide, les commandes sont écrites sans le préfixe pour gagner de la place.

Les petites confirmations deviennent le ruban doré seul, avec le texte dessus.

Le fichier est un WebP animé de 8 s à 10 images par seconde, posé sur le fond sombre de Discord : environ 1,5 Mo pour une grande réponse, calculé en moins d'une seconde.

L'en-tête animé est dessiné une seule fois par Edge (sans fenêtre) et rangé dans `assets/page/`. Pour le refaire après un changement de la page :

```powershell
npm run page
```

`scripts/build-profil.js` fabrique `assets/profil.svg` à partir de la page d'origine (`assets/source/profil-sk8rt.svg`) :
- il remplace le logo SK8RT par le wordmark YABUJIN ;
- il recale la brillance du 8 doré sur le U ;
- il retire Script kiddies et Ko-fi.

`scripts/build-page.js` dessine ensuite les images de l'en-tête.

**Cartes animées : le mille-pattes (`REPLY_ANIMATION=mille-pattes`).** Chaque carte du thème choisi part en WebP animé, en boucle, à 12 images par seconde. On y voit le mille-pattes du README (github.com/ninoelhaj), dessiné avec ses formes d'origine :
- ses 30 anneaux rouge-brun et ses pattes dorées, qui battent en vague de -26° à +22° ;
- sa tête avec antennes, mandibules et yeux, et sa queue avec ses cerques ;
- son ombre portée.

Il porte le Draco doré sur le dos, avec le reflet qui balaie le métal et les éclats.

**Ce qu'il fait :**
- Il entre par la gauche, ondule, puis s'arrête au milieu.
- Il tire une rafale : flamme à la bouche, traçante, gerbe d'étincelles à l'impact, douille éjectée qui tourne en l'air.
- Il repart, et les trous de balle rougeoient, refroidissent puis s'effacent avant la boucle suivante.
- Sur le thème `profil`, il traverse la bannière. Sur les autres thèmes, il longe le haut de la carte. Sur les petites cartes, il longe le bas, sous le texte, pour ne jamais le cacher.

**Ce que ça coûte :**
- Les images du mille-pattes sont préparées une fois, en arrière-plan au démarrage (environ 30 s, « mille-pattes prêt » dans la console).
- Ensuite, une grande carte s'anime en environ 0,7 s et une petite en 0,1 s, pour 120 à 500 Ko.
- Discord lit les WebP animés sur PC et sur le web. Si l'animation échoue, la carte part fixe.
- Pour la couper : `REPLY_ANIMATION=off`.

Le dessin est dans `src/media/centipede.js` et la pose sur les cartes dans `src/ui/animate.js`. L'image du Draco et son masque doré viennent du SVG du README (`assets/centipede/`).

**Réponses en texte : style NFO Scene.** Le texte ne sert qu'en dernier recours : salon sans images et pas de MP possible, dessin de la carte en échec, ou `REPLY_STYLE=text`. Il prend alors la forme d'un fichier .nfo de release, dans un bloc de code `ansi` :
- **en-tête** : logo YABUJIN en pixels (demi-blocs), dégradé blanc, cyan puis bleu, barres `░▒▓█` ;
- **titre de section** espacé : `─═[ L E C T U R E ]═─` ;
- **infos** en champs à points : `Durée ....: 6:09` ;
- **listes** numérotées, en bleu et gris ;
- **signature** `[ yabujin crew ]`.

Ce texte est fait pour Discord :
- **34 colonnes au plus**, pour ne jamais revenir à la ligne sur un téléphone ;
- **caractères de l'ancienne page de codes DOS (CP437)** uniquement, comme les vrais NFO, pour que les dessins restent alignés ;
- **2 000 caractères au plus** : si une réponse est trop longue, le logo passe en version courte, puis les listes sont raccourcies (« +3 autres ») ;
- **mentions, dates et Markdown** convertis en texte simple ;
- **contenu des utilisateurs neutralisé** : les ``` et les codes ANSI d'un pseudo ne peuvent pas casser le bloc.

Sur téléphone, Discord n'affiche pas les couleurs ANSI : le dessin reste, en blanc. Le rendu est dans `src/ui/nfo.js`, et il est calculé à partir des mêmes données que les cartes image.

Avec les thèmes `rouge` et `profil`, le bot lit son propre profil à chaque démarrage, puis toutes les 30 minutes et dès que le compte change d'avatar ou de bannière : bannière, avatar, nom, pseudo et couleurs du thème de profil. Il garde une copie dans `data/profile/` pour fonctionner même si Discord ne répond pas. Change la bannière ou le thème du compte et les cartes suivent toutes seules. Sans bannière, le dégradé du thème prend sa place.

Les cartes sont dessinées par `src/ui/cards.js` (avec `src/ui/rouge-card.js` pour le thème rouge et la fiche, `src/ui/profile-card.js` pour le thème profil), et tous les messages (texte et carte) sont décrits dans `src/ui/views.js`.

</details>

<details>
<summary><b>✦ Présence et multi-comptes</b></summary>

<br>

**Présence du compte** (`PRESENCE=true`). Le compte affiche une activité qui suit ce qu'il fait :

| Moment | Ce qu'on voit sur le profil |
|---|---|
| Musique en cours | « Écoute Yabujin », titre du son, « en vocal · demandé par psa », barre de progression avec le temps, pochette du son et logo en petit, bouton « Écouter la source » |
| Vidéo en Go Live | « Regarde Yabujin », titre, « Go Live · demandé par … » |
| Mode Coran | « Coran en caméra », sourate et récitateur, statut 📖 |
| En pause (depuis le panneau) | « En pause · demandé par … », statut ⏸️ avec le titre |
| Au repos | « Joue à Yabujin · En attente d'un son », avec un texte qui tourne toutes les 30 s : aide, nombre de serveurs et de groupes, sons lancés aujourd'hui |
| Toujours | Statut personnalisé (emoji `:emojiyabujin:` par défaut, 🩸 en secours, voir plus bas) qui reprend le son en cours ou la ligne du moment |

Pour avoir la pochette du son et le bouton : crée une application gratuite nommée « Yabujin » sur le portail développeur de Discord (discord.com/developers/applications), copie son identifiant (Application ID) dans `PRESENCE_APP_ID`. Sans ça, la présence marche quand même, avec le logo du compte à la place de la pochette. `PRESENCE_STATUS` choisit le statut : `online`, `idle`, `dnd` ou `invisible`.

**Le logo Yabujin dans le statut.** Par défaut, le bot cherche l'emoji `:emojiyabujin:` dans les serveurs du compte et le met devant le statut perso. Discord n'accepte un emoji de serveur dans le statut que si le compte a **Nitro** : sans Nitro, ou si l'emoji est introuvable, le bot met le 🩸 et le signale une fois dans la console.
1. Dans un serveur où tu es, avec le droit de gérer les emojis : Paramètres du serveur → Emoji → Envoyer, avec `assets/pp/emoji-yabujin.png` (le logo détouré en 128×128, 11 Ko), nommé `emojiyabujin`.
2. Relance le bot : il trouve l'emoji tout seul.

Pour un autre emoji de serveur, mets `:nom:` ou le code complet `<:nom:id>` (écris `\:nom:` dans un salon pour l'avoir) dans **Réglages → Présence → Emoji du statut** (ou `PRESENCE_EMOJI=` dans `.env`), puis relance le bot. Un emoji normal marche aussi sans Nitro (`PRESENCE_EMOJI=🔥`).

Discord ne montre aucune activité pour un compte invisible ou hors ligne. Au démarrage, le bot met donc le statut enregistré du compte sur `PRESENCE_STATUS`, et la console l'indique (« statut · invisible → online »). Si la présence est refusée, l'erreur s'affiche dans la console. Si le même compte est aussi ouvert dans l'appli Discord (PC ou téléphone), ferme-la : sa présence peut cacher celle du bot.

**Je ne vois pas la pochette ou les boutons**
1. Tape `presence` dans la console du bot. Pour chaque compte, elle affiche ce qui est réellement envoyé à Discord : `image pochette`, `image avatar` ou `image aucune`, la liste des boutons, et la dernière erreur s'il y en a une.
2. Regarde le profil du compte **depuis un autre compte** (le tien, ou un ami). Discord n'affiche jamais les boutons d'une activité au compte lui-même : c'est une règle de Discord, pas du bot.
3. Ferme l'appli Discord connectée au compte Yabujin (PC, navigateur, téléphone).
4. La pochette n'apparaît que pendant un son. Au repos, c'est le logo du compte.
5. Si la console affiche « pochette refusée par Discord », envoie la ligne : le bot met le logo à la place en attendant.
6. Si Discord jette l'activité ou qu'une autre session du compte la cache, la console l'affiche en avertissement « présence ». Le bot réessaie alors avec une version plus simple (sans logo, sans boutons, puis sans pochette).

**Plusieurs comptes synchronisés** (`EXTRA_TOKENS`). Un compte Discord ne peut être que dans un seul vocal à la fois. Avec plusieurs comptes, Yabujin sert plusieurs vocaux en même temps :

```
DISCORD_TOKEN=token du compte principal
EXTRA_TOKENS=token du 2e compte,token du 3e compte
```

- **Une seule réponse par commande** : chaque compte reçoit les messages des serveurs où il est. Le premier qui reçoit une commande la réserve, les autres l'ignorent.
- **Le bon compte répond** :
  - le compte déjà dans ton vocal ;
  - sinon un compte libre présent sur le serveur (ou dans l'appel de groupe), en commençant par le principal ;
  - si tous sont pris, le bot répond « Tous les comptes Yabujin sont déjà pris dans d'autres vocaux ».
- **Chaque compte a** son lecteur, sa file, son volume, sa présence et ses limites d'envoi.
- **Tout le reste est partagé** : whitelist, blacklist, prevnames, compteur de commandes, anti-spam et page README. Une blacklist retire la personne des files de tous les comptes.
- **Pour qu'un compte serve un serveur**, il doit en être membre. Pour un appel de groupe, il doit être dans le groupe.
- **Au démarrage**, les comptes se connectent l'un après l'autre (2,5 s d'écart), et la console affiche « compte 1 », « compte 2 »… avec leurs serveurs. Si un compte secondaire est refusé, les autres continuent.

**Rejoindre un serveur depuis la console.** Tape directement dans la fenêtre du bot :

```
comptes
join discord.gg/abc123 1 3
join discord.gg/abc123 tous
```

- `dashboard` réaffiche le lien du dashboard web et l'ouvre dans ton navigateur.
- `comptes` liste les comptes avec leur numéro, leur nombre de serveurs et s'ils sont en vocal. Les tokens ne sont jamais affichés : on choisit les comptes par leur numéro.
- `join <lien> [numéros|tous]` fait rejoindre le serveur aux comptes choisis, l'un après l'autre. Sans numéro, tous les comptes y vont.

Ce n'est pas un outil pour rejoindre des serveurs en masse :
- **Une seule invitation à la fois.**
- **Une pause de 20 s entre deux comptes** (`JOIN_GAP_SECONDS`).
- **5 serveurs au plus par compte et par jour** (`JOIN_DAILY_LIMIT`), comptés dans la base même après un redémarrage.
- **Pas de doublon** : un compte déjà sur le serveur est sauté, sans requête.
- **Arrêt immédiat** si Discord demande un captcha ou ralentit les requêtes : les comptes suivants ne tentent pas, et il faut rejoindre à la main dans l'appli Discord. Le bot ne résout jamais de captcha.
- Comme dans l'appli, le compte valide l'accueil et le règlement du serveur en arrivant.

Rien de tout ça ne garantit l'absence de bannissement : Discord surveille les comptes qui rejoignent des serveurs par le code.

Les tokens donnent un accès complet aux comptes : ne les partage jamais et garde-les uniquement dans `.env`. Les selfbots vont contre les règles de Discord, et plus il y a de comptes, plus le risque de bannissement augmente.

</details>

<details>
<summary><b>✦ Fiabilité</b></summary>

<br>

| Problème | Ce que fait le bot |
|---|---|
| Une musique échoue (lien expiré, coupure réseau, YouTube qui refuse) | Nouvel essai automatique avec un lien frais, sans message dans le salon. Si ça échoue encore, message clair et passage à la suivante |
| Le flux se fige (plus rien n'arrive pendant 25 s) | Le chien de garde coupe et relance la musique |
| Le vocal ne répond pas | 15 s max, deuxième essai, puis « réessaie dans un instant » au lieu d'une attente infinie |
| Le bot est expulsé ou déconnecté du vocal | État remis à zéro : le prochain `play` le fait revenir normalement |
| Le bot est déplacé dans un autre vocal | Il suit le nouveau salon |
| Son coupé après un `skip` (paquets rejetés par le chiffrement) | Les réglages d'envoi sont gardés d'une musique à l'autre, les numéros de paquets restent continus |
| Transition bizarre au changement de son (`skip` ou nouvelle musique) | Le son déjà en tampon de l'ancienne piste est bloqué net au lieu de se mélanger à la suivante, puis 5 trames de silence évitent le grésillement. L'horloge du son avance du temps de la coupure (plus de son accéléré au départ). La caméra et le Go Live restent ouverts jusqu'à 8 s entre deux pistes au lieu de se couper et se relancer. Chaque piste démarre en fondu de 0,3 s, et une musique se termine en fondu de 1,5 s. Entre deux musiques, le fondu enchaîné (`CROSSFADE_SECONDS`) les mélange sans blanc |
| yt-dlp se fige | Son processus est relancé tout seul après le délai |
| Trop de réponses en même temps | Elles attendent leur tour (15 s max) au lieu d'être perdues |
| Commande lente (longue playlist) | « Yabujin écrit… » s'affiche après une seconde |
| Bug de code dans une commande | Message clair pour l'utilisateur, détail technique dans la console et `data/crash.log` |
| Erreur imprévue n'importe où | Rattrapée sans arrêter le bot, notée dans `data/crash.log` |
| Session Discord invalidée | Arrêt propre au bout de 2 s (lecteurs, dashboard et base fermés), puis `Yabujin.bat` relance le bot tout seul |
| Le bot plante en boucle dès le démarrage | `Yabujin.bat` espace les relances : 3 s, 6 s, 12 s… jusqu'à 5 min, puis revient à 3 s après 2 min de marche normale |
| ffmpeg déplacé par une mise à jour winget | Retrouvé automatiquement au démarrage, l'ancien dossier du PATH est signalé |
| `data/crash.log` trop gros | Renommé en `crash.log.1` au-delà de 2 Mo |

</details>

<details>
<summary><b>✦ Sécurité et discrétion</b></summary>

<br>

**Anti-spam**
- Délai minimum `SPAM_COOLDOWN_MS` entre deux commandes.
- Au-delà de `SPAM_BURST_LIMIT` commandes en `SPAM_BURST_WINDOW_SECONDS` : sourdine de 60 s, puis 120 s, puis 240 s.
- Même commande avec le même texte (`play Johny smile cash`) `SPAM_REPEAT_LIMIT` fois (3) en `SPAM_REPEAT_WINDOW_SECONDS` (60 s) : sourdine. Un doublon envoyé moins de 8 s après est ignoré, donc rien n'est ajouté deux fois à la file. Les commandes sans texte (`skip`, `q`) ne comptent pas comme répétition.
- Plus de `SPAM_MINUTE_LIMIT` commandes (15) en une minute : sourdine.
- **Une sanction annule le spam** : les sons ajoutés par la personne pendant la dernière minute sont retirés de la file, sur tous les comptes. Le son en cours n'est pas coupé. Le message de sourdine indique combien d'ajouts ont été annulés.
- Une commande encore en recherche au moment de la sanction est jetée, et la personne ne reçoit plus aucune réponse jusqu'à la fin de sa sourdine.
- Un même son n'entre jamais deux fois dans la file pour la même personne : le bot répond « Déjà dans la file · position N ». Le même titre en `play` et en `video` compte comme deux choses différentes.
- Après `SPAM_STRIKES_BEFORE_BAN` sourdines en une heure : blacklist de `SPAM_AUTO_BAN_HOURS` h.
- Une limite globale protège aussi le compte.

**Débit sortant** : `OUTGOING_PER_5S` messages max toutes les 5 s.

**Réseau**
- Les adresses locales et privées sont refusées aux membres, y compris les IP déguisées (décimales, hexadécimales, IPv6 mappées) et les noms de domaine qui pointent vers le réseau local.
- Une seule liste de réseaux interdits (`src/security/network.js`) sert aux liens des membres et aux images téléchargées (pochettes, avatars, pièces jointes).
- Les redirections sont vérifiées une par une : un lien public qui renvoie vers `192.168.x.x` est coupé avant la requête (titres de page, liens Spotify/Deezer/Apple, images).
- Pour une demande de membre, l'extracteur yt-dlp refuse toute connexion vers une adresse locale, et les flux qu'il renvoie sont vérifiés avant d'être donnés à ffmpeg. Les owners gardent l'accès au réseau local.
  - Requêtes normales : le nom de domaine est vérifié au moment où Python le résout.
  - Requêtes qui imitent un navigateur (curl_cffi, utilisé par Kick, SoundCloud, TikTok, Vimeo, Reddit…) : libcurl résout les noms lui-même, sans passer par Python. Le bot vérifie donc l'adresse IP réellement connectée, juste avant l'envoi de chaque requête, redirections comprises : une page publique qui renvoie vers `127.0.0.1` ou `192.168.x.x` est coupée sans que la requête parte. L'erreur affichée est « Adresse réseau locale refusée. ».
- Une résolution DNS qui ne répond pas en 4 s est traitée comme locale.
- ffmpeg n'accepte que `http/https/tls/tcp/crypto/httpproxy` : une playlist m3u8 piégée ne peut pas lui faire lire un fichier du PC.
- Pour les paroles et la pochette, le bot n'envoie que l'artiste, le titre et la durée à `lrclib.net` et `api.deezer.com`, en passant par le même contrôle réseau. Les réponses sont limitées en taille (1 Mo pour les paroles, 512 Ko pour Deezer) et en temps (2,5 s et 1,8 s), et seules les images du CDN Deezer (`dzcdn.net`) sont acceptées comme pochette.

**Fichiers locaux** : réservés aux owners. `yabujin play C:\Users\moi\Music\son.mp3` (guillemets acceptés, donc « Copier en tant que chemin » marche). Plus simple : la bibliothèque de la page Lecture du dashboard.

**yt-dlp** : la requête passe après `--` (aucune injection d'option) et la config globale est ignorée.

**Discrétion**
- Commandes effacées : toujours celles du compte lui-même, celles des autres seulement avec la permission « Gérer les messages ».
- Les réponses s'autodétruisent, et la plaque « Lecture » disparaît à la fin du média.
- Aucune mention qui ping, aucun aperçu de lien.
- Ménage complet à l'arrêt (Ctrl+C).

</details>

<details>
<summary><b>✦ Configuration</b></summary>

<br>

| Variable | Défaut | Rôle |
|---|---|---|
| `DISCORD_TOKEN` | | Token du compte qui fait tourner le bot |
| `PREFIX` | `yabujin` | Préfixe des commandes |
| `OWNER_IDS` | | IDs owners en plus du compte |
| `ALLOWED_GUILD_IDS` | tous | Serveurs où les membres peuvent commander (n'affecte pas les groupes et les MP) |
| `ALLOW_PRIVATE_CALLS` | `true` | Lecture dans les appels de groupe et en MP |
| `REPLY_STYLE` | `image` | `image` : réponses en cartes image. `text` : réponses en texte NFO |
| `DASHBOARD` | `true` | Panneau d'admin web local (`false` pour le couper) |
| `DASHBOARD_PORT` | `7177` | Port du dashboard, sur `127.0.0.1` seulement |
| `DASHBOARD_OPEN` | `false` | Ouvre le dashboard dans le navigateur à chaque démarrage |
| `DASHBOARD_MUSIC_DIR` | ton dossier Musique | Dossier listé dans la bibliothèque de la page Lecture |
| `EXTRA_TOKENS` | vide | Tokens des comptes supplémentaires, séparés par des virgules : un vocal de plus par compte |
| `JOIN_GAP_SECONDS` | `20` | Pause entre deux comptes quand ils rejoignent un serveur avec `join` |
| `JOIN_DAILY_LIMIT` | `5` | Serveurs rejoints au plus par compte et par jour avec `join` |
| `PRESENCE` | `true` | Présence du compte : écoute en cours, ou texte tournant au repos |
| `PRESENCE_STATUS` | `online` | `online`, `idle`, `dnd` ou `invisible` |
| `PRESENCE_EMOJI` | `:emojiyabujin:` | Emoji devant le statut perso : un emoji normal, ou un emoji de serveur `:nom:` (cherché dans les serveurs du compte) ou `<:nom:id>` (Nitro obligatoire, sinon retour au 🩸) |
| `PRESENCE_APP_ID` | vide | Identifiant d'une application Discord « Yabujin » : pochettes et bouton dans la présence |
| `REPLY_ANIMATION` | `readme` | `readme` : chaque réponse est la page du README animée. `mille-pattes` : cartes du thème avec le mille-pattes au Draco. `off` : cartes fixes |
| `REPLY_THEME` | `laque` | Thème des cartes : `verre-noir` (affiches et verre fumé, tout en images), `laque` (style du dashboard, animé), `rouge`, `profil`, `retro`, `givre`, `givre-simple`, `terminal`, `neon`, `polaris`, `aurore`, `blizzard`, `minuit`, `cristal`, `sang` |
| `DELETE_COMMANDS` | `true` | Efface les commandes |
| `REPLY_TTL_SECONDS` | `12` | Durée de vie des réponses |
| `ERROR_TTL_SECONDS` | `8` | Durée de vie des erreurs |
| `NOW_PLAYING_TTL_SECONDS` | `30` | Durée de vie max de la plaque « Lecture » |
| `OUTGOING_PER_5S` | `4` | Messages sortants max toutes les 5 s |
| `SPAM_*` | voir les valeurs par défaut dans `src/config.js` | Anti-spam |
| `MAX_QUEUE_LENGTH` | `50` | Taille de la file |
| `MAX_PLAYLIST_ITEMS` | `50` | Titres ajoutés par playlist |
| `TIKTOK_HUMOUR`, `TIKTOK_MUSIQUE`, `TIKTOK_ACTU` | sélection Yabujin | Comptes TikTok de chaque catégorie du mode TikTok, séparés par des virgules (20 au plus) |
| `TIKTOK_SNAP` | sélection Yabujin | Créateurs Snapchat publics dont les Spotlight passent dans le mode TikTok (20 au plus) |
| `TIKTOK_POURTOI` | sélection Yabujin | Gros créateurs TikTok FR de la catégorie « pour toi » (vidéos à 50 000 vues ou plus) |
| `TIKTOK_ACTU_SECONDS` | `20` | Durée max d'une actu : un reportage plus long est coupé tout seul, avec un fondu (5 à 180 s) |
| `TIKTOK_MAX_SECONDS` | `180` | Hors actu : au-delà, une vidéo est sautée automatiquement (15 à 600 s) |
| `TIKTOK_FEED_LIMIT` | `12` | Vidéos les plus récentes gardées par compte à chaque renouvellement (toutes les 10 min) |
| `MAX_QUEUE_PER_USER` | `3` | Titres en file par membre |
| `MAX_TRACK_MINUTES` | `180` | Durée max d'un média |
| `VPN_CHECK` | `off` | `mullvad` : au lancement, le bot attend que Mullvad soit connecté avant de toucher internet, puis prévient dans la console si le VPN se coupe (voir « VPN ») |
| `MAX_QUERY_LENGTH` | `300` | Longueur max d'une requête |
| `DEFAULT_VOLUME` | `60` | Volume de départ |
| `SAFE_VOLUME` | `80` | Volume max d'un membre (un owner peut aller jusqu'à 200) |
| `IDLE_LEAVE_SECONDS` | `120` | Départ auto quand rien ne joue |
| `ALONE_LEAVE_SECONDS` | `60` | Départ auto quand le bot est seul dans le vocal |
| `MUSIC_DISPLAY` | `camera` | `camera` : son direct et scène animée. `go-live` : passe par un partage d'écran |
| `MUSIC_VISUALIZER` | `true` | Lecteur 720p : pochette nette, halo qui pulse sur les basses, spectre en barres, progression et chrono. `false` : onde dorée sur la scène tirée de ta bannière (`assets/pp/scene.png`) |
| `MUSIC_LYRICS` | `true` | Paroles karaoké synchronisées en bas du lecteur (il faut le visualiseur) |
| `MUSIC_SNOW` | `true` | Neige derrière la pochette et les textes du lecteur (il faut le visualiseur) |
| `CROSSFADE_SECONDS` | `6` | Fondu enchaîné entre deux musiques, en secondes (0 à 12, 0 le coupe) |
| `VIDEO_ENCODER` | `auto` | `auto` essaie la carte graphique (AMD `amf`, NVIDIA `nvenc`, Intel `qsv`), puis le processeur. `software` force le processeur |
| `VIDEO_PRESET` | `superfast` | Preset x264 |
| `VIDEO_MAX_HEIGHT` | `720` | Hauteur de la vidéo |
| `VIDEO_PORTRAIT_MAX_HEIGHT` | `1280` | Hauteur maximale des vidéos verticales |
| `VIDEO_FPS` | `30` | Images par seconde maximum (une vidéo à 24 i/s reste à 24) |
| `VIDEO_BITRATE_KBPS` | `3000` | Plafond du débit vidéo Go Live |
| `AUDIO_BITRATE_KBPS` | `160` | Débit audio |
| `MEDIA_PREFETCH` | automatique | Médias à préparer en parallèle, selon le nombre de cœurs logiques (six max) |
| `PACING_MBPS` | `20` | Vitesse d'envoi minimale des paquets vidéo. Plus haut, les images clés partent d'un bloc et l'image saccade moins. Baisse-le si ta connexion envoie moins vite |
| `PYTHON_PATH` | `python` | Python qui fait tourner le module yt-dlp (moteur rapide) |
| `YTDLP_PATH`, `FFMPEG_PATH` | | Chemins si absents du PATH (`yt-dlp.exe` sert de secours). ffmpeg est aussi cherché tout seul dans les dossiers d'installation courants |

</details>

<details>
<summary><b>✦ Tests</b></summary>

<br>

```powershell
npm test
```

549 tests en 23 s environ, sans Discord, sans toucher au vrai `.env` ni à `data/` : chaque test travaille dans un dossier temporaire et une base SQLite jetable.

| Fichier | Ce qui est vérifié |
|---|---|
| `network.test.js` | Adresses locales et privées refusées (IPv4, IPv6, IPv6 mappées, 6to4, NAT64, `.local`, noms sans point) |
| `sanitize.test.js` | Requêtes nettoyées, liens locaux refusés aux membres (y compris `2130706433` et `0x7f000001`), fichiers locaux réservés aux owners, raccourcis Twitch et Kick |
| `http.test.js` | Miniatures YouTube : version 1280×720 proposée avant la standard, miniature de vidéo reconnue pour la remplacer par la pochette d'album, artiste et titre tirés du nom de la vidéo. Chaque redirection vérifiée : une page publique qui renvoie vers `192.168.x.x` est coupée avant la requête, boucles stoppées, images trop lourdes refusées. Un lien vers un énorme fichier n'est lu que sur 512 Ko, les réponses JSON trop lourdes ou cassées sont ignorées |
| `env-file.test.js` | Écriture du `.env` : guillemets, retours à la ligne refusés, doublons fusionnés, sauvegarde, refus si le fichier a changé |
| `guard.test.js` | Anti-spam : délai, rafale, silence, ban à la récidive, doublons, répétitions, owners |
| `storage.test.js` | Whitelist et blacklist (owners intouchables, bans expirés), prevnames |
| `images.test.js` | Chaque image du bot listée une fois, image réenregistrée sans métadonnées, emoji en carré 128 transparent, recadrage à la taille de l'ancienne, faux fichier, fichier vide, trop lourd ou trop petit et place inconnue refusés, retour à l'ancienne dans les deux sens, bonne version même après plusieurs envois dans la même seconde, 5 versions gardées, aperçu léger |
| `accounts.test.js` | Token jamais montré (4 derniers caractères), test auprès de Discord, token refusé, faux, déjà branché ou de bot, ajout au `.env` avec copie puis connexion, token retiré si la connexion échoue, 8 comptes en plus au plus, retrait (jamais le principal), synchro du profil un compte à la fois avec bannière sautée sans Nitro, arrêt net sur captcha |
| `collect-api.test.js` | Comptes listés sans token, token refusé jamais écrit, image reçue seulement avec l'en-tête du panneau, aperçu, routes de la collecte fermées sans session, explorateur (texte sans accent, nom de serveur, ID, type, source, serveur, période, recherche trop courte et serveur invalide refusés), suppression d'une sélection puis annulation à l'identique, suppression par filtre, « tout » jamais effacé sans le demander, résultats qui ont changé refusés, personne ignorée jamais relevée puis relâchée, historique d'une personne, derniers relevés, statistiques sur 14 jours, lecture seule, scan, sauvegarde et oubli depuis le panneau |
| `collect.test.js` | Source de chaque relevé, base qui refuse d'écrire puis réessai sans perte, attente gardée à l'arrêt et reprise, fichier d'attente abîmé mis de côté, fichier d'attente gardé tant que la base refuse d'écrire, corbeille gardée dans la base après un redémarrage, ancienne corbeille gardée quand une suppression ne trouve rien, tri piégé ignoré, annuler l'oubli d'une personne ignorée qui la relâche, relevés en attente d'une personne ignorée jamais écrits, écouteurs retirés avec le compte et compte jamais attaché deux fois, lot de membres compté comme un événement, scans par lots, événements écoutés (messages, réactions, frappe, vocal, arrivées), nouveau scan après reconnexion et sur un nouveau serveur, plusieurs comptes (même relevé écrit une fois, serveurs différents réunis, caches fusionnés, ancien nom jamais remis devant, compte retiré), totaux et nouveaux par jour, sauvegarde vérifiée et 7 jours gardés, carte Collecte du dashboard |
| `people.test.js` | Polices fantaisie ramenées au texte simple, recherche de pseudo classée (exact, début, milieu), ancienne base préparée une seule fois avec index, compteur de commandes, fiche tirée du profil Discord ou de l'historique seul, carte image rendue, commande `info` (fiche, recherche, mention, pseudo trop court, aucun résultat) et absence des anciennes commandes `whowas` et `note`, à travers le vrai routeur |
| `cards.test.js` | Thème rouge : aide, lecture, file (même très longue), état et listes en 2400×1528 PNG à fond transparent (coin vide vérifié) sans réseau et sous la limite d'envoi, nom de fichier en .png, confirmations et erreurs en bandeau transparent, une icône dédiée par commande de l'aide, pochettes et avatars transmis à la file et au bandeau |
| `player.test.js` | Salon vocal plein ou interdit : refus immédiat, sans attendre le délai de connexion de Discord |
| `crossfade.test.js` | Vrai lecteur, vraie librairie et vrai ffmpeg sur un faux salon vocal : la musique suivante prend la main au moment exact du fondu, sans trou dans le son, sans trame de silence, caméra jamais coupée |
| `vault.test.js` | Coffre-fort : textes et images rangés par catégorie, doublons refusés, faux fichiers, SVG et images minuscules refusés, métadonnées retirées, GIF gardé animé, mots interdits même déguisés, quotas des membres et pas des owners, verrous membre et owner, numéros jamais réutilisés, fichiers effacés avec l'objet, filtres et recherche, ajouts simultanés. Commande : `vault` sans préfixe seulement avec une vraie sous-commande, un numéro ou une mention, `vault add` qui reconnaît seul un texte (« Textes ») ou des images (« Images »), `#catégorie` facultative, aide si rien n'est donné, texte sur plusieurs lignes, catégorie entre guillemets, réponse en MP (même pour une erreur en cours de route), coffre d'un autre fermé aux membres, pièces jointes hors Discord refusées avec la raison, rangement sans « ajoute », catégorie et objet ouverts par leur nom ou numéro, faute de frappe repérée, texte du message auquel on répond, aide quand le coffre est vide. Place : 1 Go par défaut, envoi trop lourd refusé avec la place, message « contacte Pawel » plein ou presque, place agrandie par un owner ou Pawel et refusée aux membres, tailles en Go, Mo et To. Corbeille : supprimer, restaurer, vider, numéros jamais réutilisés, fichier gardé quand une image revient, ménage après 30 jours et à l'heure des objets éphémères, corbeille la plus ancienne libérée quand la place manque. Partage en MP seulement à quelqu'un qui utilise le bot. Export .zip en MP avec sommaire (pas depuis le compte du bot), d'une seule catégorie, catégorie vide refusée, catégorie nommée comme un périphérique Windows (« Aux », « Con »…) extractible. MP fermés : avis dans le salon sans rien du coffre, et l'export n'est pas bloqué 10 minutes pour rien. Panneau : session, en-tête obligatoire pour l'envoi, aucun nom de fichier exposé, chemin piégé, actions, téléchargement .zip du coffre ou d'une catégorie |
| `encoding.test.js` | Base64, hexadécimal et binaire aller-retour avec accents, entrées invalides refusées, morse, ROT13, César, encodage d'adresse, décodage automatique en plusieurs couches, démasquage (polices, petites capitales, invisibles, zalgo) sans perdre les accents, écritures mélangées, empreintes connues, résultat toujours en bloc de code, `url` qui repère traçage d'IP, raccourcis, faux sites, @ piégé et punycode sans jamais ouvrir le lien, aucun faux positif sur les vrais sites, âge du site, `invite` sans rejoindre, `snowflake`, QR code PNG |
| `tools.test.js` | `couleur` (codes à 3 ou 6 chiffres, nom le plus proche, carré PNG), `id`/`age` pour soi ou la personne à qui on répond, `roles` triés sans @everyone, `serveur` sans lien, `emoji` depuis le CDN de Discord, domaines et IP reconnus sans confondre un pseudo, registre trouvé dans l'annuaire officiel de l'IANA (bloc le plus précis), propriétaire d'un domaine jamais affiché, aucune ville ni position pour une IP, adresses privées refusées sans requête, `whois` qui choisit seul entre registre et fiche Discord |
| `vpn.test.js` | État de Mullvad lu sans jamais garder l'IP réelle, repli sur le site de Mullvad sans la commande, attente avant le démarrage avec rappels, aucune attente si déjà connecté, alerte une seule fois quand le VPN se coupe puis revient, blocage du trafic sans VPN lu |
| `pictures.test.js` | `pp` et `banniere` : image envoyée en fichier sans aucun lien dans le texte, personne à qui on répond, photo propre au serveur, image hors du CDN de Discord jamais téléchargée, argument invalide, bannière lue dans le profil, auteur du message retrouvé même s'il n'est pas en cache, jamais le bot |
| `router.test.js` | Préfixe, `vault` sans préfixe (vraie sous-commande seulement, inconnus ignorés sans bruit), alias, inconnus et bannis ignorés, commandes owner, serveurs autorisés, sanction du spam, erreurs internes masquées |
| `parsers.test.js` | Liens d'invitation, choix des comptes, dédoublonnage multi-comptes, liens TikTok piégés |
| `dashboard.test.js` | Vrai serveur local : hôte étranger refusé, clé, cookie strict, API fermée sans session, anti-CSRF, origine étrangère, corps trop lourd, noms piégés |
| `ffmpeg-locate.test.js` | Recherche de ffmpeg : `FFMPEG_PATH`, PATH, dossier WinGet déplacé par une mise à jour, Scoop, introuvable |
| `restart.test.js` | Relances de `Yabujin.bat` : pause doublée à chaque arrêt rapide jusqu'à 5 min, remise à 3 s après une vraie session, valeurs vides ou abîmées. Vrai `.bat` lancé avec un faux bot : pauses de 3, 6 puis 12 s, relance immédiate demandée par le dashboard, réglage corrigé, outil de relance absent |
| `visual.test.js` | Vrai rendu ffmpeg du visualiseur : 1280×720, 30 i/s, son présent, live sans progression, reprise au milieu d’un titre, scène 640×360 quand le visualiseur est coupé, ligne de paroles qui s'allume au bon moment (pixels mesurés), aussi après une reprise, neige, fichiers nettoyés |
| `lyrics.test.js` | Paroles : fichiers LRC (plusieurs horodatages, décalage, caractères cachés), bonne version choisie par la durée, recherche de secours, cache et requête partagée, réseau coupé ou bloqué. Karaoké : défilement et balayage calculés à chaque instant, reprise au milieu. Pochette : bon artiste et bon titre seulement, image hors CDN Deezer refusée, image intégrée à un vrai mp3 |
| `extractor.test.js` | Vrai extracteur Python : réseau local refusé pour un membre, permis pour un owner. Requêtes curl_cffi (imitation de navigateur) : connexion vers une IP locale coupée avant l'envoi, aussi après une redirection depuis une page publique ; un owner passe toujours |
| `tiktok-feed.test.js` | Mode TikTok : date tirée de l'ID, durée lue dans le MP4, score, seuils de vues, actu périmée, pubs, vidéos IA, faux et cringe écartés, anti-redite, alternance des catégories, vidéo trop longue sautée, reportage coupé à 20 s, secours yt-dlp |
| `tiktok-scene.test.js` | Légendes sans hashtags, vues et ancienneté, cadrage vertical ou horizontal, vrai rendu ffmpeg 1280×720, reportage coupé avec fondu au noir |
| `handoff.test.js` | Enchaînement des pistes : caméra et Go Live gardés entre deux titres, coupés si rien ne suit, son restant de l’ancienne piste bloqué, silence de fin. Fondu : son envoyé compté, coupure pile au moment demandé, fondu refusé au dernier moment, passage de main sans silence |
| `pacing.test.js` | Horloge RTP avancée du temps de la coupure, nouveau codec repart de zéro, passage des 32 bits |
| `live-playlist.test.js` | Live HLS servi par morceaux comme Kick et Twitch : vraie playlist lue par ffmpeg sans boucler, playlist repérée par son chemin `.m3u8` ou par le protocole donné par le vrai extracteur, reconnexion gardée pour un flux classique |
| `fades.test.js` | Fondu d’entrée sur chaque piste, fondu de sortie en fin de musique ou à la limite, reprise à une position avec le fondu de fin bien calé, stéréo gardée sans rotation, fondu enchaîné progressif et sans creux au départ, vrai rendu ffmpeg mesuré |
| `library.test.js` | Bibliothèque : formats, noms piégés (`..`, `CON.mp3`, `.exe`), chemins qui sortent du dossier, envoi trop lourd effacé, suppression limitée aux envois. Lecture depuis le panneau : vocal de l'owner, « jouer maintenant », fichier vidéo, position, pause, vraie raison d'un échec affichée (live hors ligne, introuvable). Vrai serveur : envoi d'un mp3, origine étrangère, en-tête manquant, mauvais type |
| `snapchat.test.js` | Spotlight lus depuis une page de profil, vidéos hors CDN Snapchat refusées, légende générique masquée, catégorie Snap du mode TikTok |
| `quran.test.js` | Mode Coran : demande lue (sourate, passage, récitateur, direct ; douâs et voix absentes refusées avec la raison), catalogue mp3quran (19 voix, dossiers bien formés, adresse du fichier, dossier ou numéro trafiqué refusé, minutage cohérent de Kursi et de la fin d'Al-Baqara, sourate absente jamais demandée), tirage et anti-redite, piste (durée sondée pour une sourate, coupe sans sonde pour un passage, fichier absent abandonné, sonde limitée au https), session (fichier absent, en erreur ou trop long sauté, dossiers effacés), filtre anti-magie et badge vérifié du direct KSA Qur'an TV, arrêt et annulation, vrai rendu ffmpeg : sourate en audio seul (fond, onde, barre), passage coupé au bon endroit, direct vertical |
| `presence.test.js` | Emoji du statut : `:emojiyabujin:` par défaut et retrouvé dans les serveurs du compte, 🩸 si introuvable ou sans Nitro, emoji normal accepté, emoji de serveur `<:nom:id>` (animé ou non) lu, texte ou code mal écrit refusé, même validation dans les réglages |
| `relations.test.js` | Pseudos piégés (invisibles, inversions de sens, zalgo, caractères géants, noms trop longs) et graphe de relations : variantes d'un nom regroupées et rangées par date, aucun serveur à l'identifiant douteux, jamais relié à soi-même, ami au même pseudo non dupliqué, tag de clan posé sur le bon serveur |
| `console.test.js` | Console d'owner : aucune ligne plus large que la fenêtre (60, 78, 120, 200 colonnes), bandeau en cadre fermé aux lignes de même largeur, bandeau d'une ligne en fenêtre étroite, aucun code couleur hors terminal, lien du dashboard intact, caractères de contrôle neutralisés |
| `verre.test.js` | Thème verre noir : carte laissée telle quelle hors d'une commande, commande d'origine transmise à la carte, image seule de `pp` mise en carte, chaque commande lancée dans sa portée par le routeur, aide d'un membre sans les commandes owner, HTML réservé aux icônes, aucun lien ouvert, « Commande refusée » réservé aux vraies erreurs, une affiche par commande annoncée, rendu réel en WebP de 1 280 px |
| `laque.test.js` | Thème laque : Markdown découpé en morceaux sûrs (mentions, gras, code, balises HTML laissées en texte), bonne mise en page pour chaque carte, mentions résolues dans les titres, HTML injecté réservé aux icônes, vraie carte fixe en PNG transparent et vraie notification animée (sauté si Edge et Chrome sont absents) |
| `petals.test.js` | Décor du dashboard : pétales qui tombent et poussière dorée qui monte, en quantité mesurée, rien qui bouge quand Windows demande moins d'animations, nettoyage |

Les tests de rendu et d'extraction ont besoin de ffmpeg et du module Python yt-dlp : sans eux, ils sont sautés, pas en échec.

<details>
<summary><b>✦ Visuels et structure</b></summary>

<br>

| Fichier | Usage |
|---|---|
| `assets/profil.svg` | Page animée (mains gantées, ruban doré, mille-pattes), source de `assets/page/` |
| `assets/page/` | En-tête animé de cette page, découpé pour les réponses en page README |
| `assets/banniere.svg` | Ancien opening animé : aurores boréales vertes, dévoilement, halo, scintillement des gemmes |
| `assets/readme.svg` | Ancienne présentation animée du README |
| `assets/logo.png` | Logo principal |
| `assets/pp/` | Photo de profil du compte : logo rouge qui coule, en GIF, WebP et PNG (`npm run pp`) |
| `assets/pp/banniere.png` | Bannière (1024×361) : bandeau en haut de chaque panneau des Réglages du dashboard. Source des trois images suivantes |
| `assets/pp/pochette.png` | Pochette de secours (720×720) quand un titre n'a pas de miniature, pour le lecteur caméra |
| `assets/pp/miniature.jpg` | Miniature Go Live de secours (1024×576) si la miniature du titre ne peut pas être dessinée |
| `assets/pp/scene.png` | Fond de la scène musicale quand `MUSIC_VISUALIZER=false` (640×360) |
| `assets/pp/epines.png` | Épines chromées détourées en PNG transparent (736×820), posées en bas du panneau photo de la carte lecture. Sans ce fichier, la carte s'affiche sans elles |
| `assets/pp/epines-original.webp` | Image d'origine des épines (fond rouge vers noir), source du détourage |
| `assets/pp/apercu-camera.jpg` | Capture du lecteur caméra (vrai rendu ffmpeg), vignette du choix « Caméra » dans le dashboard |
| `assets/centipede/` | Draco et son masque doré, portés par le mille-pattes des cartes animées |
| `assets/wordmark.png` | Wordmark YABUJIN : liquide rouge, U en chrome doré (même recette que SK8RT) |
| `assets/titres/` | Titres de section en New Rocker chromé |
| `assets/fonts/` | Metal Mania et New Rocker (SIL Open Font License), fournies. À ajouter soi-même : Clash Display et Satoshi du thème rouge (ITF Free Font License, `FFL-Fontshare.txt`), Ace Records pour le YABUJIN vertical (usage personnel seulement, `AceRecords-Licence.txt`) |
| `assets/reverb.wav` | Réponse de salle stéréo (1,7 s) pour la résonance |
| `assets/neige.mp4` | Neige en boucle (640×360 en niveaux de gris, 16 s, 30 i/s) derrière le lecteur caméra (`npm run visuels`) |
| `assets/embers.apng` | Étincelles en boucle (640×360, 6 s, 24 i/s), aperçu du dashboard |
| `assets/source/` | Calques d'origine |

En mode musique, la caméra affiche un lecteur généré pour chaque titre :

- **Fond** : la pochette, très floutée et assombrie, avec un vignettage. Elle donne l'ambiance sans gêner la lecture.
- **Pochette** : la vraie image de la musique, carrée, nette, coins arrondis, ombre portée. Dans l'ordre : l'image intégrée au mp3 (fichier local), sinon la pochette d'album trouvée sur Deezer (seulement si l'artiste et le titre correspondent exactement, jamais une pochette au hasard), sinon la miniature du lien (bandes noires et coins « vevo » rognés), sinon la pochette de secours `assets/pp/pochette.png` tirée de ta bannière.
- **Neige** : des flocons tombent derrière la pochette et les textes, sur trois plans à des vitesses différentes, en boucle de 16 s sans saut (`assets/neige.mp4`, `MUSIC_SNOW`). Elle s'atténue en bas pour laisser lire les paroles.
- **Halo** : une lueur de la couleur dominante de la pochette entoure la pochette et pulse avec les basses.
- **Textes** : « EN ÉCOUTE » (ou « ● EN DIRECT » en rouge pour un live), le titre sur deux lignes au plus, coupé proprement, puis l'artiste. « (Clip officiel) », « (Audio) », « feat. … » sont retirés du titre.
- **Spectre** : 32 barres symétriques avec une lueur, calculées par transformée à Q constant (`showcqt`) de 40 Hz à 7 kHz. Chaque barre est mesurée par rapport à son propre pic récent, donc les aigus bougent autant que les basses, même sur un morceau calme. Les barres retombent en douceur, et un trait discret marque chaque barre au repos.
- **Progression** : barre avec curseur, temps écoulé qui défile et durée totale. Rien pour un live, juste le temps écoulé.
- **Paroles karaoké** (`MUSIC_LYRICS`) : en bas de l'écran, la ligne chantée se remplit de gauche à droite en néon, à la couleur de la pochette, au rythme estimé du chant. La ligne suivante attend dessous, plus discrète, puis monte en douceur quand son tour arrive. Les paroles synchronisées viennent de LRCLIB (gratuit, sans clé) : le bot choisit la version dont la durée colle au morceau (3 s d'écart au plus), sinon il n'affiche rien plutôt que des paroles décalées. Elles restent calées après un déplacement dans le titre ou une pause. Pas de paroles pour un live. Les paroles et la pochette des titres suivants de la file sont cherchées à l'avance.

La scène est en 1280×720 à 30 images par seconde, encodée en H264 profil Baseline (`superfast`, 2,8 Mb/s au plus), comme les caméras des clients Discord. Les spectateurs décodaient mal le profil High, qui donnait un chargement sans fin. Les images fixes ne sont décodées qu'une fois, et x264 et les filtres ont un nombre de threads limité : environ un demi-cœur de processeur pendant la lecture. Si le ffmpeg installé n'a pas les filtres nécessaires, le bot revient à l'ancienne scène.

L'encodage s'adapte au contenu (CRF 22) : environ 1,5 à 1,8 Mb/s, plafonné à 2,8 Mb/s. Une image clé part chaque seconde (80 Ko environ), donc un spectateur qui arrive voit l'image en moins d'une seconde.

Préparer la scène prend environ 400 ms, 800 ms avec les paroles (première recherche ; ensuite c'est en cache). Avec les paroles et la neige, ffmpeg calcule la scène environ 3,5 fois plus vite que le temps réel. Ça se fait pendant l'attente imposée par YouTube, donc sans retard en plus. ffmpeg la calcule environ 4 fois plus vite que le temps réel. 2 s après le début d'un titre, le bot renvoie le signal caméra à Discord, au cas où le premier aurait été raté.

Le wordmark reprend la recette du titre SK8RT :

- police Metal Mania étirée et penchée, avec des pointes aux angles vifs ;
- lettres en liquide rouge : bords déformés, coulures, perles, gouttelettes, volume éclairé et halo néon ;
- le U en chrome recoloré en or.

Les titres de section sont en New Rocker chromé. La régénération demande Python avec `numpy`, `opencv-python` et `pillow`. Rien de tout ça n'est nécessaire pour faire tourner le bot. Pour régénérer les visuels, puis le README :

```powershell
npm run assets
```

```powershell
npm run readme
```

```
src/
  env.js                posé avant tout le reste : .env, threads, logs, recherche de ffmpeg
  index.js              démarrage, câblage, console, arrêt propre
  restart.js            pause avant relance pour Yabujin.bat, doublée à chaque arrêt rapide
  config.js             lecture du .env
  brand.js              identité : nom, lettres gothiques, chemins des visuels
  fleet.js              comptes synchronisés : qui répond, une seule réponse par commande
  worker.js             un compte : client Discord, lecteur, présence, envoi des réponses
  joiner.js             commande console join : rejoindre un serveur avec les comptes choisis
  router.js             préfixe, accès, anti-spam, envoi aux commandes
  calls.js              appels de groupe et MP, présents dans le vocal
  player.js             file, préchargement, lecture, fondu enchaîné, volume, départ auto
  presence.js           activité du compte : écoute en cours, texte tournant, statut perso
  profile.js            lecture et copie locale du profil Discord du bot
  db.js                 base SQLite (data/yabujin.db), schéma, import des anciens JSON
  backup.js             sauvegarde quotidienne vérifiée de la base, 7 jours gardés
  images.js             images du bot : liste, envoi vérifié et nettoyé, anciennes versions
  collect.js            collecte des pseudos : un coordinateur pour tous les comptes, événements, scans par lots
  names.js              historique des pseudos (prevnames) avec source, file d'écriture et recherche
  vault.js              coffre-fort : catégories, images vérifiées et nettoyées, filtres, verrous, quotas, corbeille, éphémères
  vpn.js                vérification de Mullvad : attente au lancement, surveillance pendant que le bot tourne
  zip.js                écriture de fichiers .zip sans dépendance (export du coffre)
  fold.js               forme simple d'un nom (accents, polices fantaisie, petites capitales)
  person.js             fiche : profil Discord public et données du bot réunis
  usage.js              compteur de commandes par personne
  users.js              chargement des profils avant une carte
  dashboard/
    server.js           serveur web local : clé, cookie, sécurité, fichiers, flux temps réel
    journal.js          journal des événements de la console et compteurs sur 7 jours
    collect-api.js      lecture de la collecte : recherche, fiche, derniers relevés, statistiques
    vault-api.js        lecture des coffres pour le panneau : liste, contenu filtré, corbeille, images, envoi, export .zip
    accounts.js         comptes : token testé, ajout et retrait dans le .env, synchro du profil espacée
    state.js            état lu en direct : comptes, lecture, accès, système, collecte
    actions.js          actions autorisées depuis le panneau, toutes vérifiées (lecture, pause, position…)
    library.js          bibliothèque : dossier Musique, envois de fichiers, chemins verrouillés
    settings-schema.js  les 75 réglages du .env : catégories, libellés, bornes, validation
    settings.js         lecture et enregistrement des réglages, secrets masqués
    env-file.js         écriture sûre du .env : vérification, sauvegarde, écriture atomique
    previews.js         aperçus des thèmes de cartes et images des catégories
    web/                la page : app.js (navigation, temps réel), decor.js (décor), app.css, settings.css,
                        player.css, lib/ (DOM sûr, formats, icônes, graphes, composants, contrôles
                        des réglages, petals.js : pétales et poussière d'or) et pages/ (une par onglet)
  commands/
    playback.js         play, video, tiktok, quran, tiktoklive, skip, queue, vol, join, help
    admin.js            stop, wl, unwl, bl, unbl, clean, status
    names.js            prevnames, info (fiche et recherche), delnames
    encoding.js         outils de texte : encodages, décodage automatique, démasquage, empreintes
    links.js            url sans visite, invitations, snowflake, QR code
    network.js          whois, dns, ip par l'annuaire officiel de l'IANA
    pictures.js         pp et bannière en fichier, sans lien
    utilities.js        id, roles, serveur, emoji, couleur
    vault.js            coffre : ajoute, liste, cherche, voir, supprime, verrou, corbeille, partage, export, réponses en MP
  security/
    access.js           owners, whitelist, blacklist
    guard.js            anti-spam
    sanitize.js         validation des requêtes, refus des liens locaux
    network.js          liste unique des réseaux privés, résolution DNS
  media/
    resolver.js         playlists, cache, recherche YouTube Music, secours yt-dlp.exe
    extractor.js        client du processus d'extraction persistant
    extractor.py        yt-dlp en module Python, gardé chaud entre les titres
    platforms.js        ponts Spotify, Apple Music, Deezer, titre de page
    tiktok.js           liens TikTok, lives, lecture des comptes publics
    snapchat.js         Spotlight des profils Snapchat publics
    tiktok-feed.js      mode TikTok : catalogue, score, anti-redite, téléchargement direct
    tiktok-scene.js     mode TikTok : panneau caméra (catégorie, compte, légende, vues)
    quran.js            mode Coran : récitateurs et dossiers mp3quran, sourates, passages minutés, tirage, direct officiel
    quran-scene.js      mode Coran : habillage caméra (fond étoilé, onde dorée, logo, sourate en arabe, récitateur, progression)
    source.js           ffmpeg : son façon Voicemeeter, volume sûr, fondus et fondu enchaîné, vidéo, halo, spectre, neige, karaoké, progression et chrono
    encoders.js         choix de l'encodeur : carte graphique ou processeur
    pacing.js           envoi plus rapide des paquets vidéo, horloge RTP continue entre les pistes
    handoff.js          relais entre deux pistes : caméra/Go Live gardés, fin de piste propre, bascule du fondu au son près
    visual.js           scène musicale : fond flouté, pochette, textes, couleur dominante, gabarit du spectre, paroles, masque de neige
    lyrics.js           paroles synchronisées LRCLIB : lecture LRC, choix de la version, cache
    cover-art.js        vraie pochette : image intégrée au mp3, pochette d'album Deezer
    stream-preview.js   miniature du Go Live : pochette, titre, thème
    http.js             fetch protégé (chaque redirection vérifiée) et images sans réseau local
    centipede.js        le mille-pattes du README : anneaux, pattes, Draco, rafales
  ui/
    console.js          console d'owner : bandeau, démarrage, journal (copié vers le dashboard), style du dashboard
    console-input.js    commandes tapées dans la console
    messenger.js        envoi limité, image ou texte, MP de secours, auto-suppression
    views.js            tous les messages, en texte et en carte
    theme.js            primitives du texte (Markdown, durées, icônes)
    nfo.js              réponses texte au style NFO Scene (34 colonnes, CP437)
    cards.js            dessin des cartes image (carte ou terminal)
    themes.js           les 11 thèmes de cards.js : couleurs, polices, décors
    rouge-card.js       thème rouge (secours du thème laque) et fiche info : panneaux rouge et noir, Clash Display et Satoshi
    display-kerning.js  crénage à la main de Clash Display pour les titres
    laque/              thème laque : browser.js (Edge invisible piloté en local, sans réseau), page.html, page.css,
                        page.js (mises en page et pétales), engine.js (données, images, capture, WebP animé)
    verre-noir/         thème verre noir : engine.js (rendu par le même Edge invisible), page.js et page.css (mise en page),
                        catalog.js (guide des commandes, affiches), scope.js (commande en cours transmise à la carte)
    rouge-icons.js      icônes vectorielles du thème rouge et leur choix par commande, libellé ou bandeau
    retro-card.js       thème retro : lecteur en métal brossé
    profile-card.js     thème profil : bannière, avatar, dégradé du compte
    page-card.js        réponses en page README : en-tête animé, ruban, titre chromé, carte
    animate.js          pose du mille-pattes sur les cartes, WebP animé
    draw.js             texte, Markdown, images et logo partagés par les cartes
    fonts.js            polices partagées
scripts/
  lettrage.py           wordmark liquide et titres chromés (Python)
  build-assets.js       logo, étincelles, réponse de salle
  build-visuels.js      pochette, miniature Go Live, scène et aperçu caméra tirés de assets/pp/banniere.png (npm run visuels)
  build-neige.js        boucle de neige assets/neige.mp4 (npm run visuels)
  build-readme.js       ancienne présentation animée du README
  build-profil.js       page du README version Yabujin (assets/profil.svg)
  build-page.js         images de l'en-tête animé (assets/page/), dessinées par Edge
  build-pp.js           photo de profil animée (assets/pp/)
  edge.js               pilotage d'Edge sans fenêtre
```

</details>

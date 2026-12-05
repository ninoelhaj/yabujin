const helpGroups = [
  {
    "title": "Musique & vidéo",
    "icon": "play",
    "rows": [
      [
        "play",
        "<titre ou lien>",
        "Lancer un morceau"
      ],
      [
        "video",
        "<titre ou lien>",
        "Diffuser une vidéo"
      ],
      [
        "tiktok",
        "",
        "Faire défiler les vidéos"
      ],
      [
        "tiktoklive",
        "<pseudo>",
        "Diffuser un direct"
      ],
      [
        "quran",
        "[sourate]",
        "Écouter une récitation"
      ],
      [
        "queue",
        "",
        "Voir la file"
      ],
      [
        "skip",
        "",
        "Passer au suivant"
      ],
      [
        "vol",
        "<%>",
        "Régler le volume"
      ],
      [
        "join",
        "",
        "Rejoindre le vocal"
      ]
    ]
  },
  {
    "title": "Profils & serveur",
    "icon": "card",
    "rows": [
      [
        "info",
        "<pseudo, ID ou @>",
        "Ouvrir la fiche"
      ],
      [
        "prevnames",
        "@membre",
        "Anciens pseudos"
      ],
      [
        "pp / banniere",
        "[@membre]",
        "Voir les images"
      ],
      [
        "id",
        "[@membre]",
        "ID et âge du compte"
      ],
      [
        "roles",
        "[@membre]",
        "Lister les rôles"
      ],
      [
        "serveur",
        "",
        "Consulter le serveur"
      ],
      [
        "emoji",
        "<émoji>",
        "Agrandir un émoji"
      ],
      [
        "couleur",
        "<#hex>",
        "Afficher la teinte"
      ]
    ]
  },
  {
    "title": "Texte & encodage",
    "icon": "hash",
    "rows": [
      [
        "b64 / b64d",
        "",
        "Base64"
      ],
      [
        "hex / hexd",
        "",
        "Hexadécimal"
      ],
      [
        "bin / bind",
        "",
        "Binaire"
      ],
      [
        "morse / morsed",
        "",
        "Code Morse"
      ],
      [
        "urlenc / urldec",
        "",
        "Encodage URL"
      ],
      [
        "rot13 / cesar",
        "",
        "Décalage des lettres"
      ],
      [
        "ascii / unicode",
        "",
        "Examiner les caractères"
      ],
      [
        "decode / vrai",
        "",
        "Décoder ou démasquer"
      ],
      [
        "hash",
        "<texte>",
        "Calculer les empreintes"
      ]
    ]
  },
  {
    "title": "Liens & réseau",
    "icon": "link",
    "rows": [
      [
        "url",
        "<lien>",
        "Examiner une adresse"
      ],
      [
        "invite",
        "<lien>",
        "Lire une invitation"
      ],
      [
        "snowflake",
        "<id>",
        "Dater un identifiant"
      ],
      [
        "qr",
        "<texte>",
        "Créer un QR code"
      ],
      [
        "dns",
        "<domaine>",
        "Lire les entrées DNS"
      ],
      [
        "ip",
        "<adresse>",
        "Consulter le réseau"
      ],
      [
        "domaine",
        "<nom>",
        "Consulter le registre"
      ],
      [
        "whois",
        "<cible>",
        "Domaine, IP ou profil"
      ]
    ]
  },
  {
    "title": "Administration",
    "icon": "shield",
    "rows": [
      [
        "wl / unwl",
        "@membre",
        "Gérer les accès"
      ],
      [
        "bl / unbl",
        "@membre",
        "Gérer les blocages"
      ],
      [
        "clean / delnames",
        "",
        "Messages / pseudos"
      ],
      [
        "stop / status",
        "",
        "Arrêt / état du bot"
      ]
    ]
  },
  {
    "title": "Coffre & aide",
    "icon": "lock",
    "rows": [
      [
        "coffre",
        "",
        "Ouvrir le coffre privé"
      ],
      [
        "help",
        "",
        "Afficher ce guide"
      ]
    ]
  }
];
const posterKeys = new Set(["queue", "tiktoklive", "coffre", "url", "info", "banniere", "play", "bl", "b64", "tiktok", "hash", "skip", "info-recherche", "stop", "video", "dns", "pp", "help", "join", "prevnames", "decode"]);

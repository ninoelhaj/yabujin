import ipaddress
import itertools
import json
import os
import socket
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

import yt_dlp
from yt_dlp.utils import DownloadError

ECRITURE = threading.Lock()
GARDE = threading.local()
ADRESSE_LOCALE = "Adresse réseau locale refusée."
GARDE_CURL_ABSENTE = "Protection réseau indisponible pour cette requête (curl_cffi)."
JETONS_CURL = itertools.count(1)
CONNEXIONS_BLOQUEES = set()
VERROU_BLOCAGES = threading.Lock()
_getaddrinfo_systeme = socket.getaddrinfo
FORMAT_KEYS = ("url", "http_headers", "available_at", "format_id", "protocol", "fps", "vcodec", "width", "height")
ENTRY_KEYS = ("id", "url", "webpage_url", "title", "duration", "description", "uploader", "channel", "channel_id", "view_count", "live_status", "timestamp", "release_timestamp", "genre", "genres")


def adresse_privee(adresse):
    try:
        ip = ipaddress.ip_address(str(adresse).split("%")[0])
    except ValueError:
        return True
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return not ip.is_global or ip.is_multicast


def getaddrinfo_garde(hote, *args, **kwargs):
    resultats = _getaddrinfo_systeme(hote, *args, **kwargs)
    if getattr(GARDE, "public", False) and any(adresse_privee(resultat[4][0]) for resultat in resultats):
        raise OSError(ADRESSE_LOCALE)
    return resultats


socket.getaddrinfo = getaddrinfo_garde


def jetons_du_thread():
    jetons = getattr(GARDE, "jetons", None)
    if jetons is None:
        jetons = GARDE.jetons = []
    return jetons


def connexion_bloquee(jetons):
    with VERROU_BLOCAGES:
        trouve = any(jeton in CONNEXIONS_BLOQUEES for jeton in jetons)
        CONNEXIONS_BLOQUEES.difference_update(jetons)
    return trouve


def garder_curl_cffi():
    try:
        from curl_cffi import CurlOpt
        from curl_cffi._wrapper import ffi, lib
        from curl_cffi.requests import session as session_curl
    except ImportError:
        return None

    def avant_requete(donnees, ip_distante, _ip_locale, _port_distant, _port_local):
        jeton = int(ffi.cast("intptr_t", donnees))
        if not jeton:
            return 0
        if ip_distante != ffi.NULL and not adresse_privee(ffi.string(ip_distante).decode("ascii", "replace")):
            return 0
        with VERROU_BLOCAGES:
            CONNEXIONS_BLOQUEES.add(jeton)
        return 1

    rappel = ffi.callback("int(void *, char *, char *, int, int)", avant_requete, error=1)
    options_d_origine = session_curl.set_curl_options

    def options_gardees(curl, *args, **kwargs):
        resultat = options_d_origine(curl, *args, **kwargs)
        jeton = 0
        if getattr(GARDE, "public", False):
            jeton = next(JETONS_CURL)
            jetons_du_thread().append(jeton)
        codes = (
            lib._curl_easy_setopt(curl._curl, CurlOpt.PREREQFUNCTION, rappel),
            lib._curl_easy_setopt(curl._curl, CurlOpt.PREREQDATA, ffi.cast("void *", jeton)),
        )
        if jeton and any(codes):
            raise OSError(GARDE_CURL_ABSENTE)
        return resultat

    session_curl.set_curl_options = options_gardees
    return rappel


RAPPEL_CURL = garder_curl_cffi()


def repondre(message):
    ligne = json.dumps(message, ensure_ascii=False, separators=(",", ":"))
    with ECRITURE:
        sys.stdout.write(ligne + "\n")
        sys.stdout.flush()


def format_compact(f):
    return {k: f.get(k) for k in FORMAT_KEYS if f.get(k) is not None}


def compacter(info):
    if info.get("_type") == "playlist":
        return {
            "_type": "playlist",
            "title": info.get("title"),
            "entries": [entree_compacte(e) for e in (info.get("entries") or []) if e],
        }
    resultat = {
        "title": info.get("title"),
        "track": info.get("track"),
        "artist": info.get("artist") or ", ".join(info.get("artists") or []) or info.get("uploader") or info.get("channel"),
        "thumbnail": info.get("thumbnail"),
        "channel": info.get("channel"),
        "channel_id": info.get("channel_id"),
        "channel_is_verified": info.get("channel_is_verified"),
        "description": (info.get("description") or "")[:6000],
        "tags": (info.get("tags") or [])[:60],
        "channel_follower_count": info.get("channel_follower_count"),
        "timestamp": info.get("timestamp"),
        "upload_date": info.get("upload_date"),
        "webpage_url": info.get("webpage_url"),
        "duration": info.get("duration"),
        "is_live": info.get("is_live"),
        "fps": info.get("fps"),
        "width": info.get("width"),
        "height": info.get("height"),
        "vcodec": info.get("vcodec"),
        "http_headers": info.get("http_headers"),
        "url": info.get("url"),
        "protocol": info.get("protocol"),
        "available_at": info.get("available_at"),
    }
    if info.get("requested_formats"):
        resultat["requested_formats"] = [format_compact(f) for f in info["requested_formats"]]
    return resultat


def extraire(demande):
    options = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": 12,
        "skip_download": True,
        "format": demande.get("format") or "ba/b",
    }
    if demande.get("flat"):
        options["extract_flat"] = "in_playlist"
    if demande.get("items"):
        options["playlist_items"] = demande["items"]
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(demande["url"], download=False)
    if info.get("_type") == "playlist" and not demande.get("flat"):
        premier = next((e for e in (info.get("entries") or []) if e), None)
        if premier is None:
            raise DownloadError("Aucun résultat.")
        info = premier
    return compacter(info)


def entree_compacte(entree):
    return {key: (value[:1500] if key == "description" and isinstance(value, str) else value)
            for key in ENTRY_KEYS if (value := entree.get(key)) is not None}


def traiter(demande):
    identifiant = demande.get("id")
    GARDE.public = bool(demande.get("public"))
    GARDE.jetons = []
    try:
        if demande.get("op") == "ping":
            repondre({"id": identifiant, "ok": True, "version": yt_dlp.version.__version__, "garde_curl": RAPPEL_CURL is not None})
            return
        repondre({"id": identifiant, "ok": True, "info": extraire(demande)})
    except Exception as erreur:
        texte = str(erreur).replace("\x1b[0;31m", "").replace("\x1b[0m", "")
        if connexion_bloquee(GARDE.jetons):
            texte = ADRESSE_LOCALE
        repondre({"id": identifiant, "ok": False, "error": texte[:400], "unsupported": "Unsupported URL" in texte})
    finally:
        connexion_bloquee(GARDE.jetons)
        GARDE.public = False
        GARDE.jetons = []


def main():
    with ThreadPoolExecutor(max_workers=max(4, min(16, os.cpu_count() or 4))) as pool:
        for ligne in sys.stdin:
            ligne = ligne.strip()
            if not ligne:
                continue
            try:
                demande = json.loads(ligne)
            except json.JSONDecodeError:
                continue
            pool.submit(traiter, demande)


if __name__ == "__main__":
    main()

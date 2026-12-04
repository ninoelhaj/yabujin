import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POLICES = os.path.join(RACINE, "assets", "fonts")
SORTIE = os.path.join(RACINE, "assets")

TEXTE, POLICE, TAILLE, INCL, ETIR, MARGE = "YABUJIN", "MetalMania-Regular.ttf", 300, -.12, 1.25, 60
OR = 3
E = 2
LIQUIDES = tuple(i for i in range(len(TEXTE)) if i != OR)
VIF_LIQUIDE = 1.3
RAMPE_T = [0, 55, 105, 150, 200, 245]
RAMPE = np.array([(34, 18, 2), (112, 66, 10), (196, 136, 26), (238, 186, 62), (255, 226, 132), (255, 250, 222)], float)
PAD = 150 * E
FONDU_BORD = 60 * E
CORPS, FONDU = 215, 11 * E

GOTHIQUE = "NewRocker-Regular.ttf"
ARRETS = [(0, (255, 214, 218)), (.12, (255, 70, 88)), (.34, (176, 6, 32)), (.48, (52, 0, 8)),
          (.54, (196, 10, 36)), (.72, (255, 58, 76)), (.86, (170, 4, 28)), (1, (80, 0, 12))]
TITRES = [("fonctionnalites", "Fonctionnalités", 82, 58), ("plateformes", "Plateformes", 82, 58),
          ("commandes", "Commandes", 82, 58),
          ("musique", "Musique", 64, 44), ("stream", "Stream", 64, 44),
          ("gardien", "Gardien", 64, 44), ("ombre", "Ombre", 64, 44),
          ("lecture", "Lecture", 82, 58), ("file", "File", 82, 58), ("notes", "Notes", 82, 58),
          ("note", "Note", 82, 58), ("carnet", "Carnet", 82, 58), ("etat", "État", 82, 58),
          ("prevnames", "Prevnames", 82, 58), ("whitelist", "Whitelist", 82, 58),
          ("blacklist", "Blacklist", 82, 58), ("yabujin", "Yabujin", 82, 58)]


def police(nom, taille):
    return ImageFont.truetype(os.path.join(POLICES, nom), taille)


def bruit_doux(h, w, echelle, graine):
    rng = np.random.default_rng(graine)
    petit = rng.random((max(2, h // echelle), max(2, w // echelle)))
    return np.array(Image.fromarray((petit * 255).astype("uint8")).resize((w, h), Image.BICUBIC)).astype(float) / 255


def bruit(h, w, echelle, graine):
    rng = np.random.default_rng(graine)
    petit = rng.random((max(2, h // echelle + 2), max(2, w // echelle + 2))).astype(np.float32)
    return cv2.resize(petit, (w, h), interpolation=cv2.INTER_CUBIC)


def masque(texte, k, decalage_texte="", marge=MARGE):
    p = police(POLICE, TAILLE * k)
    l, t, r, b = p.getbbox(TEXTE)
    im = Image.new("L", (r - l + 2 * marge * k, b - t + 2 * marge * k), 0)
    x = marge * k - l + (p.getlength(decalage_texte) if decalage_texte else 0)
    ImageDraw.Draw(im).text((x, marge * k - t), texte, font=p, fill=255)
    im = im.resize((im.size[0], int(im.size[1] * ETIR)), Image.LANCZOS)
    w, h = im.size
    dec = int(abs(INCL) * h)
    return im.transform((w + dec, h), Image.AFFINE, (1, INCL, 0, 0, 1, 0), Image.BICUBIC)


def epines(m1, mk, k, pointes, seuil=105, longueur=.13, graine=3):
    rng = np.random.default_rng(graine)
    a = (np.array(m1) > 127).astype("uint8") * 255
    h = a.shape[0]
    out = (np.array(mk) > 127).astype("uint8") * 255
    contours, _ = cv2.findContours(a, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for contour in contours:
        pts = cv2.approxPolyDP(contour, 3.0, True)[:, 0, :].astype(float)
        n = len(pts)
        if n < 3:
            continue
        for i in range(n):
            p, q, r = pts[i - 1], pts[i], pts[(i + 1) % n]
            v1, v2 = p - q, r - q
            n1, n2 = np.linalg.norm(v1), np.linalg.norm(v2)
            if n1 < 4 or n2 < 4:
                continue
            angle = np.degrees(np.arccos(np.clip(np.dot(v1, v2) / (n1 * n2), -1, 1)))
            if angle > seuil:
                continue
            d = -(v1 / n1 + v2 / n2)
            nd = np.linalg.norm(d)
            if nd < 1e-6:
                continue
            d /= nd
            test = (q - d * 4).astype(int)
            if not (0 <= test[1] < a.shape[0] and 0 <= test[0] < a.shape[1]) or a[test[1], test[0]] == 0:
                continue
            L = h * longueur * (1 - angle / 180) * rng.uniform(.6, 1.4)
            perp = np.array([-d[1], d[0]])
            larg = max(3, min(n1, n2) * .28)
            tri = np.array([q + perp * larg - d * 2, q - perp * larg - d * 2, q + d * L]) * k
            cv2.fillConvexPoly(out, np.round(tri * 16).astype(np.int32), 255, lineType=cv2.LINE_AA, shift=4)
            pointes.append((tuple(tri[2]), tuple(d)))
    return Image.fromarray(out).filter(ImageFilter.GaussianBlur(.7 * k))


def chrome(m, k, graine=4, halo=18):
    a = np.array(m).astype(float) / 255
    h, w = a.shape
    r1 = np.array(m.filter(ImageFilter.GaussianBlur(max(2 * k, h * .012)))).astype(float) / 255
    r2 = np.array(m.filter(ImageFilter.GaussianBlur(max(4 * k, h * .035)))).astype(float) / 255
    gy1, gx1 = np.gradient(r1)
    gy2, gx2 = np.gradient(r2)
    l1 = -(gx1 * .6 + gy1)
    l2 = -(gx2 * .6 + gy2)
    l1 /= np.abs(l1).max() + 1e-9
    l2 /= np.abs(l2).max() + 1e-9
    n = bruit_doux(h, w, 90 * k, graine) * .7 + bruit_doux(h, w, 200 * k, graine + 1) * .3
    bandes = np.sin((n * 2.4 + r2 * 1.6) * np.pi)
    base = np.zeros((h, w, 3))
    base[..., 0] = 222 + 30 * bandes
    base[..., 1] = 6 + 10 * np.clip(bandes, 0, 1)
    base[..., 2] = 22 + 14 * np.clip(bandes, 0, 1)
    ombre = np.clip(-bandes, 0, 1) * .55 + np.clip(-l2, 0, 1) * .5
    base *= (1 - ombre[..., None] * .75)
    lum = np.clip(l1 * 1.1 + l2 * .5 + bandes * .25, -1, 1)
    spec = np.clip((lum - .5) * 2.6, 0, 1) + np.clip((bandes - .82) * 4, 0, 1) * r1
    spec = np.clip(spec, 0, 1)[..., None]
    rgb = base * (1 - spec) + np.array([255, 236, 238]) * spec
    rgb = np.clip(rgb + np.clip(lum, 0, 1)[..., None] * np.array([40, 20, 24]), 0, 255)
    bord = np.clip(a - r1 * .9, 0, 1)
    rgb = rgb * (1 - bord[..., None] * .55)
    glow = np.array(m.filter(ImageFilter.GaussianBlur(halo * k))).astype(float) / 255
    out = np.zeros((h, w, 4))
    out[..., 0], out[..., 1], out[..., 2] = 255, 20, 34
    out[..., 3] = np.clip(glow * 1.6, 0, 1) * 200
    al = a[..., None]
    out[..., :3] = out[..., :3] * (1 - al) + rgb * al
    out[..., 3] = np.maximum(out[..., 3], a * 255)
    return Image.fromarray(out.astype("uint8"), "RGBA")


def deformer(m, amplitude, echelle, graine):
    h, w = m.shape
    dx = (bruit(h, w, echelle, graine) - .5) * 2 * amplitude
    dy = (bruit(h, w, echelle, graine + 7) - .5) * 2 * amplitude
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    return cv2.remap(m, gx + dx, gy + dy, cv2.INTER_LINEAR, borderValue=0)


def goutte(m, x0, y0, x1, y1, r0, r1, boule):
    n = max(8, int(math.hypot(x1 - x0, y1 - y0) / 2))
    for i in range(n + 1):
        t = i / n
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        r = r0 + (r1 - r0) * t
        cv2.circle(m, (int(x * 8), int(y * 8)), max(1, int(r * 8)), 1.0, -1, cv2.LINE_AA, shift=3)
    if boule:
        cv2.circle(m, (int(x1 * 8), int(y1 * 8)), int(boule * 8), 1.0, -1, cv2.LINE_AA, shift=3)


def enrichir(m, pointes, e, graine):
    rng = np.random.default_rng(graine)
    h, w = m.shape
    out = m.copy()
    for (x, y), (dx, dy) in pointes:
        if not (0 <= int(y) < h and 0 <= int(x) < w) or rng.random() > .55:
            continue
        L = rng.uniform(10, 26) * e
        goutte(out, x - dx * 2 * e, y - dy * 2 * e, x + dx * L, y + dy * L, 1.4 * e, .8 * e, rng.uniform(2.6, 4.2) * e)
    bas = (m > .5).astype(np.uint8)
    contours, _ = cv2.findContours(bas, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for contour in contours:
        if cv2.contourArea(contour) < 2000 * e * e:
            continue
        pts = contour[:, 0, :]
        ymax = pts[:, 1].max()
        bords = pts[pts[:, 1] > ymax - 40 * e]
        choix = bords[rng.choice(len(bords), size=min(2, len(bords)), replace=False)]
        for x, y in choix:
            L = rng.uniform(18, 46) * e
            goutte(out, x, y - 4 * e, x + rng.uniform(-3, 3) * e, y + L, 6 * e, 1.6 * e, rng.uniform(3.5, 6) * e)
    dist = cv2.distanceTransform((out < .5).astype(np.uint8), cv2.DIST_L2, 5)
    zone = (dist > 6 * e) & (dist < 38 * e)
    ys, xs = np.nonzero(zone)
    for i in rng.choice(len(xs), size=min(len(xs), 26 * len(LIQUIDES) // 3), replace=False):
        r = rng.uniform(1.3, 4.2) * e
        cv2.circle(out, (int(xs[i] * 8), int(ys[i] * 8)), int(r * 8), 1.0, -1, cv2.LINE_AA, shift=3)
    return np.clip(out, 0, 1)


def bande(v, a, b, dur=.06):
    return np.clip((v - a) / dur, 0, 1) * np.clip((b - v) / dur, 0, 1)


def ombrer(m, e, graine):
    h, w = m.shape
    flou = cv2.GaussianBlur(m, (0, 0), 3.5 * e)
    plein = (flou > .5).astype(np.uint8) | (m > .5).astype(np.uint8) * (flou > .2)
    d = cv2.distanceTransform(plein.astype(np.uint8), cv2.DIST_L2, 5)
    d = cv2.GaussianBlur(d, (0, 0), 1.5 * e)
    r = 26 * e
    t = np.clip(d / r, 0, 1)
    haut = r * np.sqrt(1 - (1 - t) ** 2)
    plis = (bruit(h, w, int(80 * e), graine) - .5) * .95 * r + (bruit(h, w, int(30 * e), graine + 3) - .5) * .3 * r
    haut = haut + plis * np.clip(d / (r * 1.6), 0, 1)
    haut = cv2.GaussianBlur(haut.astype(np.float32), (0, 0), 2.6 * e)
    gy, gx = np.gradient(haut)
    n = np.dstack([-gx * 1.15, -gy * 1.15, np.ones_like(haut)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    lumiere = np.array([-.5, -.72, .62])
    lumiere /= np.linalg.norm(lumiere)
    mi = lumiere + np.array([0, 0, 1.])
    mi /= np.linalg.norm(mi)
    diff = np.clip((n * lumiere).sum(2), 0, 1)
    spec = np.clip((n * mi).sum(2), 0, 1) ** 55
    reflet = 2 * n[..., 2:3] * n - np.array([0, 0, 1.])
    env = bande(reflet[..., 1], -.9, -.3, .04) * bande(reflet[..., 0], -.95, .15, .04) \
        + .5 * bande(reflet[..., 1], .3, .55, .04) * bande(reflet[..., 0], .05, .8, .04)
    fresnel = (1 - n[..., 2]) ** 3
    epais = np.clip(d / (r * 1.5), 0, 1) ** .55
    fin, coeur = np.array([226, 16, 26.]), np.array([62, 0, 4.])
    base = fin * (1 - epais[..., None]) + coeur * epais[..., None]
    c = base * (.32 + .85 * diff[..., None] ** 1.4)
    c += np.array([255, 30, 40.]) * (.3 * (1 - epais) * diff)[..., None]
    c += np.array([255, 40, 50.]) * (.35 * fresnel)[..., None]
    blanc = np.clip(spec * 1.15 + env * .95, 0, 1)[..., None]
    c = c * (1 - blanc) + np.array([255, 246, 246.]) * blanc
    return np.clip(c, 0, 255)


def liquide(masque_float, pointes, e, graine=21):
    m = deformer(masque_float.astype(np.float32), 4.5 * e, int(70 * e), graine)
    m = enrichir(m, pointes, e, graine)
    m = cv2.GaussianBlur(m, (0, 0), .55 * e)
    c = ombrer(m, e, graine)
    a = np.clip((m - .08) / .84, 0, 1) * 255
    return np.dstack([c, a]).astype(np.uint8)


def en_or(rgb):
    lum = rgb[..., 0] * .55 + rgb[..., 1] * .45
    return np.dstack([np.interp(lum, RAMPE_T, RAMPE[:, k]) for k in range(3)])


def wordmark(recadrer=True):
    pointes = []
    m1 = masque(TEXTE, 1)
    mk = masque(TEXTE, E)
    pique = epines(m1, mk, E, pointes)
    titre = chrome(pique, E)
    lettres = [np.array(masque(TEXTE[i], E, TEXTE[:i])) > 128 for i in range(len(TEXTE))]
    dist = np.stack([cv2.distanceTransform((~L).astype("uint8"), cv2.DIST_L2, 5) for L in lettres])
    zones = np.argmin(dist, axis=0).astype("uint8")
    pique_float = np.array(pique).astype(np.float32) / 255

    a = np.array(titre).astype(float)
    rgb, alpha = a[..., :3], a[..., 3]
    corps = alpha > CORPS

    def poids(i):
        z = (zones == i).astype(np.float32)
        return np.where(corps, z, cv2.GaussianBlur(z, (0, 0), FONDU))

    w_or = poids(OR)
    retire = np.clip(sum(poids(i) for i in LIQUIDES), 0, 1)
    rgb = rgb * (1 - w_or[..., None]) + en_or(rgb) * w_or[..., None]
    alpha = alpha * (1 - retire)
    taille = (titre.width + 2 * PAD, titre.height + 2 * PAD)
    base = Image.new("RGBA", taille, (0, 0, 0, 0))
    base.paste(Image.fromarray(np.dstack([rgb, alpha]).astype("uint8"), "RGBA"), (PAD, PAD))

    selection = cv2.GaussianBlur(np.isin(zones, LIQUIDES).astype(np.float32), (0, 0), 1.0)
    choisies = [(q, d) for q, d in pointes
                if 0 <= int(q[1]) < zones.shape[0] and 0 <= int(q[0]) < zones.shape[1] and zones[int(q[1]), int(q[0])] in LIQUIDES]
    rgba = liquide(pique_float * selection, choisies, E).astype(float)
    rgba[..., :3] = np.clip(rgba[..., :3] * VIF_LIQUIDE + np.array([18, 0, 4]), 0, 255)
    rouge = Image.fromarray(rgba.astype(np.uint8), "RGBA")
    ra = np.pad(np.array(rouge.getchannel("A")).astype(float), PAD)
    halo_a = np.clip(cv2.GaussianBlur(ra, (0, 0), 14 * E) + cv2.GaussianBlur(ra, (0, 0), 4 * E) * .5, 0, 255)
    halo = Image.fromarray(np.dstack([np.full_like(halo_a, 255), np.full_like(halo_a, 24), np.full_like(halo_a, 44),
                                      halo_a]).astype("uint8"), "RGBA")
    calque = Image.new("RGBA", taille, (0, 0, 0, 0))
    calque.alpha_composite(halo, (0, 0))
    calque.alpha_composite(rouge, (PAD, PAD))
    resultat = Image.alpha_composite(base, calque)

    lum = rgb.max(axis=2) / 255
    masque_or = np.pad((w_or * (alpha / 255) * np.clip((lum - .15) / .55, 0, 1) ** .7 * 255).astype("uint8"), PAD)

    tableau = np.array(resultat).astype(float)
    hauteur, largeur = tableau.shape[:2]
    gx = np.minimum(np.arange(largeur), np.arange(largeur)[::-1]) / FONDU_BORD
    gy = np.minimum(np.arange(hauteur), np.arange(hauteur)[::-1]) / FONDU_BORD
    bord = np.clip(np.minimum(gy[:, None], gx[None, :]), 0, 1) ** 1.5
    tableau[..., 3] *= bord
    resultat = Image.fromarray(tableau.astype("uint8"), "RGBA")
    if not recadrer:
        return resultat, masque_or
    boite = Image.fromarray((tableau[..., 3] > 6).astype("uint8") * 255).getbbox()
    resultat = resultat.crop(boite)
    masque_or = masque_or[boite[1]:boite[3], boite[0]:boite[2]]
    return resultat, masque_or


def points_eclats(m, nombre=4, ecart=55 * E):
    lum = cv2.GaussianBlur(m.astype(float), (0, 0), 4 * E)
    pts = []
    for _ in range(300):
        y, x = np.unravel_index(np.argmax(lum), lum.shape)
        if lum[y, x] <= 0:
            break
        if all(math.hypot(x - a, y - b) > ecart for a, b in pts):
            pts.append((int(x), int(y)))
            if len(pts) == nombre:
                break
        cv2.circle(lum, (int(x), int(y)), 20 * E, 0, -1)
    return pts


def degrade(h, arrets, y0, y1):
    col = np.zeros((h, 3))
    for y in range(h):
        t = min(1, max(0, (y - y0) / max(1, y1 - y0)))
        for i in range(len(arrets) - 1):
            (ta, ca), (tb, cb) = arrets[i], arrets[i + 1]
            if ta <= t <= tb:
                k = (t - ta) / max(1e-9, tb - ta)
                col[y] = [ca[j] + (cb[j] - ca[j]) * k for j in range(3)]
                break
    return col


def masque_morceaux(morceaux, marge):
    boites = []
    for txt, p, dx, dy in morceaux:
        l, t, r, b = p.getbbox(txt)
        boites.append((dx + l, dy + t, dx + r, dy + b))
    x0 = min(b[0] for b in boites) - marge
    y0 = min(b[1] for b in boites) - marge
    x1 = max(b[2] for b in boites) + marge
    y1 = max(b[3] for b in boites) + marge
    im = Image.new("L", (int(x1 - x0), int(y1 - y0)), 0)
    dessin = ImageDraw.Draw(im)
    for txt, p, dx, dy in morceaux:
        dessin.text((dx - x0, dy - y0), txt, font=p, fill=255)
    return im


def chromer(m, contour, arrets):
    a = np.array(m).astype(float) / 255
    h, w = a.shape
    ys = np.where(a.max(axis=1) > .5)[0]
    col = degrade(h, arrets, ys.min(), ys.max())
    base = np.repeat(col[:, None, :], w, axis=1)
    flou = np.array(m.filter(ImageFilter.GaussianBlur(max(2, h * .018)))).astype(float) / 255
    gy, gx = np.gradient(flou)
    lum = -(gx * .8 + gy * 1.0)
    lum = lum / (np.abs(lum).max() + 1e-9)
    rgb = base + lum[..., None] * 170
    spec = np.clip((lum - .45) * 3, 0, 1)[..., None]
    rgb = np.clip(rgb * (1 - spec) + 255 * spec, 0, 255)
    bord = np.array(m.filter(ImageFilter.MaxFilter(contour * 2 + 1))).astype(float) / 255
    out = np.zeros((h, w, 4))
    out[..., :3] = np.array([42, 0, 8])
    out[..., 3] = bord * 255
    al = a[..., None]
    out[..., :3] = out[..., :3] * (1 - al) + rgb * al
    out[..., 3] = np.maximum(out[..., 3], a * 255)
    return Image.fromarray(out.astype("uint8"), "RGBA")


def lettrage(mot, grand, petit, ech=2):
    pg, pp = police(GOTHIQUE, grand * ech), police(GOTHIQUE, petit * ech)
    initiale, reste = mot[0], mot[1:]
    morceaux = [(initiale, pg, 0, 0)]
    if reste:
        morceaux.append((reste, pp, pg.getlength(initiale) - 6 * ech, (grand - petit) * ech * .62))
    return chromer(masque_morceaux(morceaux, 12 * ech), 2 * ech, ARRETS)


def main():
    os.makedirs(os.path.join(SORTIE, "titres"), exist_ok=True)
    titre, _ = wordmark()
    titre.save(os.path.join(SORTIE, "wordmark.png"), optimize=True)

    tailles = {}
    for nom, mot, grand, petit in TITRES:
        image = lettrage(mot, grand, petit)
        image.save(os.path.join(SORTIE, "titres", f"{nom}.png"), optimize=True)
        tailles[nom] = {"width": image.width, "height": image.height}
    with open(os.path.join(SORTIE, "titres", "titres.json"), "w", encoding="utf-8") as fichier:
        json.dump(tailles, fichier)
    print(f"wordmark {titre.size} · {len(TITRES)} titres", file=sys.stderr)


if __name__ == "__main__":
    main()

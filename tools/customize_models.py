#!/usr/bin/env python3
"""Customiza os modelos CC0 (Mint) para as referências aprovadas.

Avatar: "Young Man in White T-Shirt" (CC0) -> jeans azul, tênis branco,
pele morena, barba curta e tatuagem no braço direito, pintados na
textura difusa por região do corpo (rasterização UV com posição 3D).
Carro: "Blue Hatchback Car" (CC0) -> pintura vermelha (rotação de matiz
só nos pixels azuis da carroceria).
Também reduz texturas (difusa 1024, ORM/normal 512) para o celular.

Uso: python3 tools/customize_models.py <avatar.glb> <carro.glb>
Saída: public/models/avatar.glb e public/models/carro.glb
"""
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent


def load_glb(path):
    data = Path(path).read_bytes()
    ln = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20:20 + ln])
    off = 20 + ln
    bln = struct.unpack("<I", data[off:off + 4])[0]
    binary = data[off + 8:off + 8 + bln]
    return gltf, binary


def accessor(gltf, binary, idx):
    a = gltf["accessors"][idx]
    bv = gltf["bufferViews"][a["bufferView"]]
    dt = {5126: "f4", 5123: "u2", 5125: "u4", 5121: "u1"}[a["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(binary, dtype=dt, count=a["count"] * n,
                         offset=start).reshape(-1, n).copy()


def image_bytes(gltf, binary, idx):
    bv = gltf["bufferViews"][gltf["images"][idx]["bufferView"]]
    start = bv.get("byteOffset", 0)
    return binary[start:start + bv["byteLength"]]


def rasterize_position(gltf, binary, size):
    """Para cada texel, posição 3D interpolada (NaN fora da malha)."""
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"]).astype(np.float64)
    uv = accessor(gltf, binary, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    idx = accessor(gltf, binary, prim["indices"]).ravel().reshape(-1, 3)
    field = np.full((size, size, 3), np.nan)
    for tri in idx:
        pts = uv[tri] * (size - 1)
        lo = np.maximum(np.floor(pts.min(axis=0)).astype(int), 0)
        hi = np.minimum(np.ceil(pts.max(axis=0)).astype(int), size - 1)
        if hi[0] < lo[0] or hi[1] < lo[1]:
            continue
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1),
                             np.arange(lo[1], hi[1] + 1))
        (x0, y0), (x1, y1), (x2, y2) = pts
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        a = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) / den
        b = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) / den
        c = 1 - a - b
        inside = (a >= -0.01) & (b >= -0.01) & (c >= -0.01)
        if not inside.any():
            continue
        interp = (a[..., None] * pos[tri[0]] + b[..., None] * pos[tri[1]]
                  + c[..., None] * pos[tri[2]])
        region = field[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        region[inside] = interp[inside]
    return field


def _smooth_noise(rng, size, cells, blur):
    """Ruído suave (manchas fechadas, não pontilhado)."""
    small = (rng.random((cells, cells)) * 255).astype(np.uint8)
    img = Image.fromarray(small).resize((size, size), Image.BICUBIC)
    img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float64) / 255.0


def customize_avatar(img, field):
    """img/field alinhados; y normalizado 0=pés, 1=topo da cabeça.

    v12 (referência aprovada): camiseta off-white, jeans azul médio
    claro com desbotado nas coxas/joelhos, tatuagem densa e fechada
    no braço direito, cabelo cacheado com degradê nas laterais e
    barba curta desenhada (linha definida, boca livre).
    """
    px = img.astype(np.float64)
    x, y, z = field[..., 0], field[..., 1], field[..., 2]
    valid = ~np.isnan(y)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = px.max(axis=-1) - px.min(axis=-1)
    skin = valid & (r > g + 12) & (g > b + 4) & (r > 90) & (r < 245)
    rng = np.random.default_rng(7)
    size = px.shape[0]

    # Pele morena: escurece e aquece os tons de pele.
    px[skin] = px[skin] * np.array([0.80, 0.71, 0.64])

    # Camiseta off-white (não branca): tecido claro de baixa saturação
    # no tronco/mangas vira creme quente preservando dobras/sombra.
    shirt = valid & (y > 0.50) & (y < 0.875) & (lum > 140) & (sat < 38) & ((np.abs(x) < 0.205) | (y > 0.715))
    tone = 0.52 + 0.52 * np.clip(lum / 255.0, 0, 1)
    offwhite = np.stack([236 * tone, 229 * tone, 214 * tone], axis=-1)
    px[shirt] = offwhite[shirt]

    # Jeans azul médio claro: calça preta -> denim da referência, com
    # desbotado frontal nas coxas e nos joelhos e costura aparente.
    pants = valid & (y > 0.055) & (y < 0.545) & (lum < 110) & (np.abs(x) < 0.24)
    shade = np.clip(lum / 58.0, 0.62, 1.42)
    denim = np.stack([102 * shade, 144 * shade, 190 * shade], axis=-1)
    px[pants] = denim[pants]
    front = np.clip(z / 0.06, 0, 1)
    thigh_fade = np.exp(-(((y - 0.40) / 0.14) ** 2)) * front
    knee_fade = np.exp(-(((y - 0.235) / 0.07) ** 2)) * front
    fade = np.clip(thigh_fade * 0.85 + knee_fade * 0.6, 0, 1)
    px[pants] += (np.array([46.0, 48.0, 46.0]) * fade[pants][:, None])
    # Costura laranja: lateral externa, entrepernas e bolsos traseiros.
    stitch = pants & (
        ((np.abs(np.abs(x) - 0.185) < 0.006) & (y < 0.52))
        | ((np.abs(x) < 0.006) & (y > 0.30))
        | ((z < -0.04) & (y > 0.455) & (y < 0.54)
           & (np.abs(np.abs(x) - 0.105) < 0.055)
           & ((np.abs(y - 0.535) < 0.006) | (np.abs(y - 0.46) < 0.006)
              | (np.abs(np.abs(x) - 0.16) < 0.006)
              | (np.abs(np.abs(x) - 0.05) < 0.006)))
    )
    dashed = (np.floor(y * 220) % 2) == 0
    px[stitch & dashed] = px[stitch & dashed] * 0.45 + np.array([178.0, 126.0, 72.0]) * 0.55
    # Barra dobrada: faixa clara (avesso do denim) no tornozelo.
    cuff = pants & (y < 0.105)
    px[cuff] = np.clip(px[cuff] * 1.28 + 34, 0, 238)

    # Tênis branco (era preto com sola branca).
    shoes = valid & (y <= 0.055) & (lum < 140)
    px[shoes] = np.clip(px[shoes] * 3.0 + 100, 0, 240)

    # Cabelo: cachos no topo (contraste fino) e degradê nas laterais
    # (laterais baixas clareiam para a pele, como corte degradê).
    hair = valid & (y > 0.905) & (lum < 95)
    curl = _smooth_noise(rng, size, 220, 1.2)
    px[hair] = px[hair] * (0.72 + curl[hair][:, None] * 0.75)
    fade_side = hair & (np.abs(x) > 0.048) & (y < 0.952)
    fade_amt = np.clip((0.952 - y) / 0.05, 0, 1) * np.clip(
        (np.abs(x) - 0.048) / 0.035, 0, 1)
    skin_tone = np.array([146.0, 102.0, 76.0])
    px[fade_side] = (
        px[fade_side] * (1 - fade_amt[fade_side][:, None] * 0.72)
        + skin_tone * (fade_amt[fade_side][:, None] * 0.72)
    )

    # Sobrancelhas marcadas como a referência.
    brow = skin & (y > 0.917) & (y < 0.929) & (z > 0.045) \
        & (np.abs(x) > 0.016) & (np.abs(x) < 0.072)
    px[brow] = px[brow] * 0.52

    # Barba curta desenhada: linha superior definida (sobe nas
    # laterais), densa e uniforme, boca/lábios livres, bigode fino.
    beard_top = 0.868 + np.clip(np.abs(x) - 0.02, 0, 0.06) * 0.55
    mouth = (y > 0.852) & (y < 0.874) & (np.abs(x) < 0.034) & (z > 0.05)
    beard = skin & (y > 0.846) & (y < beard_top) & (z > -0.02) \
        & (np.abs(x) < 0.088) & ~mouth
    grain = 0.82 + _smooth_noise(rng, size, 260, 0.8)[beard] * 0.36
    beard_col = np.array([38.0, 30.0, 26.0])
    px[beard] = beard_col * grain[:, None]
    mustache = skin & (y > 0.870) & (y < 0.880) & (np.abs(x) < 0.038) & (z > 0.05)
    px[mustache] = beard_col * 0.95

    # Tatuagem densa e fechada no braço direito (frente +z => direito
    # em x<0): manchas grandes de tinta escura cobrindo a maior parte
    # do braço, com escrita/traços por cima — não só pontilhado.
    arm = skin & (x < -0.185) & (y > 0.40) & (y < 0.80)
    blotch = _smooth_noise(rng, size, 42, 6)
    blotch2 = _smooth_noise(rng, size, 90, 3)
    ink_mask = arm & ((blotch > 0.40) | (blotch2 > 0.66))
    ink_col = np.array([54.0, 46.0, 44.0])
    strength = np.clip((blotch - 0.36) * 1.9, 0.30, 0.80)
    px[ink_mask] = (
        px[ink_mask] * (1 - strength[ink_mask][:, None])
        + ink_col * strength[ink_mask][:, None]
    )
    # Traços/escrita sobre a tinta e nas bordas do desenho.
    script = arm & (np.abs(np.sin(y * 260 + blotch * 14)) > 0.965)
    px[script] = ink_col * 0.8
    return np.clip(px, 0, 255).astype(np.uint8)


def customize_car(img, field):
    """Azul -> vermelho vivo + faróis/grade/lanternas da referência.

    field: x/z normalizados como em process(), y 0=chão, 1=teto.
    Frente do modelo em +z. Os detalhes também ganham volume 3D em
    src/models.ts; aqui a textura já desenha lente/grade/lanterna
    para não ficar vermelho chapado onde a peça assenta.
    Retorna RGBA: vidros viram transparentes (alpha 0) para a
    câmera interior enxergar para fora; o vidro visual é mesh
    transparente em src/models.ts.
    """
    px = img.astype(np.float64)
    x, y, z = field[..., 0], field[..., 1], field[..., 2]
    valid = ~np.isnan(y)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = px.max(axis=-1) - px.min(axis=-1)
    blue = (b > r + 18) & (b > g + 6) & (b > 45)
    intensity = np.clip(b / 165.0, 0.25, 1.35)
    red = np.stack([198 * intensity, 26 * intensity, 32 * intensity], axis=-1)
    px[blue] = red[blue]

    front = valid & (z > 0.148)
    rear = valid & (z < -0.148)
    # Faróis grandes angulares: lente clara com dois refletores e
    # seta âmbar no canto externo.
    head = front & (y > 0.455) & (y < 0.595) & (np.abs(x) > 0.115) & (np.abs(x) < 0.30)
    px[head] = np.array([158.0, 172.0, 182.0]) * (0.72 + 0.28 * np.clip(lum[head] / 160, 0, 1))[:, None]
    for cx in (-0.205, 0.205):
        for dx, rad in ((-0.038, 0.034), (0.042, 0.027)):
            lamp = front & (((x - (cx + dx * np.sign(cx))) / rad) ** 2
                            + ((y - 0.525) / (rad * 1.5)) ** 2 < 1)
            px[lamp] = np.array([222.0, 228.0, 230.0])
            ring = front & (((x - (cx + dx * np.sign(cx))) / (rad * 1.35)) ** 2
                            + ((y - 0.525) / (rad * 2.0)) ** 2 < 1) & ~lamp
            px[ring] = np.array([70.0, 78.0, 88.0])
    indicator = front & (y > 0.455) & (y < 0.50) & (np.abs(x) > 0.24) & (np.abs(x) < 0.30)
    px[indicator] = np.array([216.0, 138.0, 43.0])
    # Grade preta horizontal entre os faróis, com filetes.
    grille = front & (y > 0.482) & (y < 0.538) & (np.abs(x) < 0.105)
    slat = (np.floor(y * 320) % 2) == 0
    px[grille] = np.where(slat[grille][:, None], 52.0, 16.0)
    # Entrada de ar inferior larga + faróis de neblina nos cantos.
    intake = front & (y > 0.215) & (y < 0.325) & (np.abs(x) < 0.175)
    px[intake] = np.where(slat[intake][:, None], 44.0, 14.0)
    for cx in (-0.245, 0.245):
        fog = front & (((x - cx) / 0.030) ** 2 + ((y - 0.265) / 0.045) ** 2 < 1)
        px[fog] = np.array([232.0, 238.0, 240.0])
        housing = front & (y > 0.20) & (y < 0.335) & (np.abs(np.abs(x) - 0.245) < 0.055) & ~fog
        px[housing] = np.array([20.0, 21.0, 24.0])
    # Lanternas traseiras abraçando os cantos (traseira + lateral),
    # lente vermelha escura segmentada com ré clara.
    tail = rear & (y > 0.54) & (y < 0.70) & (np.abs(x) > 0.15)
    seg = (np.floor(y * 260) % 3) == 0
    px[tail] = np.where(seg[tail][:, None],
                         np.array([120.0, 18.0, 20.0]),
                         np.array([168.0, 24.0, 28.0]))
    reverse = rear & (y > 0.588) & (y < 0.618) & (np.abs(x) > 0.20) & (np.abs(x) < 0.26)
    px[reverse] = np.array([226.0, 230.0, 232.0])
    tail_side = valid & (np.abs(x) > 0.295) & (z < -0.105) & (z > -0.19) \
        & (y > 0.54) & (y < 0.69)
    px[tail_side] = np.array([158.0, 22.0, 26.0])

    # Vidros transparentes: faixa envidraçada escura e dessaturada
    # entre a cintura e o teto (para-brisa, laterais e vigia).
    glass = valid & (y > 0.655) & (y < 0.905) & (lum < 125) & (sat < 70)
    alpha = np.full(px.shape[:2], 255.0)
    alpha[glass] = 0.0
    rgba = np.dstack([np.clip(px, 0, 255), alpha])
    return rgba.astype(np.uint8)


def rebuild(gltf, binary, new_images):
    """new_images: {índice: (bytes, mime)}. Reconstrói o GLB."""
    chunks = []
    views = []
    # Copia bufferViews que não são imagens, realocando offsets.
    image_views = {img["bufferView"]: i for i, img in enumerate(gltf["images"])}
    offset = 0
    for vi, bv in enumerate(gltf["bufferViews"]):
        if vi in image_views and image_views[vi] in new_images:
            data = new_images[image_views[vi]][0]
        else:
            start = bv.get("byteOffset", 0)
            data = binary[start:start + bv["byteLength"]]
        pad = (-offset) % 4
        if pad:
            chunks.append(b"\x00" * pad)
            offset += pad
        new_bv = dict(bv)
        new_bv["byteOffset"] = offset
        new_bv["byteLength"] = len(data)
        views.append(new_bv)
        chunks.append(data)
        offset += len(data)
    gltf["bufferViews"] = views
    gltf["buffers"] = [{"byteLength": offset}]
    for i, img in enumerate(gltf["images"]):
        if i in new_images:
            img["mimeType"] = new_images[i][1]
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    json_bytes += b" " * ((-len(json_bytes)) % 4)
    bin_bytes = b"".join(chunks)
    bin_bytes += b"\x00" * ((-len(bin_bytes)) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return out


def remove_car_wheels(gltf, binary):
    """Apaga (triângulos degenerados) as rodas originais do modelo.

    A malha é única; as rodas de liga que giram/viram são meshes em
    src/models.ts alinhadas aos eixos reais (frente z=0,55, traseira
    z=-0,675 nas coordenadas do GLB). Sem isto a roda nova ficava
    sobreposta à original.
    """
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"]).astype(np.float64)
    idx = accessor(gltf, binary, prim["indices"]).ravel().reshape(-1, 3)
    cent = pos[idx].mean(axis=1)
    removed = np.zeros(len(idx), dtype=bool)
    for cz in (0.55, -0.675):
        removed |= (np.abs(cent[:, 0]) > 0.17) & (
            (cent[:, 2] - cz) ** 2 + (cent[:, 1] + 0.27) ** 2 < 0.162 ** 2)
    idx[removed] = 0
    a = gltf["accessors"][prim["indices"]]
    bv = gltf["bufferViews"][a["bufferView"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    dt = {5123: "u2", 5125: "u4"}[a["componentType"]]
    out = bytearray(binary)
    raw = idx.astype(dt).tobytes()
    out[start:start + len(raw)] = raw
    print("rodas originais removidas:", int(removed.sum()), "triângulos")
    return bytes(out)


def process(src, dst, customize, is_car=False):
    gltf, binary = load_glb(src)
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"])
    lo, hi = pos.min(axis=0), pos.max(axis=0)

    diffuse = Image.open(io.BytesIO(image_bytes(gltf, binary, 0))).convert("RGB")
    size = 1024
    diffuse = diffuse.resize((size, size), Image.LANCZOS)
    field = rasterize_position(gltf, binary, size)
    # Normaliza y para 0..1 (pés..topo / chão..teto).
    field[..., 1] = (field[..., 1] - lo[1]) / (hi[1] - lo[1])
    field[..., 0] = field[..., 0] / max(abs(lo[0]), abs(hi[0])) * 0.35
    field[..., 2] = field[..., 2] / max(abs(lo[2]), abs(hi[2])) * 0.19
    result = Image.fromarray(customize(np.asarray(diffuse), field))

    new_images = {}
    buf = io.BytesIO()
    if result.mode == "RGBA":  # carro: PNG com vidros transparentes
        result.save(buf, "PNG", optimize=True)
        new_images[0] = (buf.getvalue(), "image/png")
    else:
        result.save(buf, "JPEG", quality=88)
        new_images[0] = (buf.getvalue(), "image/jpeg")
    for idx in (1, 2):  # ORM e normal menores
        if idx < len(gltf["images"]):
            tex = Image.open(io.BytesIO(image_bytes(gltf, binary, idx))).convert("RGB")
            tex = tex.resize((512, 512), Image.LANCZOS)
            buf = io.BytesIO()
            tex.save(buf, "JPEG", quality=85)
            new_images[idx] = (buf.getvalue(), "image/jpeg")
    # Material fosco realista (o original vem metallic=1).
    for mat in gltf.get("materials", []):
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        pbr["metallicFactor"] = 0.0
        pbr["roughnessFactor"] = 1.0
        if is_car:
            # Vidros com alpha 0 somem (câmera interior); o vidro
            # visual transparente é mesh em src/models.ts.
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = 0.5
    if is_car:
        binary = remove_car_wheels(gltf, binary)
    out = rebuild(gltf, binary, new_images)
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    Path(dst).write_bytes(out)
    print(dst, len(out), "bytes; bbox", lo.round(3), hi.round(3))


if __name__ == "__main__":
    process(sys.argv[1], ROOT / "public/models/avatar.glb", customize_avatar)
    process(sys.argv[2], ROOT / "public/models/carro.glb", customize_car, is_car=True)

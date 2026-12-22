#!/usr/bin/env python3
"""Customiza os modelos CC0 (Mint) para as referências aprovadas (v13).

Avatar: "Young Man in White T-Shirt" (CC0) -> camiseta off-white com
trama/gola ribana/dobras, jeans azul médio desbotado com twill,
bolsos/costura laranja/braguilha/cinto com fivela/barra dobrada,
tênis branco com sola/cadarços/faixa lateral genérica, pele morena
com poros, tatuagem densa desenhada (âncora, cruz, escrita, flores)
no braço direito, cabelo cacheado com degradê, barba desenhada com
fio, sobrancelhas, olhos e lábios.
Carro: "Blue Hatchback Car" (CC0) -> vermelho vivo com flake e
variação de painel, vãos de porta/capô/tampa, para-choques/saias,
molduras pretas e coluna B, grade com filetes, faróis com
lente/refletores/seta, lanternas segmentadas com ré, neblina,
placa branca e refletores. Vidros transparentes no alpha (câmera
interior) e rodas originais removidas.

Pipeline v13: difusa 2048, ORM 1024 e normal 1024. O ORM é pintado
por região (G=rugosidade, B=metalness, R=AO procedural sobre o AO
original) e o normal combina o original com um height procedural
por região (tecido, twill, pele, tatuagem, cabelo/barba; no carro
vincos/painéis/grade). Os fatores do material vão a 1 para não
anular o ORM (no avatar o B é 0, exceto a fivela). As texturas são
dilatadas para fora das ilhas UV para não vazar cor nos mipmaps.
A difusa do carro é PNG posterizada (passo 3) para caber no alvo
de tamanho sem perder o alpha dos vidros.

Uso: python3 tools/customize_models.py [avatar.glb] [carro.glb]
Sem argumentos usa /tmp/mint/avatar-orig.glb e /tmp/mint/carro-orig.glb.
Saída: public/models/{avatar,carro}.glb e os .b64 correspondentes
(base64 com quebras de linha de 76 colunas).
"""
import base64
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
DIFFUSE_SIZE = 2048
ORM_SIZE = 1024
NORMAL_SIZE = 1024
AVATAR_JPEG_Q = {"diffuse": 90, "orm": 86, "normal": 88}
CAR_JPEG_Q = {"orm": 86, "normal": 88}
CAR_POSTERIZE_STEP = 3  # passo de quantização da difusa PNG do carro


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


def rasterize_position(gltf, binary, size, with_normals=False):
    """Para cada texel, posição 3D interpolada (NaN fora da malha).

    Com with_normals=True devolve também a normal interpolada,
    que permite distinguir frente/costas/lateral/topo ao pintar.
    """
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"]).astype(np.float64)
    nor = (accessor(gltf, binary, prim["attributes"]["NORMAL"]).astype(np.float64)
           if with_normals else None)
    uv = accessor(gltf, binary, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    idx = accessor(gltf, binary, prim["indices"]).ravel().reshape(-1, 3)
    field = np.full((size, size, 3), np.nan)
    nfield = np.full((size, size, 3), np.nan) if with_normals else None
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
        if with_normals:
            ninterp = (a[..., None] * nor[tri[0]] + b[..., None] * nor[tri[1]]
                       + c[..., None] * nor[tri[2]])
            nregion = nfield[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
            nregion[inside] = ninterp[inside]
    if with_normals:
        return field.astype(np.float32), nfield.astype(np.float32)
    return field.astype(np.float32)


def _smooth_noise(rng, size, cells, blur):
    """Ruído suave (manchas fechadas, não pontilhado), 0..1."""
    cells = max(2, min(cells, size))
    small = (rng.random((cells, cells)) * 255).astype(np.uint8)
    img = Image.fromarray(small).resize((size, size), Image.BICUBIC)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float32) / 255.0


def _new_ctx(px):
    """Mapas por região pintados junto com a difusa."""
    shape = px.shape[:2]
    return {
        "px": px,
        "rough": np.full(shape, 0.78, np.float32),
        "metal": np.zeros(shape, np.float32),
        "height": np.zeros(shape, np.float32),
        "ao": np.ones(shape, np.float32),
    }


def _paint(ctx, mask, color, alpha=1.0, rough=None, metal=None,
           height=None, ao=None):
    """Mistura cor na difusa e, se pedidos, fixa ORM/height/AO."""
    if not mask.any():
        return
    px = ctx["px"]
    col = np.asarray(color, dtype=np.float32)
    if np.isscalar(alpha):
        if alpha >= 1.0:
            px[mask] = col if col.ndim == 1 else col[mask]
        else:
            base = col if col.ndim == 1 else col[mask]
            px[mask] = px[mask] * (1 - alpha) + base * alpha
    else:
        a = np.clip(alpha[mask], 0, 1)[:, None].astype(np.float32)
        base = col if col.ndim == 1 else col[mask]
        px[mask] = px[mask] * (1 - a) + base * a
    if rough is not None:
        ctx["rough"][mask] = rough[mask] if isinstance(rough, np.ndarray) else rough
    if metal is not None:
        ctx["metal"][mask] = metal[mask] if isinstance(metal, np.ndarray) else metal
    if height is not None:
        ctx["height"][mask] = (height[mask] if isinstance(height, np.ndarray)
                               else height)
    if ao is not None:
        ctx["ao"][mask] *= ao[mask] if isinstance(ao, np.ndarray) else ao


def _shade(ctx, mask, factor):
    """Multiplica a difusa (fator escalar ou mapa) dentro da máscara."""
    if not mask.any():
        return
    f = factor[mask][:, None] if isinstance(factor, np.ndarray) else factor
    ctx["px"][mask] = ctx["px"][mask] * f


def _seg_dist(px_, py_, ax, ay, bx, by):
    """Distância de cada ponto ao segmento (ax,ay)-(bx,by)."""
    vx, vy = bx - ax, by - ay
    t = ((px_ - ax) * vx + (py_ - ay) * vy) / max(vx * vx + vy * vy, 1e-12)
    t = np.clip(t, 0, 1)
    return np.hypot(px_ - (ax + t * vx), py_ - (ay + t * vy))


def _box_blur_axis(arr, radius, axis):
    pad = [(0, 0), (0, 0)]
    pad[axis] = (radius, radius)
    padded = np.pad(arr, pad, mode="reflect").astype(np.float64)
    csum = np.cumsum(padded, axis=axis)
    csum = np.pad(csum, [(1, 0) if i == axis else (0, 0) for i in range(2)])
    width = 2 * radius + 1
    hi = [slice(None), slice(None)]
    lo = [slice(None), slice(None)]
    hi[axis] = slice(width, None)
    lo[axis] = slice(None, -width)
    return ((csum[tuple(hi)] - csum[tuple(lo)]) / width).astype(np.float32)


def _blur_map(arr, radius):
    """Blur gaussiano aproximado (PIL não borra imagem float)."""
    arr = arr.astype(np.float32)
    if radius < 1:
        blurred = _box_blur_axis(_box_blur_axis(arr, 1, 0), 1, 1)
        return arr * 0.5 + blurred * 0.5
    r = max(1, int(round(radius * 0.8)))
    for _ in range(2):
        arr = _box_blur_axis(_box_blur_axis(arr, r, 0), r, 1)
    return arr


def _dilate(arr, valid, radii=(4, 12, 28)):
    """Estende as cores das ilhas UV para o fundo (anti-vazamento
    de mipmap), com blur mascarado em raios crescentes."""
    out = arr.astype(np.float32).copy()
    single = out.ndim == 2
    if single:
        out = out[..., None]
    known = valid.copy()
    for radius in radii:
        if known.all():
            break
        weight = _blur_map(known.astype(np.float32), radius)
        fill = (~known) & (weight > 0.02)
        if not fill.any():
            continue
        for ch in range(out.shape[2]):
            premult = _blur_map(out[..., ch] * known, radius)
            out[..., ch][fill] = premult[fill] / np.maximum(weight[fill], 1e-6)
        known = known | fill
    return out[..., 0] if single else out


def _downsample(arr, size):
    img = Image.fromarray(arr.astype(np.float32), mode="F")
    return np.asarray(img.resize((size, size), Image.BICUBIC)).astype(np.float32)


def _make_orm(ctx, orig_orm, valid):
    """ORM 1024: R=AO original x AO procedural, G=rugosidade,
    B=metalness, pintados por região na resolução da difusa."""
    rough = _downsample(ctx["rough"], ORM_SIZE)
    metal = _downsample(ctx["metal"], ORM_SIZE)
    ao = _downsample(ctx["ao"], ORM_SIZE)
    orig = np.asarray(orig_orm.resize((ORM_SIZE, ORM_SIZE), Image.LANCZOS)
                      ).astype(np.float32)
    orm = np.stack([orig[..., 0] * np.clip(ao, 0, 1),
                    np.clip(rough, 0, 1) * 255,
                    np.clip(metal, 0, 1) * 255], axis=-1)
    valid_small = _downsample(valid.astype(np.float32), ORM_SIZE) > 0.25
    orm = _dilate(orm, valid_small, radii=(3, 9, 24))
    return np.clip(orm, 0, 255).astype(np.uint8)


def _make_normal(ctx, orig_normal, valid, strength):
    """Normal 1024: original + detalhe do height procedural."""
    height = _downsample(ctx["height"], NORMAL_SIZE)
    height = _blur_map(height, 0.8)
    gy, gx = np.gradient(height)
    gx = np.clip(gx, -1.2, 1.2)
    gy = np.clip(gy, -1.2, 1.2)
    orig = np.asarray(orig_normal.resize((NORMAL_SIZE, NORMAL_SIZE),
                                         Image.LANCZOS)).astype(np.float32)
    n = orig / 255.0 * 2 - 1
    # OpenGL (verde para cima): n_y acompanha o gradiente em linha.
    n[..., 0] -= gx * strength
    n[..., 1] += gy * strength
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    encoded = (n * 0.5 + 0.5) * 255
    valid_small = _downsample(valid.astype(np.float32), NORMAL_SIZE) > 0.25
    encoded = _dilate(encoded, valid_small, radii=(3, 9, 24))
    return np.clip(encoded, 0, 255).astype(np.uint8)


def customize_avatar(img, field, nfield):
    """img/field alinhados; y normalizado 0=pés, 1=topo da cabeça.

    v14: barba leve/desenhada, pele fosca; detalhe por região na difusa 2048 + ORM/height próprios.
    Frente do modelo em +z; braço direito em x<0.
    """
    px = img.astype(np.float32)
    ctx = _new_ctx(px)
    x, y, z = field[..., 0], field[..., 1], field[..., 2]
    nx, ny, nz = (np.nan_to_num(nfield[..., i]) for i in range(3))
    valid = np.isfinite(y)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = px.max(axis=-1) - px.min(axis=-1)
    skin = valid & (r > g + 12) & (g > b + 4) & (r > 90) & (r < 245)
    rng = np.random.default_rng(7)
    size = px.shape[0]
    py_, px_ = np.mgrid[0:size, 0:size].astype(np.float32)
    with np.errstate(invalid="ignore"):
        # ---- Pele morena com variação e poros sutis ----------------
        blotch = _smooth_noise(rng, size, 90, 5)
        pores = _smooth_noise(rng, size, size // 2, 0.7)
        skin_factor = (0.97 + blotch * 0.06) * (0.985 + pores * 0.03)
        px[skin] = px[skin] * np.array([0.80, 0.71, 0.64], np.float32) \
            * skin_factor[skin][:, None]
        ctx["rough"][skin] = 0.68
        ctx["metal"][skin] = 0.0
        ctx["height"][skin] = (pores[skin] - 0.5) * 0.10 \
            + (blotch[skin] - 0.5) * 0.06

        # ---- Camiseta off-white: trama, dobras, gola, barras -------
        shirt = valid & (y > 0.50) & (y < 0.875) & (lum > 140) \
            & (sat < 38) & ((np.abs(x) < 0.205) | (y > 0.655))
        tone = 0.91 + 0.11 * np.clip(lum / 255.0, 0, 1)
        offwhite = np.stack([222 * tone, 213 * tone, 196 * tone], axis=-1)
        weave = np.sin(px_ * np.pi / 2) * np.sin(py_ * np.pi / 2)
        offwhite *= (1 + weave[..., None] * 0.018
                     + (_smooth_noise(rng, size, 160, 3)[..., None] - 0.5) * 0.03)
        _paint(ctx, shirt, offwhite, rough=0.92, metal=0.0)
        ctx["height"][shirt] = weave[shirt] * 0.16
        # Dobras verticais suaves no tronco (frente e costas).
        fold_phase = _smooth_noise(rng, size, 24, 10)
        folds = np.sin(x * 105 + fold_phase * 14) \
            * np.exp(-(((y - 0.63) / 0.16) ** 2))
        torso = shirt & (np.abs(x) < 0.20) & (np.abs(nz) > 0.35)
        _shade(ctx, torso, 1 + folds * 0.045)
        ctx["height"][torso] += folds[torso] * 0.20
        ctx["ao"][torso] *= 1 - np.clip(-folds[torso], 0, 1) * 0.10
        # Sombra sob o peito/axila e na barra inferior.
        _shade(ctx, shirt & (y > 0.715) & (y < 0.75) & (np.abs(x) > 0.13), 0.94)
        hem = shirt & (np.abs(x) < 0.20) & (y > 0.528) & (y < 0.552)
        _shade(ctx, hem, 0.95)
        stitch_hem = hem & (np.abs(y - 0.538) < 0.0022) \
            & ((np.floor(x * 420) % 2) == 0)
        _paint(ctx, stitch_hem, [196, 188, 168], alpha=0.8, height=0.25)
        # Gola ribana: anel ao redor do pescoço com costelas.
        neck_r = np.hypot(x, z + 0.03)
        collar = shirt & (y > 0.795) & (neck_r > 0.048) & (neck_r < 0.084)
        rib = np.sin(np.arctan2(z + 0.03, x) * 110)
        _shade(ctx, collar, 0.95 + rib * 0.03)
        ctx["height"][collar] = rib[collar] * 0.25
        ctx["ao"][collar] *= 0.92
        # Barra da manga com costura tracejada.
        sleeve_hem = shirt & (np.abs(x) > 0.20) & (y > 0.675) & (y < 0.705)
        _shade(ctx, sleeve_hem, 0.97)
        ctx["height"][sleeve_hem] += 0.10
        stitch_sleeve = sleeve_hem & (np.abs(y - 0.688) < 0.0022) \
            & ((np.floor(z * 420) % 2) == 0)
        _paint(ctx, stitch_sleeve, [196, 188, 168], alpha=0.8, height=0.25)

        # ---- Jeans azul médio: twill, desbotado, bolsos, cinto -----
        waist = valid & (y > 0.485) & (y < 0.532) & (np.abs(x) < 0.205) & ~skin
        pants = (valid & (y > 0.055) & (y < 0.545) & (lum < 110)
                 & (np.abs(x) < 0.24)) | waist
        shade = np.clip(lum / 58.0, 0.62, 1.42)
        shade = np.where(waist, 0.78, shade)
        denim = np.stack([84 * shade, 121 * shade, 163 * shade], axis=-1)
        twill = np.sin((px_ + py_) * np.pi / 3)
        denim *= (1 + twill[..., None] * 0.010
                  + (_smooth_noise(rng, size, 200, 2)[..., None] - 0.5) * 0.05)
        _paint(ctx, pants, denim, rough=0.85, metal=0.0)
        ctx["height"][pants] = twill[pants] * 0.10
        front = np.clip(z / 0.06, 0, 1) * np.clip(nz * 1.6, 0, 1)
        thigh_fade = np.exp(-(((y - 0.40) / 0.14) ** 2)) * front
        knee_fade = np.exp(-(((y - 0.235) / 0.07) ** 2)) * front
        seat_fade = np.exp(-(((y - 0.44) / 0.10) ** 2)) \
            * np.clip(-z / 0.06, 0, 1)
        fade = np.clip(thigh_fade * 0.85 + knee_fade * 0.6
                       + seat_fade * 0.35, 0, 1)
        px[pants] += np.array([38.0, 40.0, 38.0], np.float32) \
            * fade[pants][:, None]
        ctx["rough"][pants] = 0.85 - fade[pants] * 0.05
        # Bigodes (whiskers) suaves no quadril frontal.
        whisker = pants & (nz > 0.4) & (y > 0.45) & (y < 0.50) \
            & (np.abs(np.sin((y + np.abs(x) * 0.55) * 320)) > 0.96)
        _shade(ctx, whisker, 1.04)
        orange = np.array([196.0, 132.0, 66.0], np.float32)
        dash_y = (np.floor(y * 300) % 2) == 0
        dash_x = (np.floor(x * 300) % 2) == 0
        # Costuras estruturais: lateral, entrepernas, cós.
        leg_cz = np.interp(np.nan_to_num(y), [0.05, 0.25, 0.45],
                           [-0.055, -0.045, -0.025])
        seam = pants & (
            ((np.abs(nx) > 0.82) & (np.abs(z - leg_cz) < 0.004)
             & (y > 0.10) & (y < 0.50))
            | ((np.abs(x) < 0.0035) & (y > 0.30) & (y < 0.50)
               & (np.abs(nz) > 0.35))
            | ((np.abs(y - 0.492) < 0.0028) & (np.abs(x) < 0.20)))
        _paint(ctx, seam & (dash_y | dash_x), orange, alpha=0.52, height=0.30)
        ctx["height"][seam] = np.maximum(ctx["height"][seam], 0.05)
        # Bolsos frontais: abertura curva, interior escuro, rebites.
        for s in (-1, 1):
            curve_y = 0.498 - 0.027 * np.clip((np.abs(x) - 0.085) / 0.10, 0, 1) ** 1.5
            pocket_in = pants & (nz > 0.35) & (x * s > 0.075) & (x * s < 0.195) \
                & (y < curve_y) & (y > curve_y - 0.034)
            _shade(ctx, pocket_in, 0.88)
            ctx["ao"][pocket_in] *= 0.88
            pocket_line = pants & (nz > 0.35) & (x * s > 0.075) \
                & (x * s < 0.195) & (np.abs(y - curve_y) < 0.0028)
            _paint(ctx, pocket_line & dash_x, orange, alpha=0.85, height=0.32)
            ctx["height"][pocket_line] = -0.25
            rivet = pants & (nz > 0.35) \
                & (np.hypot((np.abs(x) - 0.088) / 0.006, (y - 0.490) / 0.006) < 1)
            _paint(ctx, rivet, [150, 104, 62], rough=0.4, metal=0.7, height=0.4)
        # Braguilha: aba central com costura dupla e botão.
        fly = pants & (nz > 0.4) & (y > 0.405) & (y < 0.50)
        fly_line = fly & ((np.abs(x - 0.012) < 0.0025)
                          | (np.abs(x + 0.004) < 0.0025))
        _paint(ctx, fly_line & dash_y, orange, alpha=0.8, height=0.3)
        _shade(ctx, fly & (np.abs(x) < 0.003), 0.78)
        ctx["height"][fly & (np.abs(x) < 0.003)] = -0.3
        button = pants & (nz > 0.4) \
            & (np.hypot(x / 0.009, (y - 0.500) / 0.009) < 1)
        _paint(ctx, button, [158, 160, 164], rough=0.35, metal=0.8, height=0.45)
        # Bolsos traseiros com ponta e costura dupla tracejada.
        for s in (-1, 1):
            dx = np.abs(x) - 0.105
            bottom = 0.425 + np.abs(dx) * 0.55
            back_pocket = pants & (nz < -0.35) & (x * s > 0) \
                & (np.abs(dx) < 0.056) & (y > bottom) & (y < 0.492)
            _shade(ctx, back_pocket, 0.90)
            ctx["height"][back_pocket] += 0.06
            edge = back_pocket & ((np.abs(np.abs(dx) - 0.052) < 0.003)
                                  | (np.abs(y - 0.488) < 0.003)
                                  | (np.abs(y - bottom - 0.004) < 0.003))
            _paint(ctx, edge & (dash_x | dash_y), orange, alpha=0.85, height=0.32)
            inner = back_pocket & ((np.abs(np.abs(dx) - 0.045) < 0.0022)
                                   | (np.abs(y - 0.481) < 0.0022))
            _paint(ctx, inner & (dash_x | dash_y), orange, alpha=0.6, height=0.28)
        # Cinto preto com fivela metálica e passadores.
        belt = waist & (y > 0.506) & (y < 0.530) & (nz < 0.25)
        _paint(ctx, belt, [26, 26, 29], rough=0.5, metal=0.0, height=0.18, ao=0.94)
        _shade(ctx, belt & (np.abs(y - 0.518) < 0.0018), 1.35)
        buckle = belt & (nz > 0.4) & (np.abs(x) < 0.030) \
            & (y > 0.508) & (y < 0.528)
        buckle_frame = buckle & ((np.abs(np.abs(x) - 0.026) < 0.004)
                                 | (np.abs(y - 0.511) < 0.003)
                                 | (np.abs(y - 0.525) < 0.003)
                                 | (np.abs(x) < 0.003))
        _paint(ctx, buckle_frame, [176, 180, 186], rough=0.32, metal=0.85,
               height=0.5)
        for lx in (-0.165, -0.075, 0.075, 0.165):
            loop = belt & (np.abs(x - lx) < 0.006)
            _paint(ctx, loop, [70, 102, 146], rough=0.85, metal=0.0, height=0.35)
        loop_back = belt & (nz < -0.4) & (np.abs(x) < 0.008)
        _paint(ctx, loop_back, [70, 102, 146], rough=0.85, metal=0.0, height=0.35)
        # Barra dobrada clara com costura e sombra da dobra.
        cuff = pants & (y > 0.068) & (y < 0.100)
        px[cuff] = np.clip(px[cuff] * 1.30 + 36, 0, 240)
        ctx["height"][cuff] += 0.16
        cuff_line = cuff & (np.abs(y - 0.096) < 0.0025)
        _paint(ctx, cuff_line & dash_x, orange, alpha=0.7, height=0.3)
        _shade(ctx, pants & (y > 0.100) & (y < 0.108), 0.86)
        ctx["ao"][pants & (y > 0.100) & (y < 0.108)] *= 0.9

        # ---- Tênis branco: sola, entressola, cadarços, faixa -------
        shoes = valid & (y < 0.070) & (np.abs(x) > 0.055) \
            & ((lum < 165) | (y < 0.022))
        upper_tone = np.clip(0.72 + lum / 300.0, 0.72, 1.0)
        upper = np.stack([233 * upper_tone, 232 * upper_tone,
                          233 * upper_tone], axis=-1)
        _paint(ctx, shoes, upper, rough=0.78, metal=0.0)
        ctx["height"][shoes] = (pores[shoes] - 0.5) * 0.08
        sole = shoes & (y < 0.016)
        _paint(ctx, sole, [214, 212, 206], rough=0.85, height=-0.05)
        tread = sole & (np.abs(nx) > 0.4) \
            & ((np.floor(z * 260) % 2) == 0)
        _shade(ctx, tread, 0.88)
        ctx["height"][tread] = -0.3
        midsole = shoes & (y >= 0.016) & (y < 0.030)
        _paint(ctx, midsole, [240, 239, 235], rough=0.7, height=0.10)
        _shade(ctx, shoes & (np.abs(y - 0.030) < 0.0018) & (np.abs(nx) > 0.35),
               0.82)
        # Biqueira com costura em arco.
        toe = shoes & (z > 0.095) & (y >= 0.030)
        _shade(ctx, toe, 0.97)
        toe_line = shoes & (np.abs(z - 0.098) < 0.0028) & (y >= 0.030) \
            & ((np.floor(x * 340) % 2) == 0)
        _paint(ctx, toe_line, [178, 176, 168], alpha=0.85, height=0.28)
        # Língua e cadarços na frente do pé (topo do tênis).
        shoe_cx = np.where(x < 0, -0.150, 0.150)
        tongue = shoes & (ny > 0.20) & (z > -0.015) & (z < 0.105) \
            & (np.abs(x - shoe_cx) < 0.040) & (y >= 0.030)
        _paint(ctx, tongue, [226, 225, 220], rough=0.75, height=0.05)
        lace_rows = tongue & (np.abs(np.sin(z * 300)) > 0.55)
        _paint(ctx, lace_rows, [246, 246, 243], rough=0.8, height=0.55, ao=0.96)
        lace_cross = tongue & (np.abs(np.sin(z * 300 + (x - shoe_cx) * 160)) > 0.90)
        _paint(ctx, lace_cross, [232, 232, 228], rough=0.8, height=0.6)
        eyelets = shoes & (ny > 0.10) & (z > -0.01) & (z < 0.10) \
            & (np.abs(np.abs(x - shoe_cx) - 0.042) < 0.005) \
            & ((np.floor(z * 300) % 2) == 0)
        _paint(ctx, eyelets, [120, 122, 126], rough=0.4, metal=0.6, height=0.3)
        # Faixa lateral escura genérica (sem logo), curva e afilada.
        stripe_c = 0.040 + 0.055 * np.clip(z + 0.02, 0, 0.12)
        stripe = shoes & (nx * np.sign(x) > 0.50) & (z > -0.10) & (z < 0.075) \
            & (np.abs(y - stripe_c) < 0.0075 - 0.02 * np.clip(z, 0, 0.08))
        _paint(ctx, stripe, [38, 40, 46], rough=0.55, metal=0.0, height=0.12)
        heel = shoes & (z < -0.105) & (y >= 0.030) & (y < 0.062)
        _shade(ctx, heel, 0.90)
        collar_shoe = shoes & (y >= 0.058) & (z < 0.02)
        _shade(ctx, collar_shoe, 0.94)

        # ---- Cabelo cacheado com degradê; orelhas ------------------
        hair = valid & (y > 0.905) & (lum < 95)
        curl = _smooth_noise(rng, size, 420, 1.0)
        curl2 = _smooth_noise(rng, size, 150, 2.5)
        px[hair] = px[hair] * (0.55 + curl[hair][:, None] * 0.85
                               + curl2[hair][:, None] * 0.25)
        ctx["rough"][hair] = 0.84
        ctx["metal"][hair] = 0.0
        ctx["height"][hair] = (curl[hair] - 0.5) * 0.85 \
            + (curl2[hair] - 0.5) * 0.35
        # Degradê: laterais e nuca baixas clareiam para a pele.
        fade_amt = np.clip((0.968 - y) / 0.075, 0, 1) * np.clip(
            (np.maximum(np.abs(x) - 0.045, -z - 0.055)) / 0.025, 0, 1)
        fade_side = hair & (fade_amt > 0.02)
        skin_tone = np.array([150.0, 106.0, 80.0], np.float32)
        a = (fade_amt[fade_side] * 0.82)[:, None]
        px[fade_side] = px[fade_side] * (1 - a) + skin_tone * a
        ctx["rough"][fade_side] = 0.7 - fade_amt[fade_side] * 0.15
        ctx["height"][fade_side] *= 1 - fade_amt[fade_side] * 0.7
        # Orelhas em tom de pele com sombra interna.
        ear = valid & (np.abs(x) > 0.076) & (np.abs(x) < 0.108) \
            & (np.hypot((z + 0.004) / 0.030, (y - 0.918) / 0.032) < 1)
        _paint(ctx, ear, skin_tone * 0.92, alpha=0.55, rough=0.55, metal=0.0,
               height=0.05)
        inner_ear = ear & (np.hypot((np.abs(x) - 0.092) / 0.010,
                                    (y - 0.918) / 0.016) < 1)
        _shade(ctx, inner_ear, 0.72)
        ctx["height"][inner_ear] = -0.25
        ctx["ao"][inner_ear] *= 0.85

        # ---- Apaga os traços originais da textura (v15) ------------
        # Sem isto sobram olhos/sobrancelhas/boca originais por baixo
        # dos pintados (traço duplicado/desalinhado). A frente do
        # rosto vira pele lisa com o sombreado suave preservado;
        # os traços novos entram nas coordenadas medidas abaixo.
        face_erase = valid & (nz > 0.30) & (y > 0.852) & (y < 0.962) \
            & (np.abs(x) < 0.082) & (z > 0.02)
        smooth_lum = _blur_map(lum, 14)
        erase_col = skin_tone * (1.02 + np.clip(smooth_lum / 255.0, 0, 1)
                                 * 0.30)[..., None]
        _paint(ctx, face_erase, erase_col, alpha=0.88, rough=0.68,
               metal=0.0)
        ctx["height"][face_erase] = (pores[face_erase] - 0.5) * 0.08
        # Linha do cabelo simétrica (frente 0,968, laterais 0,945):
        # cobre a franja original assimétrica com cabelo escuro.
        hairline = 0.968 - 0.023 * np.clip((np.abs(x) - 0.030) / 0.050, 0, 1) \
            - 0.018 * np.clip(-z / 0.08, 0, 1)
        hair_cap = valid & (y > hairline) & (y < 0.996) \
            & (np.abs(x) < 0.104) & (lum < 185)
        _paint(ctx, hair_cap, np.array([34.0, 27.0, 22.0], np.float32)
               * (0.82 + curl[..., None] * 0.45), alpha=0.94, rough=0.84,
               metal=0.0)
        ctx["height"][hair_cap] = (curl[hair_cap] - 0.5) * 0.8

        # ---- Barba desenhada com fio, bigode, costeleta ------------
        # Marcos medidos (v15): queixo y=0,858, boca y=0,892,
        # ponta do nariz y=0,904, olhos y=0,928, sobrancelhas
        # y=0,937, linha do cabelo y=0,968 (proporções da
        # referência: olho a 36% e boca a 69% do caminho
        # cabelo->queixo; distância entre olhos 6,9 cm, x=±0,037).
        beard_top = 0.886 + np.clip(np.abs(x) - 0.028, 0, 0.055) * 0.55
        beard_bottom = 0.856 + np.clip(np.abs(x) - 0.030, 0, 0.06) * 0.52
        lips_zone = (np.hypot(x / 0.030, (y - 0.892) / 0.008) < 1) & (z > 0.05)
        beard = (skin | face_erase) & (y > beard_bottom) & (y < beard_top) \
            & (z > 0.005) & (nz > -0.25) & (np.abs(x) < 0.090) \
            & ~lips_zone & ((np.abs(x) > 0.024) | (y < 0.886))
        strand = np.sin(x * 950 + _smooth_noise(rng, size, 300, 1.5) * 26)
        grain = 0.80 + _smooth_noise(rng, size, 520, 0.7) * 0.34 \
            + strand * 0.07
        beard_col = np.array([48.0, 38.0, 32.0], np.float32)
        # v14: barba curta e leve — degradê longo na bochecha,
        # densidade máxima no maxilar/queixo, nunca massa preta.
        cheek_fade = np.clip((beard_top - y) / 0.011, 0, 1) ** 1.35
        jaw_density = 0.62 + 0.38 * np.clip((0.884 - y) / 0.020, 0, 1)
        beard_a = 0.80 * cheek_fade * jaw_density \
            * np.clip((y - beard_bottom) / 0.006, 0.15, 1)
        ba = beard_a[beard][:, None]
        px[beard] = px[beard] * (1 - ba) + beard_col * grain[beard][:, None] * ba
        ctx["rough"][beard] = 0.86
        ctx["height"][beard] = 0.05 + strand[beard] * 0.07
        ctx["ao"][beard] *= 0.985
        # Bigode entre a base do nariz (0,900) e a boca (0,892),
        # estreito e com mergulho no centro — não sobre o lábio.
        mustache = valid & (nz > 0.45) & (z > 0.05) \
            & (np.hypot(x / 0.026, (y - 0.8965) / 0.0021) < 1) \
            & (np.abs(x) > 0.0035)
        px[mustache] = px[mustache] * 0.30 \
            + beard_col * (0.92 + strand[mustache][:, None] * 0.08) * 0.70
        ctx["rough"][mustache] = 0.78
        ctx["height"][mustache] = 0.06
        sideburn = valid & (np.abs(x) > 0.070) & (np.abs(x) < 0.086) \
            & (y > 0.922) & (y < 0.944) & (z > 0.012) & (z < 0.052)
        px[sideburn] = px[sideburn] * 0.62 \
            + beard_col * grain[sideburn][:, None] * 0.38
        ctx["rough"][sideburn] = 0.75
        ctx["height"][sideburn] = 0.2

        # ---- Rosto alinhado aos marcos medidos (v15) ---------------
        # Olhos y=0,928 x=±0,037 (6,9 cm entre centros), sobran-
        # celhas arqueadas y=0,937 x=±0,038, narinas y=0,8995
        # x=±0,011, boca y=0,892. Tudo simétrico por construção
        # (mesma fórmula nos dois lados, diferença E/D = 0).
        face = valid & (nz > 0.45) & (y > 0.84) & (y < 0.97)
        for s in (-1, 1):
            # Sobrancelha arqueada: distância a uma curva quadrática
            # (pico no terço externo), espessura afilando nas pontas.
            brow_d = np.full(x.shape, 9.0, np.float32)
            for k in range(9):
                u0, u1 = k / 9, (k + 1) / 9
                def brow_pt(u):
                    return (s * (0.016 + u * 0.046),
                            0.9355 + 0.0038 * np.sin(u * np.pi * 0.82))
                ax, ay = brow_pt(u0)
                bx, by = brow_pt(u1)
                brow_d = np.minimum(brow_d, _seg_dist(x, y, ax, ay, bx, by))
            brow = face & (brow_d < 0.0026)
            brow_a = np.clip(1 - brow_d / 0.0026, 0, 1) * 0.85
            _paint(ctx, brow, beard_col
                   * (0.85 + strand[..., None] * 0.12), alpha=brow_a,
                   rough=0.72, height=0.22)
            # Olho: branco, íris, pupila, brilho e linha da pálpebra.
            eye = face & (np.hypot((x - s * 0.037) / 0.0145,
                                   (y - 0.9285) / 0.0042) < 1)
            _paint(ctx, eye, [214, 205, 194], alpha=0.55, rough=0.35,
                   metal=0.0, height=0.02)
            iris = face & (np.hypot((x - s * 0.037) / 0.0050,
                                    (y - 0.9285) / 0.0038) < 1)
            _paint(ctx, iris, [74, 46, 30], alpha=0.9, rough=0.25, height=0.05)
            pupil = face & (np.hypot((x - s * 0.037) / 0.0022,
                                     (y - 0.9285) / 0.0022) < 1)
            _paint(ctx, pupil, [16, 12, 10], rough=0.18, height=0.06)
            glint = face & (np.hypot((x - s * 0.0352) / 0.0013,
                                     (y - 0.9306) / 0.0013) < 1)
            _paint(ctx, glint, [240, 238, 232], alpha=0.8, rough=0.2, height=0.08)
            lid_d = np.full(x.shape, 9.0, np.float32)
            for k in range(7):
                u0, u1 = k / 7, (k + 1) / 7
                def lid_pt(u):
                    return (s * (0.024 + u * 0.026),
                            0.9312 + 0.0022 * np.sin(u * np.pi))
                ax, ay = lid_pt(u0)
                bx, by = lid_pt(u1)
                lid_d = np.minimum(lid_d, _seg_dist(x, y, ax, ay, bx, by))
            lid = face & (lid_d < 0.0016)
            _paint(ctx, lid, [52, 38, 30], alpha=0.75, rough=0.6,
                   height=-0.10)
            socket = face & (np.hypot((x - s * 0.037) / 0.019,
                                      (y - 0.930) / 0.008) < 1) & ~eye
            _shade(ctx, socket, 0.94)
            nostril = face & (np.hypot((x - s * 0.011) / 0.0036,
                                       (y - 0.8995) / 0.0026) < 1)
            _shade(ctx, nostril, 0.52)
            ctx["height"][nostril] = -0.3
            ala = face & (np.abs(np.hypot((x - s * 0.013) / 0.0075,
                                          (y - 0.902) / 0.006) - 1) < 0.22)
            _shade(ctx, ala, 0.90)
        nose_shadow = face & (np.abs(np.abs(x) - 0.017) < 0.0028) \
            & (y > 0.902) & (y < 0.920)
        _shade(ctx, nose_shadow, 0.91)
        nose_bridge = face & (np.abs(x) < 0.006) & (y > 0.904) & (y < 0.926)
        _shade(ctx, nose_bridge, 1.05)
        lips = face & (np.hypot(x / 0.027, (y - 0.892) / 0.0052) < 1)
        lip_col = np.array([116.0, 72.0, 62.0], np.float32)
        _paint(ctx, lips, lip_col, alpha=0.66, rough=0.58, metal=0.0,
               height=0.14)
        _shade(ctx, lips & (y < 0.890), 1.10)
        lip_line = face & (np.abs(y - 0.892) < 0.0012) & (np.abs(x) < 0.027)
        _paint(ctx, lip_line, [92, 50, 44], alpha=0.85, height=-0.12)

        # ---- Tatuagem densa e desenhada no braço direito -----------
        arm = skin & (x < -0.185) & (y > 0.40) & (y < 0.72)
        xc = np.interp(np.nan_to_num(y), [0.40, 0.50, 0.60, 0.70, 0.80],
                       [-0.315, -0.305, -0.285, -0.255, -0.225])
        zc = np.interp(np.nan_to_num(y), [0.40, 0.50, 0.60, 0.70, 0.80],
                       [-0.020, -0.035, -0.070, -0.085, -0.070])
        theta = np.arctan2(z - zc, x - xc)
        arc = np.arctan2(np.sin(theta - np.pi), np.cos(theta - np.pi)) * 0.06
        ink = np.array([46.0, 43.0, 50.0], np.float32)
        # Sombreado fechado de fundo (manchas grandes, não pontilhado).
        blotch_a = _smooth_noise(rng, size, 46, 6)
        blotch_b = _smooth_noise(rng, size, 110, 3)
        coverage = np.clip((blotch_a - 0.30) * 1.25, 0, 0.52) \
            * np.clip(1.15 - np.maximum(arc - 0.02, 0) * 9, 0.25, 1)
        shade_mask = arm & (coverage > 0.10)
        _paint(ctx, shade_mask, ink * 1.25, alpha=coverage, rough=0.55)
        # Motivos desenhados em coordenadas (arco, altura).
        motifs = np.zeros_like(arm)
        # Âncora no antebraço externo.
        motifs |= arm & (_seg_dist(arc, y, -0.012, 0.505, -0.012, 0.578) < 0.0032)
        motifs |= arm & (_seg_dist(arc, y, -0.034, 0.558, 0.010, 0.558) < 0.0028)
        motifs |= arm & (np.abs(np.hypot(arc + 0.012, (y - 0.588) * 1.4)
                                - 0.010) < 0.0026)
        motifs |= arm & (_seg_dist(arc, y, -0.012, 0.505, -0.040, 0.522) < 0.0028)
        motifs |= arm & (_seg_dist(arc, y, -0.012, 0.505, 0.016, 0.522) < 0.0028)
        motifs |= arm & (_seg_dist(arc, y, -0.040, 0.522, -0.046, 0.538) < 0.0028)
        motifs |= arm & (_seg_dist(arc, y, 0.016, 0.522, 0.022, 0.538) < 0.0028)
        rope_y = 0.575 + 0.010 * np.sin(arc * 260)
        motifs |= arm & (np.abs(y - rope_y) < 0.0018) & (arc > -0.05) & (arc < 0.03)
        # Cruz no braço superior.
        cross = arm & (((np.abs(arc + 0.005) < 0.0045) & (y > 0.628) & (y < 0.692))
                       | ((np.abs(y - 0.668) < 0.0042)
                          & (arc > -0.030) & (arc < 0.020)))
        motifs |= cross
        # Escrita cursiva (linhas onduladas com hastes) na frente.
        for row_y in (0.602, 0.616, 0.630):
            script_y = row_y + 0.0035 * np.sin(arc * 320 + row_y * 900)
            motifs |= arm & (np.abs(y - script_y) < 0.0017) \
                & (arc > -0.075) & (arc < -0.005)
            motifs |= arm & (np.abs(np.sin(arc * 420 + row_y * 700)) > 0.94) \
                & (y > row_y - 0.002) & (y < row_y + 0.009) \
                & (arc > -0.075) & (arc < -0.005)
        # Flores: anéis concêntricos com pétalas.
        for ca, cy, rad in ((0.028, 0.512, 0.020), (-0.048, 0.478, 0.016),
                            (0.018, 0.648, 0.015)):
            dist = np.hypot(arc - ca, (y - cy) * 1.25)
            petal = rad * (0.82 + 0.22 * np.sin(np.arctan2(y - cy, arc - ca) * 6))
            motifs |= arm & (np.abs(dist - petal) < 0.0024)
            motifs |= arm & (np.abs(dist - rad * 0.55) < 0.0020)
            motifs |= arm & (dist < rad * 0.22)
        # Asas/penas diagonais perto do ombro.
        for k in range(5):
            motifs |= arm & (_seg_dist(arc, y, -0.058 + k * 0.004,
                                       0.676 + k * 0.007,
                                       0.030 - k * 0.006,
                                       0.700 + k * 0.004) < 0.0020)
        # Penas diagonais no cotovelo e no pulso (sem faixa fechada).
        for k in range(4):
            motifs |= arm & (_seg_dist(arc, y, -0.055 + k * 0.006,
                                       0.582 + k * 0.004,
                                       0.005 - k * 0.004,
                                       0.600 + k * 0.003) < 0.0018)
            motifs |= arm & (_seg_dist(arc, y, -0.050 + k * 0.006,
                                       0.458 + k * 0.004,
                                       0.000 - k * 0.004,
                                       0.474 + k * 0.003) < 0.0018)
        # Mão: cruz pequena no dorso.
        motifs |= arm & (y > 0.424) & (y < 0.450) & (x < -0.28) \
            & ((np.abs(arc + 0.01) < 0.0016) | (np.abs(y - 0.439) < 0.0014))
        _paint(ctx, motifs, ink, alpha=0.82, rough=0.55, metal=0.0,
               height=0.05)
        # Realces de pele dentro do desenho (negativo).
        negative = arm & (blotch_b > 0.78) & ~motifs & (coverage > 0.3)
        _shade(ctx, negative, 1.16)

    result = np.clip(px, 0, 255).astype(np.uint8)
    return {"diffuse": result, "ctx": ctx, "valid": valid,
            "normal_strength": 1.55}


def customize_car(img, field, nfield):
    """Azul -> vermelho vivo detalhado da referência (v13).

    field: x/z normalizados como em process(), y 0=chão, 1=teto.
    Frente do modelo em +z. Retorna RGBA: vidros transparentes
    (alpha 0) para a câmera interior; molduras/coluna B opacas.
    Os detalhes também ganham volume 3D em src/models.ts; aqui a
    textura desenha lente/grade/lanterna/vãos alinhados a eles.
    """
    px = img.astype(np.float32)
    ctx = _new_ctx(px)
    x, y, z = field[..., 0], field[..., 1], field[..., 2]
    nx, ny, nz = (np.nan_to_num(nfield[..., i]) for i in range(3))
    valid = np.isfinite(y)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = px.max(axis=-1) - px.min(axis=-1)
    rng = np.random.default_rng(11)
    size = px.shape[0]
    py_, px_ = np.mgrid[0:size, 0:size].astype(np.float32)
    with np.errstate(invalid="ignore"):
        # ---- Pintura vermelha: flake, variação de painel -----------
        blue = valid & (b > r + 18) & (b > g + 6) & (b > 45)
        intensity = np.clip(b / 165.0, 0.25, 1.35)
        red = np.stack([192 * intensity, 24 * intensity, 30 * intensity],
                       axis=-1)
        panel_noise = _smooth_noise(rng, size, 60, 6)
        red *= (0.97 + panel_noise[..., None] * 0.06)
        _paint(ctx, blue, red, rough=0.34, metal=0.08)
        flake = rng.random((size, size), dtype=np.float32)
        sparkle = blue & (flake > 0.9982)
        _paint(ctx, sparkle, [224, 96, 94], alpha=0.38, rough=0.18,
               metal=0.35)
        flake_fine = _smooth_noise(rng, size, size // 2, 0.6)
        ctx["rough"][blue] = 0.31 + flake_fine[blue] * 0.08
        ctx["metal"][blue] = 0.05 + flake_fine[blue] * 0.06
        ctx["height"][blue] = (flake_fine[blue] - 0.5) * 0.05
        # Variação sutil entre painéis (portas, capô, teto, tampa).
        side = valid & (np.abs(nx) > 0.55) & (np.abs(x) > 0.26)
        _shade(ctx, blue & side & (z > -0.028) & (z < 0.058)
               & (y > 0.20) & (y < 0.625), 1.025)   # porta dianteira
        _shade(ctx, blue & side & (z > -0.106) & (z < -0.028)
               & (y > 0.20) & (y < 0.625), 0.985)   # porta traseira
        _shade(ctx, blue & (ny > 0.5) & (z > 0.06) & (y > 0.5), 1.03)  # capô
        _shade(ctx, blue & (y > 0.93), 1.02)                            # teto
        _shade(ctx, blue & (nz < -0.5) & (y > 0.40) & (y < 0.73), 0.99)  # tampa

        # ---- Plásticos pretos e interior ---------------------------
        glass_raw = valid & (y > 0.655) & (y < 0.905) & (lum < 125) & (sat < 70)
        plastic = valid & ~blue & ~glass_raw & (lum < 72) & (sat < 48)
        grain = _smooth_noise(rng, size, size // 2, 0.7)
        _paint(ctx, plastic, [24, 25, 28], alpha=0.88, rough=0.7, metal=0.0)
        ctx["height"][plastic] = (grain[plastic] - 0.5) * 0.10
        interior = valid & ~blue & ~glass_raw & ~plastic
        ctx["rough"][interior] = 0.85
        ctx["metal"][interior] = 0.0

        # ---- Vidros transparentes + molduras/coluna B opacas -------
        cabin_side = valid & (np.abs(nx) > 0.35) & (np.abs(x) > 0.18) \
            & (np.abs(x) < 0.30) & (y > 0.625) & (y < 0.915)
        a_pillar_z = 0.058 - (y - 0.64) * 0.17
        frame = (
            # coluna B e divisor do vidro traseiro
            (cabin_side & (z > -0.052) & (z < -0.032))
            | (cabin_side & (np.abs(z + 0.108) < 0.004))
            # moldura superior e inferior dos vidros laterais
            | (cabin_side & (y > 0.882) & (z > -0.135) & (z < 0.06))
            | (cabin_side & (y < 0.652) & (z > -0.135) & (z < 0.06))
            # coluna A inclinada
            | (cabin_side & (np.abs(z - a_pillar_z) < 0.006))
            # moldura do para-brisa e do vigia
            | (valid & (nz > 0.30) & (y > 0.64) & (y < 0.915)
               & ((np.abs(x) > 0.228) | (y > 0.898) | (y < 0.660)))
            | (valid & (nz < -0.30) & (y > 0.64) & (y < 0.915)
               & ((np.abs(x) > 0.218) | (y > 0.898) | (y < 0.660)))
        )
        glass = glass_raw & ~frame
        # RGB sob o vidro recortado: tom escuro p/ não vazar vermelho.
        _paint(ctx, glass, [36, 48, 60], rough=0.08, metal=0.0, height=0.0)
        frame_paint = frame & (glass_raw | blue | plastic | cabin_side)
        _paint(ctx, frame_paint, [18, 19, 22], rough=0.55, metal=0.05,
               height=0.08, ao=0.92)
        # Friso cromado escuro na cintura (base dos vidros laterais).
        belt_trim = cabin_side & (y > 0.655) & (y < 0.672) \
            & (z > -0.135) & (z < 0.058)
        _paint(ctx, belt_trim, [52, 56, 62], rough=0.35, metal=0.45,
               height=0.12)
        # Churrasqueira (cowl) preta entre capô e para-brisa.
        cowl = valid & (z > 0.042) & (z < 0.078) & (y > 0.615) & (y < 0.675) \
            & (np.abs(x) < 0.26)
        _paint(ctx, cowl, [20, 21, 24], rough=0.7, metal=0.0, height=0.02)

        # ---- Laterais: saias, arcos, vincos, maçanetas -------------
        skirt = side & (y > 0.155) & (y < 0.225) & (z > -0.095) & (z < 0.072)
        _paint(ctx, skirt, [22, 23, 26], rough=0.7, metal=0.0, height=-0.05,
               ao=0.9)
        for cz in (0.110, -0.135):  # moldura dos arcos de roda
            arch_d = np.hypot((z - cz) / 0.038, (y - 0.222) / 0.240)
            arch = side & (arch_d > 0.98) & (arch_d < 1.16) & (y > 0.17)
            _paint(ctx, arch, [26, 27, 30], alpha=0.92, rough=0.7,
                   metal=0.0, height=0.10, ao=0.9)
        # Vinco inferior das portas (linha de caráter) + realce.
        crease = side & blue & (np.abs(y - 0.415) < 0.0035) \
            & (z > -0.115) & (z < 0.06)
        _shade(ctx, crease, 0.82)
        ctx["height"][crease] = -0.35
        ctx["ao"][crease] *= 0.9
        _shade(ctx, side & blue & (np.abs(y - 0.428) < 0.003)
               & (z > -0.115) & (z < 0.06), 1.10)
        # Vãos de porta: verticais, base e cintura.
        door_side = side & (y > 0.20) & (y < 0.655) & (z > -0.16) & (z < 0.10)
        gaps = door_side & (
            ((np.abs(z - 0.058) < 0.0016) & (y > 0.215))
            | ((np.abs(z + 0.028) < 0.0016) & (y > 0.215))
            | ((np.abs(z + 0.106) < 0.0016) & (y > 0.215))
            | ((np.abs(y - 0.222) < 0.0022) & (z > -0.106) & (z < 0.058))
            | ((np.abs(y - 0.645) < 0.0022) & (z > -0.106) & (z < 0.058))
            | ((np.abs(z - 0.118) < 0.0016) & (y > 0.20) & (y < 0.46))
            | ((np.abs(z + 0.148) < 0.0016) & (y > 0.20) & (y < 0.46)))
        _paint(ctx, gaps, [30, 8, 10], alpha=0.92, rough=0.6, metal=0.0,
               height=-0.55, ao=0.72)
        # Maçanetas com recesso.
        for hz in (-0.014, -0.092):
            recess = side & (np.hypot((z - hz) / 0.017, (y - 0.572) / 0.012) < 1)
            _shade(ctx, recess, 0.86)
            ctx["height"][recess] = -0.3
            ctx["ao"][recess] *= 0.85
            handle = side & (np.hypot((z - hz) / 0.013, (y - 0.575) / 0.006) < 1)
            _paint(ctx, handle, [168, 24, 30], rough=0.32, metal=0.15,
                   height=0.22)
        # Portinhola do tanque e repetidor lateral.
        flap = side & (x > 0) & (np.abs(np.hypot((z + 0.132) / 0.013,
                                                  (y - 0.575) / 0.027) - 1) < 0.08)
        _paint(ctx, flap, [40, 10, 12], alpha=0.62, rough=0.5, height=-0.4,
               ao=0.8)
        repeater = side & (np.hypot((z - 0.062) / 0.0045, (y - 0.552) / 0.007) < 1)
        _paint(ctx, repeater, [216, 138, 43], rough=0.25, metal=0.0,
               height=0.15)
        # Retrovisores: capa vermelha, base preta, espelho interno.
        mirror = valid & (np.abs(x) > 0.305) & (y > 0.63) & (y < 0.77) \
            & (z > 0.015) & (z < 0.065)
        _paint(ctx, mirror & (y > 0.685), [188, 26, 32], rough=0.3,
               metal=0.15, height=0.05)
        _paint(ctx, mirror & (y <= 0.685), [20, 21, 24], rough=0.65,
               metal=0.0)
        mirror_glass = mirror & (nx * np.sign(x) < -0.45) & (y > 0.67)
        _paint(ctx, mirror_glass, [150, 168, 180], rough=0.08, metal=0.6,
               height=0.02)

        # ---- Vãos de capô, tampa e para-choques --------------------
        top = valid & (ny > 0.45)
        hood_gaps = top & (
            ((np.abs(np.abs(x) - 0.232) < 0.0028) & (z > 0.062) & (z < 0.165))
            | ((np.abs(z - 0.163) < 0.0022) & (np.abs(x) < 0.232))
            | ((np.abs(z - 0.064) < 0.0022) & (np.abs(x) < 0.232)))
        _paint(ctx, hood_gaps & blue, [34, 9, 11], alpha=0.9, rough=0.6,
               height=-0.5, ao=0.75)
        front_face = valid & (nz > 0.42) & (z > 0.10)
        rear_face = valid & (nz < -0.42) & (z < -0.10)
        bumper_seams = (
            (front_face & (np.abs(y - 0.432) < 0.0028) & (np.abs(x) < 0.29))
            | (rear_face & (np.abs(y - 0.405) < 0.0028) & (np.abs(x) < 0.29)))
        _paint(ctx, bumper_seams, [34, 9, 11], alpha=0.88, rough=0.6,
               height=-0.45, ao=0.78)
        tailgate = rear_face & (
            ((np.abs(np.abs(x) - 0.218) < 0.0028) & (y > 0.42) & (y < 0.725))
            | ((np.abs(y - 0.722) < 0.0028) & (np.abs(x) < 0.218))
            | ((np.abs(y - 0.425) < 0.0028) & (np.abs(x) < 0.218)))
        _paint(ctx, tailgate, [34, 9, 11], alpha=0.9, rough=0.6,
               height=-0.5, ao=0.75)
        # Lábio inferior e difusor pretos.
        _paint(ctx, front_face & (y < 0.185) & (np.abs(x) < 0.28),
               [22, 23, 26], rough=0.7, metal=0.0, ao=0.9)
        _paint(ctx, rear_face & (y < 0.195) & (np.abs(x) < 0.28),
               [22, 23, 26], rough=0.7, metal=0.0, ao=0.9)
        exhaust = rear_face & (np.hypot((x - 0.211) / 0.020,
                                        (y - 0.140) / 0.026) < 1)
        _paint(ctx, exhaust, [58, 60, 64], rough=0.35, metal=0.8, height=0.1)
        exhaust_hole = rear_face & (np.hypot((x - 0.211) / 0.012,
                                             (y - 0.140) / 0.016) < 1)
        _paint(ctx, exhaust_hole, [8, 8, 9], rough=0.8, metal=0.2, height=-0.4)

        # ---- Frente: faróis, grade, entrada de ar, neblina ---------
        front = valid & (z > 0.148)
        head_housing = front & (y > 0.452) & (y < 0.586) \
            & (np.abs(x) > 0.105) & (np.abs(x) < 0.305)
        _paint(ctx, head_housing, [22, 24, 28], rough=0.5, metal=0.1,
               height=0.02, ao=0.92)
        head = front & (y > 0.465) & (y < 0.573) \
            & (np.abs(x) > 0.118) & (np.abs(x) < 0.295)
        lens_grad = 0.78 + np.clip((y - 0.465) / 0.108, 0, 1) * 0.30
        lens_col = np.stack([132 * lens_grad, 148 * lens_grad,
                             162 * lens_grad], axis=-1)
        _paint(ctx, head, lens_col, rough=0.15, metal=0.05, height=0.10)
        # Filetes internos da lente.
        lens_lines = head & (np.abs(np.sin(px_ * 0.55)) > 0.92)
        _shade(ctx, lens_lines, 0.90)
        ctx["height"][lens_lines] = 0.16
        for cx in (-0.205, 0.205):
            for dx, rad in ((-0.038, 0.021), (0.042, 0.017)):
                ccx = cx + dx * np.sign(cx)
                ring = front & (np.hypot((x - ccx) / (rad * 1.38),
                                         (y - 0.519) / (rad * 2.05)) < 1)
                _paint(ctx, ring, [62, 70, 80], rough=0.32, metal=0.7,
                       height=0.18)
                lamp = front & (np.hypot((x - ccx) / rad,
                                         (y - 0.519) / (rad * 1.5)) < 1)
                _paint(ctx, lamp, [148, 162, 172], rough=0.2, metal=0.4,
                       height=0.30)
                bulb = front & (np.hypot((x - ccx) / (rad * 0.34),
                                         (y - 0.519) / (rad * 0.50)) < 1)
                _paint(ctx, bulb, [226, 218, 188], rough=0.15, metal=0.1,
                       height=0.42)
        drl = head & (y > 0.558) & (y < 0.568)
        _paint(ctx, drl, [214, 224, 228], rough=0.18, metal=0.05, height=0.2)
        indicator = front & (y > 0.465) & (y < 0.505) \
            & (np.abs(x) > 0.242) & (np.abs(x) < 0.295)
        _paint(ctx, indicator, [216, 138, 43], rough=0.2, metal=0.0,
               height=0.14)
        _shade(ctx, indicator & (np.abs(np.sin(px_ * 0.8)) > 0.9), 0.88)
        # Grade preta com filetes cromados.
        grille = front & (y > 0.465) & (y < 0.545) & (np.abs(x) < 0.108)
        _paint(ctx, grille, [16, 17, 20], rough=0.55, metal=0.05,
               height=-0.05, ao=0.9)
        for sy in (0.485, 0.505, 0.525):
            slat = grille & (np.abs(y - sy) < 0.0032)
            _paint(ctx, slat, [52, 56, 62], rough=0.45, metal=0.3,
                   height=0.22)
        # Entrada de ar inferior com malha e neblina.
        intake = front & (y > 0.205) & (y < 0.330) & (np.abs(x) < 0.180)
        _paint(ctx, intake, [15, 16, 19], rough=0.65, metal=0.0,
               height=-0.08, ao=0.88)
        mesh = intake & (np.abs(np.sin((px_ + py_) * 0.42))
                         + np.abs(np.sin((px_ - py_) * 0.42)) > 1.72)
        _paint(ctx, mesh, [58, 62, 68], alpha=0.8, rough=0.6, height=0.08)
        for sy in (0.232, 0.262, 0.292):
            _paint(ctx, intake & (np.abs(y - sy) < 0.003),
                   [44, 48, 54], rough=0.55, metal=0.2, height=0.14)
        for cx in (-0.240, 0.240):
            housing = valid & (z > 0.125) & (nz > 0.20) & (y > 0.205) \
                & (y < 0.330) & (np.abs(np.abs(x) - 0.240) < 0.058)
            _paint(ctx, housing, [19, 20, 23], rough=0.65, metal=0.0,
                   height=0.0, ao=0.92)
            fog_ring = valid & (z > 0.125) & (np.hypot((x - cx) / 0.029,
                                         (y - 0.273) / 0.041) < 1)
            _paint(ctx, fog_ring, [96, 102, 110], rough=0.3, metal=0.7,
                   height=0.16)
            fog = valid & (z > 0.125) & (np.hypot((x - cx) / 0.021, (y - 0.273) / 0.031) < 1)
            _paint(ctx, fog, [234, 240, 242], rough=0.15, metal=0.15,
                   height=0.28)
            _paint(ctx, valid & (z > 0.125) & (np.hypot((x - cx) / 0.009,
                                          (y - 0.273) / 0.014) < 1),
                   [242, 238, 210], rough=0.12, height=0.4)

        # ---- Traseira: lanternas, ré, refletores, brake light ------
        rear = valid & (z < -0.148)
        tail = rear & (y > 0.545) & (y < 0.695) & (np.abs(x) > 0.145)
        seg = (np.floor(y * 85) % 2) == 0
        tail_col = np.where(seg[..., None],
                            np.array([138.0, 20.0, 24.0], np.float32),
                            np.array([152.0, 23.0, 27.0], np.float32))
        _paint(ctx, tail, tail_col, rough=0.18, metal=0.05, height=0.12)
        tail_lines = tail & ((np.abs(y - 0.600) < 0.003)
                             | (np.abs(y - 0.655) < 0.003)
                             | (np.abs(np.abs(x) - 0.215) < 0.003))
        _paint(ctx, tail_lines, [70, 10, 12], alpha=0.9, rough=0.3,
               height=-0.15)
        reverse = rear & (y > 0.605) & (y < 0.638) \
            & (np.abs(x) > 0.195) & (np.abs(x) < 0.262)
        _paint(ctx, reverse, [228, 232, 234], rough=0.15, metal=0.05,
               height=0.16)
        tail_indicator = rear & (y > 0.658) & (y < 0.690) \
            & (np.abs(x) > 0.235) & (np.abs(x) < 0.290)
        _paint(ctx, tail_indicator, [206, 116, 36], rough=0.2, height=0.14)
        tail_side = valid & (np.abs(x) > 0.292) & (z < -0.102) & (z > -0.19) \
            & (y > 0.545) & (y < 0.685)
        _paint(ctx, tail_side, [164, 23, 27], rough=0.18, metal=0.05,
               height=0.12)
        _paint(ctx, tail_side & (np.abs(y - 0.615) < 0.003),
               [70, 10, 12], alpha=0.9, rough=0.3, height=-0.15)
        reflector = rear & (y > 0.262) & (y < 0.302) \
            & (np.abs(x) > 0.155) & (np.abs(x) < 0.272)
        _paint(ctx, reflector, [150, 20, 24], rough=0.2, metal=0.05,
               height=0.10)
        brake = rear & (y > 0.895) & (y < 0.928) & (np.abs(x) < 0.085)
        _paint(ctx, brake, [168, 24, 28], rough=0.2, metal=0.05, height=0.1)

        # ---- Placas brancas (sob as placas 3D de src/models.ts) ----
        for face in (front, rear):
            plate = face & (y > 0.298) & (y < 0.382) & (np.abs(x) < 0.094)
            _paint(ctx, plate, [242, 244, 246], rough=0.45, metal=0.0,
                   height=0.06)
            border = plate & ((np.abs(np.abs(x) - 0.088) < 0.003)
                              | (np.abs(y - 0.304) < 0.003)
                              | (np.abs(y - 0.376) < 0.003))
            _paint(ctx, border, [128, 134, 140], rough=0.5, height=0.1)
            chars = plate & (y > 0.330) & (y < 0.352) \
                & ((np.floor((x + 0.09) * 55) % 2) == 0) & (np.abs(x) < 0.072)
            _paint(ctx, chars, [206, 212, 218], alpha=0.38, rough=0.45)

    alpha = np.full(px.shape[:2], 255.0, np.float32)
    alpha[glass] = 0.0
    rgba = np.dstack([np.clip(px, 0, 255), alpha])
    return {"diffuse": rgba.astype(np.uint8), "ctx": ctx, "valid": valid,
            "normal_strength": 1.35}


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


def _texture_source(gltf, material, key, fallback):
    """Índice da imagem de uma textura do material (com fallback)."""
    try:
        tex_idx = material["pbrMetallicRoughness"][key]["index"] \
            if key != "normalTexture" else material[key]["index"]
        return gltf["textures"][tex_idx]["source"]
    except (KeyError, IndexError, TypeError):
        return fallback


def _encode_jpeg(arr, quality):
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "JPEG", quality=quality)
    return buf.getvalue(), "image/jpeg"


def process(src, dst, customize, is_car=False):
    gltf, binary = load_glb(src)
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"])
    lo, hi = pos.min(axis=0), pos.max(axis=0)
    material = gltf["materials"][prim.get("material", 0)]
    diffuse_idx = _texture_source(gltf, material, "baseColorTexture", 0)
    orm_idx = _texture_source(gltf, material, "metallicRoughnessTexture", 1)
    normal_idx = _texture_source(gltf, material, "normalTexture", 2)

    diffuse = Image.open(io.BytesIO(
        image_bytes(gltf, binary, diffuse_idx))).convert("RGB")
    diffuse = diffuse.resize((DIFFUSE_SIZE, DIFFUSE_SIZE), Image.LANCZOS)
    field, nfield = rasterize_position(gltf, binary, DIFFUSE_SIZE,
                                       with_normals=True)
    # Normaliza y para 0..1 (pés..topo / chão..teto).
    field[..., 1] = (field[..., 1] - lo[1]) / (hi[1] - lo[1])
    field[..., 0] = field[..., 0] / max(abs(lo[0]), abs(hi[0])) * 0.35
    field[..., 2] = field[..., 2] / max(abs(lo[2]), abs(hi[2])) * 0.19
    result = customize(np.asarray(diffuse), field, nfield)
    ctx, valid = result["ctx"], result["valid"]

    # Difusa dilatada para fora das ilhas UV (mipmaps sem vazamento).
    diffuse_arr = result["diffuse"].astype(np.float32)
    diffuse_arr[..., :3] = _dilate(diffuse_arr[..., :3], valid)
    diffuse_arr = np.clip(diffuse_arr, 0, 255).astype(np.uint8)

    new_images = {}
    if is_car:  # PNG com vidros transparentes, posterizado p/ tamanho
        poster = diffuse_arr.copy()
        poster[..., :3] = (np.round(poster[..., :3] / CAR_POSTERIZE_STEP)
                           * CAR_POSTERIZE_STEP).clip(0, 255).astype(np.uint8)
        buf = io.BytesIO()
        Image.fromarray(poster).save(buf, "PNG", compress_level=9)
        new_images[diffuse_idx] = (buf.getvalue(), "image/png")
    else:
        new_images[diffuse_idx] = _encode_jpeg(
            diffuse_arr, AVATAR_JPEG_Q["diffuse"])

    orig_orm = Image.open(io.BytesIO(
        image_bytes(gltf, binary, orm_idx))).convert("RGB")
    orig_normal = Image.open(io.BytesIO(
        image_bytes(gltf, binary, normal_idx))).convert("RGB")
    orm = _make_orm(ctx, orig_orm, valid)
    normal = _make_normal(ctx, orig_normal, valid, result["normal_strength"])
    qualities = CAR_JPEG_Q if is_car else AVATAR_JPEG_Q
    new_images[orm_idx] = _encode_jpeg(orm, qualities["orm"])
    new_images[normal_idx] = _encode_jpeg(normal, qualities["normal"])

    # Fatores a 1 para não anular o ORM pintado por região. No
    # avatar o canal B é 0 (não-metal), exceto fivela/botão/rebites.
    for mat in gltf.get("materials", []):
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        pbr["metallicFactor"] = 1.0
        pbr["roughnessFactor"] = 1.0
        mr_tex = pbr.get("metallicRoughnessTexture", {}).get("index")
        if mr_tex is not None:  # R do ORM vira AO de verdade
            mat["occlusionTexture"] = {"index": mr_tex, "strength": 0.9}
        if "normalTexture" in mat:
            mat["normalTexture"]["scale"] = 1.0
        if is_car:
            # Vidros com alpha 0 somem (câmera interior); o vidro
            # visual transparente é mesh em src/models.ts.
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = 0.5
    if is_car:
        binary = remove_car_wheels(gltf, binary)
    out = rebuild(gltf, binary, new_images)
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(out)
    b64_path = Path(str(dst) + ".b64")
    b64_path.write_bytes(base64.encodebytes(out))  # linhas de 76 colunas
    tex_sizes = {i: len(v[0]) for i, v in sorted(new_images.items())}
    print(dst, len(out), "bytes; texturas", tex_sizes,
          "; bbox", lo.round(3), hi.round(3))
    print(b64_path, b64_path.stat().st_size, "bytes")
    return out


def validate(path, target_bytes):
    """Reabre o GLB, confere tamanhos das texturas e o .b64."""
    gltf, binary = load_glb(path)
    sizes = []
    for i in range(len(gltf["images"])):
        pic = Image.open(io.BytesIO(image_bytes(gltf, binary, i)))
        sizes.append((pic.size, pic.format, len(image_bytes(gltf, binary, i))))
    expected = [(DIFFUSE_SIZE, DIFFUSE_SIZE), (ORM_SIZE, ORM_SIZE),
                (NORMAL_SIZE, NORMAL_SIZE)]
    got = [s[0] for s in sizes]
    assert got == expected, f"{path}: texturas {got} != {expected}"
    raw = Path(path).read_bytes()
    decoded = base64.b64decode(Path(str(path) + ".b64").read_bytes())
    assert decoded == raw, f"{path}: .b64 não decodifica para o GLB"
    status = "OK" if len(raw) < target_bytes else "ACIMA DO ALVO"
    print(f"validação {path}: {len(raw)} bytes (alvo <{target_bytes}, "
          f"{status}); texturas {sizes}; material "
          f"{gltf['materials'][0].get('pbrMetallicRoughness', {})} "
          f"occlusion={gltf['materials'][0].get('occlusionTexture')}")
    return len(raw)


if __name__ == "__main__":
    avatar_src = sys.argv[1] if len(sys.argv) > 1 else "/tmp/mint/avatar-orig.glb"
    car_src = sys.argv[2] if len(sys.argv) > 2 else "/tmp/mint/carro-orig.glb"
    process(avatar_src, ROOT / "public/models/avatar.glb", customize_avatar)
    process(car_src, ROOT / "public/models/carro.glb", customize_car,
            is_car=True)
    validate(ROOT / "public/models/avatar.glb", 2_000_000)
    validate(ROOT / "public/models/carro.glb", 2_500_000)

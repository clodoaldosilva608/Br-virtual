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
from PIL import Image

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


def customize_avatar(img, field):
    """img/field alinhados; y normalizado 0=pés, 1=topo da cabeça."""
    px = img.astype(np.float64)
    x, y, z = field[..., 0], field[..., 1], field[..., 2]
    valid = ~np.isnan(y)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    skin = valid & (r > g + 12) & (g > b + 4) & (r > 90) & (r < 245)

    # Pele morena: escurece e aquece os tons de pele.
    px[skin] = px[skin] * np.array([0.80, 0.71, 0.64])

    # Jeans: calça preta (escura, entre tornozelo e quadril) -> denim azul.
    pants = valid & (y > 0.055) & (y < 0.545) & (lum < 95) & (np.abs(x) < 0.24)
    shade = np.clip(lum / 70.0, 0.35, 1.5)
    denim = np.stack([84 * shade, 122 * shade, 168 * shade], axis=-1)
    px[pants] = denim[pants]
    # Barra dobrada: faixa clara no tornozelo.
    cuff = pants & (y < 0.105)
    px[cuff] = px[cuff] * 1.45 + 18

    # Tênis branco (era preto com sola branca).
    shoes = valid & (y <= 0.055) & (lum < 130)
    px[shoes] = np.clip(px[shoes] * 3.2 + 95, 0, 242)

    # Barba curta: pele da parte baixa/frente do rosto escurece.
    beard = skin & (y > 0.840) & (y < 0.895) & (z > 0.015) & (np.abs(x) < 0.085)
    rng = np.random.default_rng(7)
    noise = 0.75 + rng.random(px.shape[:2]) * 0.5
    px[beard] = px[beard] * 0.42 * noise[beard][:, None]

    # Tatuagem no braço direito (frente +z => direito em x<0).
    arm = skin & (x < -0.185) & (y > 0.42) & (y < 0.80)
    ink = arm & (rng.random(px.shape[:2]) < 0.30)
    px[ink] = px[ink] * 0.32
    return np.clip(px, 0, 255).astype(np.uint8)


def customize_car(img, _field):
    """Azul da carroceria -> vermelho vivo, preservando brilho/sombra."""
    px = img.astype(np.float64)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    blue = (b > r + 18) & (b > g + 6) & (b > 45)
    # Novo vermelho proporcional à intensidade do azul original.
    intensity = np.clip(b / 165.0, 0.25, 1.35)
    red = np.stack([198 * intensity, 26 * intensity, 32 * intensity], axis=-1)
    px[blue] = red[blue]
    return np.clip(px, 0, 255).astype(np.uint8)


def rebuild(gltf, binary, new_images):
    """new_images: {índice da imagem: bytes JPEG}. Reconstrói o GLB."""
    chunks = []
    views = []
    # Copia bufferViews que não são imagens, realocando offsets.
    image_views = {img["bufferView"]: i for i, img in enumerate(gltf["images"])}
    offset = 0
    for vi, bv in enumerate(gltf["bufferViews"]):
        if vi in image_views and image_views[vi] in new_images:
            data = new_images[image_views[vi]]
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
    for img in gltf["images"]:
        img["mimeType"] = "image/jpeg"
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode()
    json_bytes += b" " * ((-len(json_bytes)) % 4)
    bin_bytes = b"".join(chunks)
    bin_bytes += b"\x00" * ((-len(bin_bytes)) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    out += struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    return out


def process(src, dst, customize):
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
    result.save(buf, "JPEG", quality=88)
    new_images[0] = buf.getvalue()
    for idx in (1, 2):  # ORM e normal menores
        if idx < len(gltf["images"]):
            tex = Image.open(io.BytesIO(image_bytes(gltf, binary, idx))).convert("RGB")
            tex = tex.resize((512, 512), Image.LANCZOS)
            buf = io.BytesIO()
            tex.save(buf, "JPEG", quality=85)
            new_images[idx] = buf.getvalue()
    # Material fosco realista (o original vem metallic=1).
    for mat in gltf.get("materials", []):
        pbr = mat.setdefault("pbrMetallicRoughness", {})
        pbr["metallicFactor"] = 0.0
        pbr["roughnessFactor"] = 1.0
    out = rebuild(gltf, binary, new_images)
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    Path(dst).write_bytes(out)
    print(dst, len(out), "bytes; bbox", lo.round(3), hi.round(3))


if __name__ == "__main__":
    process(sys.argv[1], ROOT / "public/models/avatar.glb", customize_avatar)
    process(sys.argv[2], ROOT / "public/models/carro.glb", customize_car)

#!/usr/bin/env python3
"""Render offline dos GLB do avatar/carro para validação visual.

O Chrome do ambiente bloqueia WebGL, então as capturas de conferência
são rasterizadas aqui (textura difusa + luz direcional/ambiente +
especular + sombra de contato), com supersampling. Não inclui os
detalhes procedurais de src/models.ts (cabelo em volume, rodas,
cockpit) — a prova final é no aparelho.

Uso: python3 tools/render_models.py [saida_dir]
"""
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).parent))
from customize_models import accessor, image_bytes, load_glb

ROOT = Path(__file__).resolve().parent.parent


def load_mesh(path):
    gltf, binary = load_glb(path)
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, binary, prim["attributes"]["POSITION"]).astype(np.float64)
    nor = accessor(gltf, binary, prim["attributes"]["NORMAL"]).astype(np.float64)
    uv = accessor(gltf, binary, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    idx = accessor(gltf, binary, prim["indices"]).ravel().reshape(-1, 3)
    tex = Image.open(io.BytesIO(image_bytes(gltf, binary, 0))).convert("RGBA")
    return pos, nor, uv, idx, np.asarray(tex).astype(np.float64)


def render(pos, nor, uv, idx, tex, yaw_deg, pitch_deg, size=(760, 940),
           fit=0.92, specular=0.25, ground=True, center=None, scale_h=None):
    """Câmera ortográfica; frente do modelo = +z, yaw 0 = frente."""
    ss = 2
    w, h = size[0] * ss, size[1] * ss
    yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
    cy, sy, cp, sp = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch)
    rot_y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rot_x = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    rot = rot_x @ rot_y
    p = pos @ rot.T
    n = nor @ rot.T
    if center is None:
        center = (p.min(axis=0) + p.max(axis=0)) / 2
    p = p - center
    extent = p.max(axis=0) - p.min(axis=0)
    s = fit * min(w / max(extent[0], 1e-6), h / max(extent[1], 1e-6))
    if scale_h:
        s = fit * h / scale_h
    sx = p[:, 0] * s + w / 2
    sy_px = h / 2 - p[:, 1] * s
    depth = p[:, 2]

    # Fundo gradiente de estúdio + chão.
    grad = np.linspace(0, 1, h)[:, None]
    img = np.zeros((h, w, 3))
    img[:] = (np.array([238, 240, 242]) * (1 - grad[..., None])
              + np.array([196, 201, 206]) * grad[..., None])
    zbuf = np.full((h, w), -1e9)

    light = np.array([0.45, 0.75, 0.85])
    light /= np.linalg.norm(light)
    th, tw = tex.shape[:2]

    order = np.argsort(depth[idx].mean(axis=1))
    for tri in idx[order]:
        xs, ys = sx[tri], sy_px[tri]
        lo = np.maximum(np.floor([xs.min(), ys.min()]).astype(int), 0)
        hi = np.minimum(np.ceil([xs.max(), ys.max()]).astype(int), [w - 1, h - 1])
        if hi[0] < lo[0] or hi[1] < lo[1]:
            continue
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + 1),
                              np.arange(lo[1], hi[1] + 1))
        (x0, y0), (x1, y1), (x2, y2) = zip(xs, ys)
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        a = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        b = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        c = 1 - a - b
        inside = (a >= 0) & (b >= 0) & (c >= 0)
        if not inside.any():
            continue
        d = a * depth[tri[0]] + b * depth[tri[1]] + c * depth[tri[2]]
        region_z = zbuf[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        mask = inside & (d > region_z)
        if not mask.any():
            continue
        u = a * uv[tri[0], 0] + b * uv[tri[1], 0] + c * uv[tri[2], 0]
        v = a * uv[tri[0], 1] + b * uv[tri[1], 1] + c * uv[tri[2], 1]
        tx = np.clip((u * (tw - 1)).astype(int), 0, tw - 1)
        ty = np.clip((v * (th - 1)).astype(int), 0, th - 1)
        rgba = tex[ty, tx]
        mask &= rgba[..., 3] > 110
        if not mask.any():
            continue
        normals = (a[..., None] * n[tri[0]] + b[..., None] * n[tri[1]]
                   + c[..., None] * n[tri[2]])
        normals /= np.maximum(np.linalg.norm(normals, axis=-1, keepdims=True), 1e-9)
        diffuse = np.clip(normals @ light, 0, 1)
        half = light + np.array([0, 0, 1.0])
        half /= np.linalg.norm(half)
        spec = np.clip(normals @ half, 0, 1) ** 42 * specular
        shade = 0.42 + 0.68 * diffuse
        color = rgba[..., :3] * shade[..., None] + spec[..., None] * 255
        region = img[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        region[mask] = np.clip(color[mask], 0, 255)
        region_z[mask] = d[mask]

    out = Image.fromarray(img.astype(np.uint8)).resize(size, Image.LANCZOS)
    if ground:
        # Sombra de contato elíptica sob o modelo.
        shadow = Image.new("RGBA", size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(shadow)
        base_y = size[1] * 0.965
        draw.ellipse([size[0] * 0.18, base_y - size[1] * 0.035,
                      size[0] * 0.82, base_y + size[1] * 0.02],
                     fill=(40, 44, 50, 90))
        shadow = shadow.filter(__import__("PIL.ImageFilter", fromlist=["x"]).GaussianBlur(14))
        out = Image.alpha_composite(shadow, out.convert("RGBA")).convert("RGB") \
            if False else Image.alpha_composite(out.convert("RGBA"), shadow).convert("RGB")
    return out


def font(size):
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "docs/images"
    out_dir.mkdir(parents=True, exist_ok=True)
    avatar = load_mesh(ROOT / "public/models/avatar.glb")
    car = load_mesh(ROOT / "public/models/carro.glb")
    shots = {
        "avatar-frente-v14.jpg": render(*avatar, 0, 2, specular=0.12),
        "avatar-costas-v14.jpg": render(*avatar, 180, 2, specular=0.12),
        "avatar-lateral-v14.jpg": render(*avatar, 90, 2, specular=0.12),
        "carro-frente-v14.jpg": render(*car, -32, 10, size=(980, 680), specular=0.85),
        "carro-traseira-v14.jpg": render(*car, 180 - 32, 10, size=(980, 680), specular=0.85),
        "carro-lateral-v14.jpg": render(*car, 90, 4, size=(980, 680), specular=0.85),
    }
    for name, image in shots.items():
        image.save(out_dir / name, quality=90)
        print(name, image.size)
    # Closes v14: rosto (topo da frente) e farol (canto dianteiro).
    face = shots["avatar-frente-v14.jpg"].crop((250, 30, 510, 300)).resize((780, 810), Image.LANCZOS)
    face.save(out_dir / "avatar-rosto-v14.jpg", quality=90)
    print("avatar-rosto-v14.jpg", face.size)
    lamp = shots["carro-frente-v14.jpg"].crop((40, 300, 480, 560)).resize((880, 520), Image.LANCZOS)
    lamp.save(out_dir / "carro-farol-v14.jpg", quality=90)
    print("carro-farol-v14.jpg", lamp.size)

    # Comparativo referência x jogo.
    ref_a = Image.open(ROOT / "docs/concepts/avatar-referencia.webp").convert("RGB")
    ref_c = Image.open(ROOT / "docs/concepts/carro-referencia.webp").convert("RGB")
    W, H = 1680, 1180
    canvas = Image.new("RGB", (W, H), (242, 243, 244))
    draw = ImageDraw.Draw(canvas)
    draw.text((24, 14), "Referência avatar", fill=(30, 30, 30), font=font(22))
    draw.text((470, 14), "Jogo v14 frente", fill=(30, 30, 30), font=font(22))
    draw.text((880, 14), "Jogo v14 costas", fill=(30, 30, 30), font=font(22))
    draw.text((1290, 14), "Jogo v14 lateral", fill=(30, 30, 30), font=font(22))
    ref_a.thumbnail((420, 700))
    canvas.paste(ref_a, (24, 48))
    for x, name in ((470, "avatar-frente-v14.jpg"), (880, "avatar-costas-v14.jpg"),
                    (1290, "avatar-lateral-v14.jpg")):
        im = shots[name].copy()
        im.thumbnail((380, 700))
        canvas.paste(im, (x, 48))
    draw.text((24, 768), "Referência carro", fill=(30, 30, 30), font=font(22))
    draw.text((880, 768), "Carroceria GLB v14 (rodas/vidros/detalhes só no jogo)", fill=(30, 30, 30), font=font(22))
    ref_c.thumbnail((820, 380))
    canvas.paste(ref_c, (24, 800))
    for x, name in ((880, "carro-frente-v14.jpg"), (1290, "carro-traseira-v14.jpg")):
        im = shots[name].copy()
        im.thumbnail((380, 380))
        canvas.paste(im, (x, 800))
    canvas.save(out_dir / "comparativo-v14.jpg", quality=90)
    print("comparativo-v14.jpg", canvas.size)


if __name__ == "__main__":
    main()

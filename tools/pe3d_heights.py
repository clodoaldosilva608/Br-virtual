#!/usr/bin/env python3
"""Alturas reais de prédios a partir do LiDAR do PE3D.

Fonte: Pernambuco Tridimensional (PE3D) / APAC — Governo de Pernambuco.
Produtos usados (quadrícula 1091-OLINDA, folha SC-25-V-A-III-1-NE-A-II):
  - MDE (Modelo Digital de Elevação/Superfície, raster GeoTIFF 1 m)
  - MDT (Modelo Digital de Terreno, raster GeoTIFF 1 m)
Altura do prédio = percentil alto de (MDE - MDT) amostrado dentro da
planta (footprint) do OpenStreetMap. Sem dado válido no footprint, o
chamador mantém a altura estimada.

Os rasters ficam em data/raw/pe3d/ (gitignored; não são redistribuídos
no repositório). Para reproduzir: baixe MDE+MDT da quadrícula no portal
pe3d.pe.gov.br (cadastro gratuito) e extraia os .tif em
data/raw/pe3d/mde/ e data/raw/pe3d/mdt/ (ou deixe os .zip lá).

Coordenadas: os GeoTIFF estão em UTM 25S (SIRGAS2000), resolução 1 m,
nodata = -9999. A conversão lat/lon -> UTM é implementada aqui
(Transversa de Mercator, elipsoide GRS80/WGS84) para não exigir pyproj.
"""
from __future__ import annotations

import io
import math
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PE3D_DIR = ROOT / "data" / "raw" / "pe3d"

# --- Transversa de Mercator (UTM 25S) -------------------------------------
_A = 6378137.0
_F = 1 / 298.257222101  # GRS80 (SIRGAS2000); diferença p/ WGS84 é sub-mm aqui
_K0 = 0.9996
_LON0 = math.radians(-33.0)
_E2 = _F * (2 - _F)
_EP2 = _E2 / (1 - _E2)


def latlon_to_utm25s(lat: float, lon: float) -> tuple[float, float]:
    phi, lam = math.radians(lat), math.radians(lon)
    sinp, cosp, tanp = math.sin(phi), math.cos(phi), math.tan(phi)
    n = _A / math.sqrt(1 - _E2 * sinp**2)
    t, c = tanp**2, _EP2 * cosp**2
    a_ = (lam - _LON0) * cosp
    m = _A * (
        (1 - _E2 / 4 - 3 * _E2**2 / 64 - 5 * _E2**3 / 256) * phi
        - (3 * _E2 / 8 + 3 * _E2**2 / 32 + 45 * _E2**3 / 1024) * math.sin(2 * phi)
        + (15 * _E2**2 / 256 + 45 * _E2**3 / 1024) * math.sin(4 * phi)
        - (35 * _E2**3 / 3072) * math.sin(6 * phi)
    )
    easting = 500_000 + _K0 * n * (
        a_ + (1 - t + c) * a_**3 / 6
        + (5 - 18 * t + t**2 + 72 * c - 58 * _EP2) * a_**5 / 120
    )
    northing = 10_000_000 + _K0 * (
        m + n * tanp * (
            a_**2 / 2 + (5 - t + 9 * c + 4 * c**2) * a_**4 / 24
            + (61 - 58 * t + t**2 + 600 * c - 330 * _EP2) * a_**6 / 720
        )
    )
    return easting, northing


class Pe3dHeights:
    """Amostra (MDE-MDT) dentro de footprints; None quando sem dado."""

    def __init__(self, pe3d_dir: Path = PE3D_DIR) -> None:
        import numpy as np
        from PIL import Image

        self._np = np
        mde = self._load(pe3d_dir, "mde", "MDE", np, Image)
        mdt = self._load(pe3d_dir, "mdt", "MDT", np, Image)
        if mde is None or mdt is None:
            raise FileNotFoundError(
                f"Rasters PE3D não encontrados em {pe3d_dir} "
                "(esperado mde/*.tif e mdt/*.tif, ou os .zip do portal)"
            )
        (self.diff, self.origin_e, self.origin_n, self.res) = mde
        mdt_arr, mdt_e, mdt_n, mdt_res = mdt
        if self.diff.shape != mdt_arr.shape or (mdt_e, mdt_n) != (
            self.origin_e, self.origin_n
        ):
            raise ValueError("MDE e MDT do PE3D não estão alinhados")
        self.diff = self.diff - mdt_arr
        self.sheet = self._sheet_name(pe3d_dir)

    @staticmethod
    def _sheet_name(pe3d_dir: Path) -> str:
        for tif in sorted(pe3d_dir.glob("*/*.tif")):
            return tif.stem.split("-", 1)[-1]
        return "desconhecida"

    @staticmethod
    def _load(pe3d_dir, sub, prefix, np, Image):
        """Lê o .tif extraído ou direto do .zip baixado do portal."""
        candidates = sorted((pe3d_dir / sub).glob("*.tif")) if (
            pe3d_dir / sub).exists() else []
        data = None
        if candidates:
            data = candidates[0].read_bytes()
        else:
            for zpath in sorted(pe3d_dir.glob(f"{prefix}-*.zip")):
                with zipfile.ZipFile(zpath) as zf:
                    names = [n for n in zf.namelist()
                             if n.lower().endswith(".tif")]
                    if names:
                        data = zf.read(names[0])
                        break
        if data is None:
            return None
        image = Image.open(io.BytesIO(data))
        arr = np.array(image).astype("float64")
        arr[arr <= -9000] = np.nan  # nodata do PE3D
        # Georreferência: tiepoint (canto NW) + escala (m/px)
        tie = image.tag_v2.get(33922)
        scale = image.tag_v2.get(33550)
        if not tie or not scale:
            raise ValueError(f"GeoTIFF {prefix} sem tiepoint/escala")
        return arr, float(tie[3]), float(tie[4]), float(scale[0])

    def _pixel(self, easting: float, northing: float) -> tuple[int, int]:
        col = int((easting - self.origin_e) / self.res)
        row = int((self.origin_n - northing) / self.res)
        return row, col

    def height_for_polygon(
        self,
        polygon_latlon: list[tuple[float, float]],
        percentile: float = 90.0,
    ) -> float | None:
        """Altura real (m) do footprint, ou None sem cobertura válida.

        Amostra a grade de 1 m dentro do polígono (teto de ~4000 pontos),
        exige >=10 amostras válidas e cobertura >=30% dos pontos do
        footprint; devolve o percentil pedido de (MDE-MDT), limitado a
        [2.5, 60] m. Percentil alto (não máximo) evita copa de árvore e
        ruído de borda; igrejas usam percentil maior p/ captar a torre.
        """
        np = self._np
        utm = [latlon_to_utm25s(lat, lon) for lat, lon in polygon_latlon]
        es = [p[0] for p in utm]
        ns = [p[1] for p in utm]
        r0, c0 = self._pixel(min(es), max(ns))
        r1, c1 = self._pixel(max(es), min(ns))
        rows, cols = self.diff.shape
        r0, r1 = max(0, r0), min(rows - 1, r1)
        c0, c1 = max(0, c0), min(cols - 1, c1)
        if r1 < r0 or c1 < c0:
            return None
        step = max(1, int(math.sqrt((r1 - r0 + 1) * (c1 - c0 + 1) / 4000)))
        inside: list[float] = []
        total = 0
        for row in range(r0, r1 + 1, step):
            northing = self.origin_n - (row + 0.5) * self.res
            for col in range(c0, c1 + 1, step):
                easting = self.origin_e + (col + 0.5) * self.res
                if not _point_in_polygon(easting, northing, utm):
                    continue
                total += 1
                value = self.diff[row, col]
                if math.isfinite(value):
                    inside.append(float(value))
        if total == 0 or len(inside) < 10 or len(inside) / total < 0.30:
            return None
        height = float(np.percentile(np.array(inside), percentile))
        if height < 2.5:
            return None  # LiDAR não viu prédio aqui; manter estimativa
        return round(min(60.0, height), 1)


def _point_in_polygon(x: float, y: float, polygon: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(polygon)
    for i in range(n):
        x1, y1 = polygon[i]
        x2, y2 = polygon[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            x_cross = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < x_cross:
                inside = not inside
    return inside

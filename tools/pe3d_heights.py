#!/usr/bin/env python3
"""Alturas reais e terreno a partir do LiDAR do PE3D (mosaico de folhas).

Fonte: Pernambuco Tridimensional (PE3D) / APAC — Governo de Pernambuco.
Produtos: MDE (superfície) e MDT (terreno), raster GeoTIFF de 1 m,
UTM 25S/SIRGAS2000, nodata = -9999.

- Altura do prédio = percentil alto de (MDE - MDT) amostrado dentro da
  planta (footprint) do OpenStreetMap.
- Terreno = mediana do MDT numa janela ao redor do ponto (bare-earth
  LiDAR; a mediana evita muros/degraus pontuais na grade do jogo).

Os rasters ficam em data/raw/pe3d/ (gitignored; não são redistribuídos
no repositório): zips do portal na raiz e GeoTIFFs extraídos em
mde/ e mdt/. Para reproduzir, baixe MDE+MDT das quadrículas no portal
pe3d.pe.gov.br (cadastro gratuito) e deixe os .zip em data/raw/pe3d/
— a extração é automática. Inventário local: data/raw/pe3d/INVENTARIO.md;
resumo versionável em docs/FONTES_DE_DADOS.md.

O mosaico é preguiçoso: só as folhas que intersectam a consulta são
carregadas (cache LRU pequeno), então o acervo pode crescer para a
cidade/estado inteiro sem estourar a memória do build.

Coordenadas: conversão lat/lon -> UTM 25S implementada aqui (Transversa
de Mercator, elipsoide GRS80/SIRGAS2000) para não exigir pyproj.
"""
from __future__ import annotations

import math
import zipfile
from collections import OrderedDict
from dataclasses import dataclass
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


@dataclass
class Sheet:
    code: str
    mde_path: Path
    mdt_path: Path
    e_min: float
    n_max: float  # canto NW (tiepoint)
    res: float
    width: int
    height: int

    @property
    def e_max(self) -> float:
        return self.e_min + self.width * self.res

    @property
    def n_min(self) -> float:
        return self.n_max - self.height * self.res

    def contains(self, easting: float, northing: float) -> bool:
        return (self.e_min <= easting < self.e_max
                and self.n_min < northing <= self.n_max)

    def intersects(self, e0: float, n0: float, e1: float, n1: float) -> bool:
        return not (e1 < self.e_min or e0 >= self.e_max
                    or n1 <= self.n_min or n0 > self.n_max)


class Pe3dHeights:
    """Mosaico MDE/MDT do PE3D: alturas de prédio e terreno, sob demanda."""

    def __init__(self, pe3d_dir: Path = PE3D_DIR) -> None:
        import numpy as np
        from PIL import Image

        self._np = np
        self._Image = Image
        self.dir = pe3d_dir
        self._extract_zips(pe3d_dir)
        self.sheets: list[Sheet] = self._discover(pe3d_dir)
        if not self.sheets:
            raise FileNotFoundError(
                f"Rasters PE3D não encontrados em {pe3d_dir} "
                "(esperado mde/*.tif + mdt/*.tif, ou os .zip do portal)"
            )
        self._diff_cache: OrderedDict[str, object] = OrderedDict()
        self._mdt_cache: OrderedDict[str, object] = OrderedDict()
        self._cache_limit = 4

    # ------------------------------------------------------------ acervo
    @staticmethod
    def _extract_zips(pe3d_dir: Path) -> None:
        for zpath in sorted(pe3d_dir.glob("*.zip")):
            with zipfile.ZipFile(zpath) as zf:
                for name in zf.namelist():
                    if not name.lower().endswith((".tif", ".tfw")):
                        continue
                    prefix = Path(name).name.split("-", 1)[0].lower()
                    if prefix not in {"mde", "mdt"}:
                        continue
                    target = pe3d_dir / prefix / Path(name).name
                    if (not target.exists()
                            or target.stat().st_size != zf.getinfo(name).file_size):
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(zf.read(name))

    def _discover(self, pe3d_dir: Path) -> list[Sheet]:
        sheets = []
        for mde_path in sorted((pe3d_dir / "mde").glob("*.tif")):
            code = mde_path.stem.split("-", 1)[1]
            mdt_path = pe3d_dir / "mdt" / f"MDT-{code}.tif"
            if not mdt_path.exists():
                continue
            image = self._Image.open(mde_path)
            tie = image.tag_v2.get(33922)
            scale = image.tag_v2.get(33550)
            if not tie or not scale:
                continue
            sheets.append(Sheet(
                code=code, mde_path=mde_path, mdt_path=mdt_path,
                e_min=float(tie[3]), n_max=float(tie[4]),
                res=float(scale[0]), width=image.size[0],
                height=image.size[1],
            ))
        return sheets

    @property
    def sheet(self) -> str:
        """Compat: código único ou contagem (meta antiga do build)."""
        if len(self.sheets) == 1:
            return self.sheets[0].code
        return f"{len(self.sheets)} folhas"

    @property
    def sheet_codes(self) -> list[str]:
        return [s.code for s in self.sheets]

    def coverage(self) -> tuple[float, float, float, float]:
        return (min(s.e_min for s in self.sheets),
                min(s.n_min for s in self.sheets),
                max(s.e_max for s in self.sheets),
                max(s.n_max for s in self.sheets))

    def _load_array(self, path: Path):
        np = self._np
        arr = np.array(self._Image.open(path)).astype("float32")
        arr[arr <= -9000] = np.nan  # nodata do PE3D
        return arr

    def _cached(self, cache: OrderedDict, code: str, loader):
        if code in cache:
            cache.move_to_end(code)
            return cache[code]
        value = loader()
        cache[code] = value
        while len(cache) > self._cache_limit:
            cache.popitem(last=False)
        return value

    def _diff(self, sheet: Sheet):
        def load():
            return self._load_array(sheet.mde_path) - self._load_array(sheet.mdt_path)
        return self._cached(self._diff_cache, sheet.code, load)

    def _mdt(self, sheet: Sheet):
        return self._cached(self._mdt_cache, sheet.code,
                            lambda: self._load_array(sheet.mdt_path))

    def _overlapping(self, e0, n0, e1, n1) -> list[Sheet]:
        return [s for s in self.sheets if s.intersects(e0, n0, e1, n1)]

    # ------------------------------------------------------------- altura
    def height_for_polygon(
        self,
        polygon_latlon: list[tuple[float, float]],
        percentile: float = 90.0,
    ) -> float | None:
        """Altura real (m) do footprint, ou None sem cobertura válida.

        Amostra a grade de 1 m dentro do polígono (teto de ~4000 pontos),
        no mosaico de folhas; exige >=10 amostras válidas e cobertura
        >=30% dos pontos do footprint; devolve o percentil pedido de
        (MDE-MDT), limitado a [2.5, 60] m. Percentil alto (não máximo)
        evita copa de árvore e ruído de borda; igrejas usam percentil
        maior para captar a torre.
        """
        np = self._np
        utm = [latlon_to_utm25s(lat, lon) for lat, lon in polygon_latlon]
        es = [p[0] for p in utm]
        ns = [p[1] for p in utm]
        e0, e1, n0, n1 = min(es), max(es), min(ns), max(ns)
        sheets = self._overlapping(e0, n0, e1, n1)
        if not sheets:
            return None
        step = max(1, int(math.sqrt(max(1.0, (e1 - e0) * (n1 - n0)) / 4000)))
        cols = np.arange(math.floor(e0) + 0.5, e1, step)
        rows = np.arange(math.floor(n0) + 0.5, n1, step)
        if len(cols) == 0 or len(rows) == 0:
            return None
        xs, ys = np.meshgrid(cols, rows)
        inside = np.zeros(xs.shape, dtype=bool)
        for i in range(len(utm)):
            x1, y1 = utm[i]
            x2, y2 = utm[(i + 1) % len(utm)]
            if y1 == y2:
                continue
            crosses = ((y1 > ys) != (y2 > ys)) & (
                xs < x1 + (ys - y1) * (x2 - x1) / (y2 - y1))
            inside ^= crosses
        total = int(inside.sum())
        if total == 0:
            return None
        taken = np.zeros(xs.shape, dtype=bool)
        values: list[float] = []
        for sheet in sheets:
            mask = (inside & ~taken
                    & (xs >= sheet.e_min) & (xs < sheet.e_max)
                    & (ys > sheet.n_min) & (ys <= sheet.n_max))
            if not mask.any():
                continue
            diff = self._diff(sheet)
            col_idx = ((xs[mask] - sheet.e_min) / sheet.res).astype(int)
            row_idx = ((sheet.n_max - ys[mask]) / sheet.res).astype(int)
            col_idx = np.clip(col_idx, 0, sheet.width - 1)
            row_idx = np.clip(row_idx, 0, sheet.height - 1)
            sampled = diff[row_idx, col_idx]
            finite = np.isfinite(sampled)
            values.extend(float(v) for v in sampled[finite])
            taken |= mask
        if len(values) < 10 or len(values) / total < 0.30:
            return None
        height = float(np.percentile(np.array(values), percentile))
        if height < 2.5:
            return None  # LiDAR não viu prédio aqui; manter estimativa
        return round(min(60.0, height), 1)

    # ------------------------------------------------------------ terreno
    def terrain_height(self, lat: float, lon: float,
                       radius_m: float = 7.0) -> float | None:
        """Altitude do terreno (MDT) no ponto, mediana numa janela.

        None fora da cobertura ou onde o MDT é nodata (mar). A janela
        (raio ~7 m, metade do espaçamento da grade do jogo) evita que
        um muro/degrau de 1 m vire pico na grade de ~14 m.
        """
        np = self._np
        easting, northing = latlon_to_utm25s(lat, lon)
        for sheet in self._overlapping(easting - radius_m, northing - radius_m,
                                       easting + radius_m, northing + radius_m):
            if not sheet.contains(easting, northing):
                continue
            mdt = self._mdt(sheet)
            c = int((easting - sheet.e_min) / sheet.res)
            r = int((sheet.n_max - northing) / sheet.res)
            rad = max(0, int(radius_m / sheet.res))
            window = mdt[max(0, r - rad):r + rad + 1,
                         max(0, c - rad):c + rad + 1]
            finite = window[np.isfinite(window)]
            if len(finite) >= 10:
                return float(np.median(finite))
        return None

"""
Official "divisions administratives" files: read them and merge them into the bundled commune rows.

A downloaded file covers one wilaya and lists, per commune: ``code_commune``,
``name_fr``, ``name_ar``, ``wilaya_code``, ``daira``, ``postal_code`` and the
boundary as WKT (``geometry_wkt``). ``import_geo_divisions`` turns it into a
compact file in ``apps/geo/data/divisions/`` (no boundary, only its centre
point), and ``seed_geo`` lays those files over ``communes.json``.

Communes are matched by wilaya and by a spelling-tolerant key of the French
name (accents, case, spaces and hyphens ignored), so "Oued  Djer" and
"Oued Djer", or "Mouzaia" and "Mouzaïa", are the same commune.
"""

import json
import re
import unicodedata
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

DIVISIONS_DIR = Path(__file__).resolve().parent / "data" / "divisions"

_RING_RE = re.compile(r"\(([^()]+)\)")
_SIX_PLACES = Decimal("0.000001")


def name_key(name: str) -> str:
    """Spelling-tolerant key of a place name: no accents, lower case, letters and digits only."""
    text = unicodedata.normalize("NFKD", name or "")
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _ring_centroid(points: list[tuple[float, float]]) -> tuple[float, float, float]:
    """Area-weighted centre ``(lon, lat, |area|)`` of one closed ring (shoelace formula)."""
    area2 = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1]):
        cross = x0 * y1 - x1 * y0
        area2 += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area2) < 1e-12:  # degenerate ring: plain average of the points
        n = len(points)
        return sum(p[0] for p in points) / n, sum(p[1] for p in points) / n, 0.0
    return cx / (3 * area2), cy / (3 * area2), abs(area2) / 2


def wkt_centre(wkt: str) -> tuple[Decimal, Decimal] | None:
    """
    ``(latitude, longitude)`` of the centre of a POLYGON or MULTIPOLYGON, 6 decimals.

    The largest ring is the main outline (holes and small islands are smaller),
    so its centre is used. ``None`` when the text has no usable ring.
    """
    best = None
    for ring in _RING_RE.findall(wkt or ""):
        points = []
        for pair in ring.split(","):
            parts = pair.split()
            if len(parts) >= 2:
                points.append((float(parts[0]), float(parts[1])))
        if len(points) < 3:
            continue
        lon, lat, area = _ring_centroid(points)
        if best is None or area > best[2]:
            best = (lon, lat, area)
    if best is None:
        return None
    lon, lat, _ = best
    return (
        Decimal(str(lat)).quantize(_SIX_PLACES, rounding=ROUND_HALF_UP),
        Decimal(str(lon)).quantize(_SIX_PLACES, rounding=ROUND_HALF_UP),
    )


def compact_rows(raw_rows: list[dict]) -> list[dict]:
    """Downloaded rows -> compact rows (the shape stored in ``data/divisions/``), sorted by commune code."""
    rows = []
    for raw in raw_rows:
        row = {
            "code": int(raw["code_commune"]),
            "wilaya_code": int(raw["wilaya_code"]),
            "name_fr": " ".join(str(raw["name_fr"]).split()),
            "name_ar": " ".join(str(raw.get("name_ar") or "").split()),
            "postal_code": str(raw.get("postal_code") or "").strip(),
            "daira_fr": " ".join(str(raw.get("daira") or "").split()),
        }
        centre = wkt_centre(raw.get("geometry_wkt", ""))
        if centre:
            row["latitude"], row["longitude"] = str(centre[0]), str(centre[1])
        rows.append(row)
    return sorted(rows, key=lambda r: r["code"])


def load_division_files(directory: Path = DIVISIONS_DIR) -> list[dict]:
    """Every compact row of every ``*.json`` file in ``directory`` (empty when there is none)."""
    if not directory.is_dir():
        return []
    rows: list[dict] = []
    for path in sorted(directory.glob("*.json")):
        with open(path, encoding="utf-8") as handle:
            rows.extend(json.load(handle))
    return rows


def merge_divisions(base_rows: list[dict], division_rows: list[dict]) -> list[dict]:
    """
    ``communes.json`` rows with the newer division rows laid over them.

    A matching base row takes the newer French and Arabic names, postal code,
    daira name, official code and centre point; its English name and Arabic
    daira name stay (the division files do not have them). A division row
    with no match is added as a new commune. Rows are copied, never changed in place.
    """
    merged = [dict(row) for row in base_rows]
    index = {(int(r["wilaya_code"]), name_key(r["name_fr"])): r for r in merged}
    # Arabic daira names known in the base data, to keep them when only the French spelling changes.
    daira_ar = {
        (int(r["wilaya_code"]), name_key(r.get("daira_fr", ""))): r.get("daira_ar", "")
        for r in base_rows if r.get("daira_fr") and r.get("daira_ar")
    }
    for div in division_rows:
        key = (int(div["wilaya_code"]), name_key(div["name_fr"]))
        row = index.get(key)
        if row is None:
            row = {"wilaya_code": int(div["wilaya_code"]), "name_en": div["name_fr"]}
            merged.append(row)
            index[key] = row
        row["name_fr"] = div["name_fr"]
        if div.get("name_ar"):
            row["name_ar"] = div["name_ar"]
        if div.get("postal_code"):
            row["postal_code"] = div["postal_code"]
        if div.get("daira_fr"):
            # Same daira under the new spelling keeps its Arabic name; a known other daira takes its own;
            # an unknown one keeps the row's (most often the same daira spelled differently, e.g. "El" dropped).
            known = daira_ar.get((key[0], name_key(div["daira_fr"])))
            if known:
                row["daira_ar"] = known
            row["daira_fr"] = div["daira_fr"]
        row["code"] = div["code"]
        if div.get("latitude") and div.get("longitude"):
            row["latitude"], row["longitude"] = div["latitude"], div["longitude"]
    return merged

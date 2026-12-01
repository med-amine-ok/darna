"""Read-only queries of the geo app (BR-SRC-02). Nothing here writes."""

import math
import unicodedata
from decimal import Decimal

from django.db.models import Q, QuerySet

from .models import Commune, Wilaya

# Mean radius of the Earth, used by the "near me" search.
EARTH_RADIUS_KM = 6371.0

# Hard cap of the commune autocomplete, whatever the client asks for.
AUTOCOMPLETE_MAX = 20
# Fewer characters than this would match half of the country.
AUTOCOMPLETE_MIN_CHARS = 2


def list_wilayas() -> QuerySet[Wilaya]:
    """Every wilaya, ordered by its official code."""
    return Wilaya.objects.all()


def get_wilaya(code: int) -> Wilaya | None:
    """The wilaya with this code, or ``None``."""
    return Wilaya.objects.filter(code=code).first()


def communes_of_wilaya(wilaya: Wilaya) -> QuerySet[Commune]:
    """Communes of one wilaya, ordered by French name."""
    return Commune.objects.filter(wilaya=wilaya).select_related("wilaya").order_by("name_fr")


def search_communes(query: str, *, wilaya_code: int | None = None, limit: int = 10) -> list[Commune]:
    """
    Autocomplete: communes whose French, Arabic or English name contains ``query``.

    Names that start with the text come first, so typing "Or" shows "Oran"
    before "Bordj". A query shorter than two characters returns nothing. At
    most ``AUTOCOMPLETE_MAX`` rows are returned.
    """
    query = (query or "").strip()
    if len(query) < AUTOCOMPLETE_MIN_CHARS:
        return []
    limit = max(1, min(limit, AUTOCOMPLETE_MAX))

    # The reference names are stored without accents ("Bejaia", "Setif"), so
    # "Béjaïa" typed with accents is also searched without them.
    variants = {query, strip_accents(query)}
    contains, prefix = Q(), Q()
    for text in variants:
        contains |= Q(name_fr__icontains=text) | Q(name_ar__icontains=text) | Q(name_en__icontains=text)
        prefix |= Q(name_fr__istartswith=text) | Q(name_ar__istartswith=text) | Q(name_en__istartswith=text)
    matches = Commune.objects.select_related("wilaya").filter(contains)
    if wilaya_code is not None:
        matches = matches.filter(wilaya_id=wilaya_code)

    found = list(matches.filter(prefix).order_by("name_fr", "wilaya_id")[:limit])
    if len(found) < limit:
        # Fill what is left with names that only contain the text.
        found += list(matches.exclude(prefix).order_by("name_fr", "wilaya_id")[: limit - len(found)])
    return found


def strip_accents(text: str) -> str:
    """``Béjaïa`` -> ``Bejaia``: Latin accents removed, Arabic letters kept as they are."""
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in decomposed if not ("̀" <= ch <= "ͯ"))


def distance_km(lat1, lng1, lat2, lng2) -> float:
    """Great circle (haversine) distance between two points, in kilometres."""
    p1, p2 = math.radians(float(lat1)), math.radians(float(lat2))
    d_lat = p2 - p1
    d_lng = math.radians(float(lng2) - float(lng1))
    h = math.sin(d_lat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(d_lng / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(h)))


def bounding_box(lat, lng, radius_km) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    """
    ``(min_lat, max_lat, min_lng, max_lng)`` of a square around a point, wide enough to hold the circle.

    A cheap SQL pre-filter for the "near me" search; :func:`distance_km`
    then keeps the points that are really inside the circle.
    """
    lat_f, radius = float(lat), float(radius_km)
    d_lat = math.degrees(radius / EARTH_RADIUS_KM)
    cos_lat = max(math.cos(math.radians(lat_f)), 0.01)
    d_lng = min(math.degrees(radius / (EARTH_RADIUS_KM * cos_lat)), 180.0)
    q = Decimal("0.000001")
    return (
        Decimal(lat_f - d_lat).quantize(q), Decimal(lat_f + d_lat).quantize(q),
        Decimal(float(lng) - d_lng).quantize(q), Decimal(float(lng) + d_lng).quantize(q),
    )

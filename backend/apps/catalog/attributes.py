"""
Per-vertical search attributes of listings and trips (``Listing.attributes``, ``Trip.attributes``).

Facts that only one vertical has and that the search filters need, kept in
one JSON object instead of a column per fact. This file is the single list of
allowed keys and values: the write serializers validate with it, the search
selectors filter on it, and ``frontend/components/search/searchFacets.ts``
mirrors the same ids.

- home: ``smoking_allowed`` (bool);
- hotel and hostel: ``board`` (meal plan);
- experience: ``private`` (private sessions only), ``wheelchair_accessible`` (bool);
- vehicle: ``vehicle_class``, ``driver`` (with, without or both), ``delivery`` (bool);
- trip: ``transport_included``, ``accommodation_included``, ``meals_included`` (bool),
  ``difficulty``.
"""

from apps.core.errors import DomainError

BOARD_TYPES = ("room_only", "breakfast", "half_board", "full_board", "all_inclusive")
VEHICLE_CLASSES = ("economy", "compact", "sedan", "suv", "4x4", "van", "minibus", "luxury")
DRIVER_OPTIONS = ("without", "with", "both")
DIFFICULTIES = ("easy", "moderate", "challenging")

# Vehicle property types that already say the class (seed_data.PROPERTY_TYPES), used when
# the host did not pick a class: a "4x4" property type is found by the 4x4 filter.
VEHICLE_CLASS_BY_PROPERTY_TYPE = {"suv_4x4": "4x4", "van": "van"}

# key -> allowed values (a tuple) or ``bool``.
_STAY_HOME = {"smoking_allowed": bool}
_STAY_HOTEL = {"board": BOARD_TYPES}
LISTING_ATTRIBUTES: dict[str, dict] = {
    "home": _STAY_HOME,
    "hotel": _STAY_HOTEL,
    "hostel": _STAY_HOTEL,
    "experience": {"private": bool, "wheelchair_accessible": bool},
    "vehicle": {"vehicle_class": VEHICLE_CLASSES, "driver": DRIVER_OPTIONS, "delivery": bool},
}
TRIP_ATTRIBUTES: dict = {
    "transport_included": bool,
    "accommodation_included": bool,
    "meals_included": bool,
    "difficulty": DIFFICULTIES,
}


def _clean(schema: dict, value, field: str) -> dict:
    """Check ``value`` against ``schema``; unknown keys or values answer 400 ``invalid``."""
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise DomainError("Invalid attributes.", code="invalid", errors={field: ["Must be an object."]})
    clean: dict = {}
    for key, raw in value.items():
        rule = schema.get(key)
        if rule is None:
            raise DomainError("Invalid attributes.", code="invalid", errors={field: [f"Unknown key: {key}."]})
        if raw is None:
            continue
        if rule is bool:
            if not isinstance(raw, bool):
                raise DomainError("Invalid attributes.", code="invalid", errors={field: [f"{key} must be true or false."]})
        elif raw not in rule:
            raise DomainError("Invalid attributes.", code="invalid",
                              errors={field: [f"{key} must be one of: {', '.join(rule)}."]})
        clean[key] = raw
    return clean


def clean_listing_attributes(vertical: str, value) -> dict:
    """Validated ``Listing.attributes`` for a listing of ``vertical``."""
    return _clean(LISTING_ATTRIBUTES.get(vertical, {}), value, "attributes")


def clean_trip_attributes(value) -> dict:
    """Validated ``Trip.attributes``."""
    return _clean(TRIP_ATTRIBUTES, value, "attributes")

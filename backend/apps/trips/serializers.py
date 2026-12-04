"""Input and output shapes of the trips API."""

from rest_framework import serializers

from apps.catalog import workflow
from apps.catalog.attributes import clean_trip_attributes
from apps.catalog.serializers import _locale, commune_ref, host_public_card, policy_dict
from apps.catalog.services import current_policy
from apps.catalog.states import ListingStatus
from apps.catalog.types import TripType
from apps.core.money import money_dict
from apps.geo.models import Commune

from . import selectors, services
from .models import DepartureStatus, Trip, TripDeparture, TripItineraryDay, TripPhoto


class DepartureSerializer(serializers.ModelSerializer):
    """Public shape of a departure: dates, seats left, price per person."""

    seats_left = serializers.IntegerField(read_only=True)
    price_per_person = serializers.SerializerMethodField()

    class Meta:
        """Which model and fields this serializer uses."""

        model = TripDeparture
        fields = ("id", "starts_on", "ends_on", "seats_total", "seats_left", "price_per_person", "status")

    def get_price_per_person(self, obj) -> dict:
        """Departure price, or the trip price."""
        return money_dict(services.departure_price_minor(obj), obj.trip.currency)


class HostDepartureSerializer(DepartureSerializer):
    """Host shape of a departure: adds the held and booked counters."""

    class Meta(DepartureSerializer.Meta):
        """Which model and fields this serializer uses."""

        fields = DepartureSerializer.Meta.fields + ("seats_held", "seats_booked", "price_per_person_minor")


class DepartureWriteSerializer(serializers.Serializer):
    """Body to create or change a departure."""

    starts_on = serializers.DateField()
    ends_on = serializers.DateField()
    seats_total = serializers.IntegerField(min_value=1, max_value=1000)
    price_per_person_minor = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    status = serializers.ChoiceField(choices=[DepartureStatus.SCHEDULED, DepartureStatus.GUARANTEED], required=False)


class ItineraryDaySerializer(serializers.ModelSerializer):
    """One day of the programme."""

    class Meta:
        """Which model and fields this serializer uses."""

        model = TripItineraryDay
        fields = ("day_number", "title", "description", "overnight_commune")


class ItineraryDayWriteSerializer(serializers.Serializer):
    """``ItineraryDay`` sent in ``TripWrite.itinerary``: one day of the programme."""

    day_number = serializers.IntegerField(min_value=1)
    title = serializers.CharField(max_length=120)
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    overnight_commune_id = serializers.IntegerField(required=False, allow_null=True)

    def validate(self, attrs: dict) -> dict:
        """Empty description instead of null; the commune must exist."""
        if attrs.get("description") is None:
            attrs["description"] = ""
        commune_id = attrs.get("overnight_commune_id")
        if commune_id is not None and not Commune.objects.filter(id=commune_id).exists():
            raise serializers.ValidationError({"overnight_commune_id": ["Unknown commune."]})
        return attrs


class TripPhotoSerializer(serializers.ModelSerializer):
    """A trip photo."""

    class Meta:
        """Which model and fields this serializer uses."""

        model = TripPhoto
        fields = ("id", "media_id", "url", "caption", "sort_order", "is_cover")
        read_only_fields = ("media_id",)


class TripPhotoWriteSerializer(serializers.Serializer):
    """Body of ``POST /host/trips/{id}/photos``: an uploaded photo (``media_id``) or a link (``url``)."""

    media_id = serializers.UUIDField(required=False, allow_null=True)
    url = serializers.RegexField(r"^https?://\S+$", max_length=500, required=False, allow_blank=True)
    caption = serializers.CharField(required=False, allow_blank=True, max_length=160, default="")
    is_cover = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        """Exactly one of ``media_id`` and ``url``."""
        if bool(attrs.get("media_id")) == bool(attrs.get("url")):
            raise serializers.ValidationError({"media_id": ["Send either media_id or url."]})
        return attrs


class TripCardSerializer(serializers.ModelSerializer):
    """A trip in search results."""

    price_per_person = serializers.SerializerMethodField()
    start_commune = serializers.SerializerMethodField()
    cover_photo = serializers.SerializerMethodField()
    agency = serializers.SerializerMethodField()
    next_departure = serializers.SerializerMethodField()
    rating_avg = serializers.SerializerMethodField()

    class Meta:
        """Which model and fields this serializer uses."""

        model = Trip
        fields = ("id", "reference", "slug", "trip_type", "title", "duration_days", "group_min", "group_max",
                  "price_per_person", "start_commune", "cover_photo", "agency", "next_departure", "rating_avg",
                  "review_count", "attributes", "search_facts")

    search_facts = serializers.SerializerMethodField()

    def get_search_facts(self, obj) -> dict:
        """What the website's trip filters count on: upcoming departure days and a licensed agency."""
        upcoming = selectors.upcoming_departures(obj)
        days = sorted({d.starts_on.isoformat() for d in upcoming})
        org = obj.host_account.organization if obj.host_account.organization_id else None
        return {"departure_dates": days, "licensed_agency": bool(org and org.tourism_licence_number)}

    def get_price_per_person(self, obj) -> dict:
        """Trip price per person."""
        return money_dict(obj.price_per_person_minor, obj.currency)

    def get_start_commune(self, obj) -> dict | None:
        """Where the trip starts."""
        return commune_ref(obj.start_commune, _locale(self))

    def get_cover_photo(self, obj) -> dict | None:
        """Cover photo, else the first one."""
        photos = sorted(obj.photos.all(), key=lambda p: (not p.is_cover, p.sort_order))
        return {"url": photos[0].url, "caption": photos[0].caption} if photos else None

    def get_agency(self, obj) -> dict:
        """Public card of the agency."""
        return host_public_card(obj.host_account)

    def get_next_departure(self, obj) -> dict | None:
        """The soonest open departure."""
        upcoming = selectors.upcoming_departures(obj)
        first = (upcoming[0] if upcoming else None) if isinstance(upcoming, list) else upcoming.first()
        return DepartureSerializer(first).data if first else None

    def get_rating_avg(self, obj) -> float | None:
        """Average rating as a number."""
        return float(obj.rating_avg) if obj.rating_avg is not None else None


class TripDetailSerializer(TripCardSerializer):
    """Public trip page: itinerary, upcoming departures with seats left, policy, agency card."""

    itinerary = ItineraryDaySerializer(many=True, read_only=True)
    departures = serializers.SerializerMethodField()
    photos = TripPhotoSerializer(many=True, read_only=True)
    cancellation_policy = serializers.SerializerMethodField()
    instant_bookable = serializers.SerializerMethodField()
    meeting_point = serializers.SerializerMethodField()
    departure_time = serializers.TimeField(format="%H:%M", read_only=True)
    return_time = serializers.TimeField(format="%H:%M", read_only=True)

    class Meta(TripCardSerializer.Meta):
        """Which model and fields this serializer uses."""

        fields = TripCardSerializer.Meta.fields + (
            "description", "source_language", "inclusions", "exclusions", "meeting_point_text", "meeting_point",
            "departure_time", "return_time", "itinerary", "departures", "photos", "cancellation_policy",
            "instant_bookable",
        )

    def get_meeting_point(self, obj) -> dict | None:
        """Map pin of the departure point (public: travellers must find the group)."""
        if obj.meeting_point_latitude is None or obj.meeting_point_longitude is None:
            return None
        return {"lat": float(obj.meeting_point_latitude), "lng": float(obj.meeting_point_longitude)}

    def get_departures(self, obj) -> list[dict]:
        """Upcoming open departures."""
        return DepartureSerializer(selectors.upcoming_departures(obj), many=True).data

    def get_cancellation_policy(self, obj) -> dict | None:
        """Policy and refund windows (BR-CAN-01)."""
        return policy_dict(obj.cancellation_policy)

    def get_instant_bookable(self, obj) -> bool:
        """True when bookings are confirmed without the agency's answer."""
        return obj.effective_approval_mode == "instant"


class HostTripSerializer(TripDetailSerializer):
    """A trip as its agency sees it: every departure, status, moderation note and allowed status changes."""

    allowed_status_changes = serializers.SerializerMethodField()

    class Meta(TripDetailSerializer.Meta):
        """Which model and fields this serializer uses."""

        fields = TripDetailSerializer.Meta.fields + (
            "status", "moderation_note", "price_per_person_minor", "meeting_point_latitude", "meeting_point_longitude",
            "approval_mode", "allowed_status_changes", "submitted_at", "published_at", "created_at", "updated_at",
            "submission_problems",
        )

    submission_problems = serializers.SerializerMethodField()

    def get_allowed_status_changes(self, obj) -> list[str]:
        """Statuses the agency may ask for now (table 4a, BR-LST-03)."""
        return workflow.host_targets(obj)

    def get_submission_problems(self, obj) -> dict:
        """What is still missing before the agency can confirm and submit (empty = ready)."""
        if obj.status not in (ListingStatus.DRAFT, ListingStatus.CHANGES_REQUESTED):
            return {}
        return services.submission_problems(obj)

    def get_departures(self, obj) -> list[dict]:
        """All departures, past and cancelled included."""
        return HostDepartureSerializer(obj.departures.all(), many=True).data


class AdminTripSerializer(HostTripSerializer):
    """A trip in the admin console, with deletion data."""

    class Meta(HostTripSerializer.Meta):
        """Which model and fields this serializer uses."""

        fields = HostTripSerializer.Meta.fields + ("deleted_at", "status_before_delete")


class TripWriteSerializer(serializers.Serializer):
    """
    Body of ``POST /host/trips`` and ``PATCH /host/trips/{id}``. ``cancellation_policy`` is a code;
    ``itinerary`` (optional) replaces the whole programme (it replaces ``PUT /host/trips/{id}/itinerary``).
    """

    trip_type = serializers.ChoiceField(choices=TripType.choices, required=False, allow_null=True)
    title = serializers.CharField(max_length=140)
    description = serializers.CharField(required=False, allow_blank=True)
    source_language = serializers.ChoiceField(choices=["en", "fr", "ar"], required=False)
    duration_days = serializers.IntegerField(min_value=1, max_value=60)
    group_min = serializers.IntegerField(required=False, min_value=1)
    group_max = serializers.IntegerField(min_value=1, max_value=1000)
    price_per_person_minor = serializers.IntegerField(min_value=1)
    inclusions = serializers.ListField(child=serializers.CharField(max_length=200), required=False)
    exclusions = serializers.ListField(child=serializers.CharField(max_length=200), required=False)
    start_commune = serializers.PrimaryKeyRelatedField(queryset=Commune.objects.all(), required=False, allow_null=True)
    meeting_point_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True,
                                                      min_value=-90, max_value=90)
    meeting_point_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True,
                                                       min_value=-180, max_value=180)
    meeting_point_text = serializers.CharField(required=False, allow_blank=True, max_length=255)
    departure_time = serializers.TimeField(required=False, allow_null=True)
    return_time = serializers.TimeField(required=False, allow_null=True)
    cancellation_policy = serializers.CharField(required=False, max_length=20)
    approval_mode = serializers.ChoiceField(choices=["instant", "request"], required=False, allow_null=True)
    itinerary = ItineraryDayWriteSerializer(many=True, required=False)
    # Search facts: transport, accommodation, meals included, difficulty (catalog/attributes.py).
    attributes = serializers.JSONField(required=False)

    def validate_cancellation_policy(self, value: str):
        """Policy code to the current policy row."""
        return current_policy(value)

    def validate_attributes(self, value) -> dict:
        """Only the known keys and values (400 ``invalid`` otherwise)."""
        return clean_trip_attributes(value)

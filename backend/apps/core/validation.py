"""
Shared input checks (security audit, 2026-12-11, point 6).

Two rules every endpoint can rely on:

- ``ObjectJSONParser`` (the default parser in settings.REST_FRAMEWORK): a JSON
  body must be an object. A list or a single value (``[1, 2]``, ``"x"``) is
  refused with a clear 400 instead of reaching the view, where code like
  ``request.data.get(...)`` would crash with a server error.
- ``StrictFieldsMixin`` on a write serializer: a field the form does not know
  is refused with a 400 instead of being quietly ignored. Used on the
  sign-in, second factor, staff, money and payout forms, where a typo or a
  probing field should never pass silently.
"""

from collections.abc import Mapping

from rest_framework import serializers
from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser

NOT_AN_OBJECT = "Send the data as a JSON object, for example {\"name\": \"value\"}."
UNKNOWN_FIELD = "This field is not allowed here."


class ObjectJSONParser(JSONParser):
    """JSONParser that accepts only a JSON object at the top level."""

    def parse(self, stream, media_type=None, parser_context=None):
        try:
            data = super().parse(stream, media_type, parser_context)
        except RecursionError as exc:
            # Thousands of nested brackets exhaust Python's JSON reader: refuse instead of a 500 (audit point 20).
            raise ParseError("The JSON is nested too deeply.") from exc
        if not isinstance(data, Mapping):
            raise ParseError(NOT_AN_OBJECT)
        return data


class StrictFieldsMixin:
    """Refuse fields the serializer does not declare (read-only fields count as unknown on input)."""

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            unknown = sorted(str(key) for key in data if key not in writable)
            if unknown:
                raise serializers.ValidationError({key[:60]: [UNKNOWN_FIELD] for key in unknown[:20]})
        return super().to_internal_value(data)

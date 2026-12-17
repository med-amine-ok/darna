"""
``python manage.py seed_geo``: load the Algerian wilayas, dairas and communes.

The data comes from two JSON files bundled in ``apps/geo/data/`` (their
origin and licence are written in ``apps/geo/data/SOURCE.md``), with the
newer official files of ``apps/geo/data/divisions/`` laid over them (added
with ``import_geo_divisions``). The command
can be run as often as wanted: it updates existing rows and adds missing
ones, it never creates duplicates and never deletes anything (BR-SRC-02).
"""

import json
from datetime import date
from decimal import Decimal
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.geo.divisions import load_division_files, merge_divisions, name_key
from apps.geo.models import Commune, Daira, Wilaya

# Folder with wilayas.json and communes.json.
DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
# Written in the ``source`` column of every row loaded by this command.
SOURCE_NAME = "el-amin-dev/algeria-wilayas-communes"
# Written on communes updated from an official divisions file (apps/geo/data/divisions/).
DIVISIONS_SOURCE = "divisions-administratives"
# Publication date of the law that created the 69-wilaya map (Loi 26-06).
VALID_FROM = date(2026, 4, 5)
# Wilayas 1 to 58 already existed in the old 58-wilaya system.
LAST_LEGACY_CODE = 58


def load_json(name: str) -> list[dict]:
    """Read one bundled data file (UTF-8) and return its list of rows."""
    with open(DATA_DIR / name, encoding="utf-8") as handle:
        return json.load(handle)


class Command(BaseCommand):
    """Load or refresh the geography reference tables from the bundled files."""

    help = "Load wilayas, dairas and communes from apps/geo/data (safe to run again)."

    @transaction.atomic
    def handle(self, *args, **options):
        """
        Load everything in one transaction and print the counts.

        A failure in the middle leaves the tables exactly as they were.
        """
        wilayas_created = self._seed_wilayas(load_json("wilayas.json"))
        communes = merge_divisions(load_json("communes.json"), load_division_files())
        dairas_created, communes_created = self._seed_communes(communes)
        self.stdout.write(
            f"Wilayas: {Wilaya.objects.count()} ({wilayas_created} new). "
            f"Dairas: {Daira.objects.count()} ({dairas_created} new). "
            f"Communes: {Commune.objects.count()} ({communes_created} new)."
        )

    def _seed_wilayas(self, rows: list[dict]) -> int:
        """Create or update one ``Wilaya`` per row, keyed by its official code. Returns how many were new."""
        created_count = 0
        for row in rows:
            code = int(row["code"])
            _, created = Wilaya.objects.update_or_create(
                code=code,
                defaults={
                    "name_fr": row["name_fr"],
                    "name_ar": row["name_ar"],
                    "name_en": row["name_en"],
                    # The source does not say which old wilaya the 11 new ones (59 to 69)
                    # came from, so their legacy code stays empty instead of being guessed.
                    "legacy_code_58": code if code <= LAST_LEGACY_CODE else None,
                    "source": SOURCE_NAME,
                    "valid_from": VALID_FROM,
                },
            )
            created_count += created
        return created_count

    def _seed_communes(self, rows: list[dict]) -> tuple[int, int]:
        """
        Create or update dairas and communes. Returns ``(new dairas, new communes)``.

        A commune is recognised by its official code when it has one, else by
        its wilaya and a spelling-tolerant key of its French name
        (:func:`apps.geo.divisions.name_key`), so a corrected spelling updates
        the row instead of adding a second one. A daira is recognised the same
        way; when a daira's new name matches nothing but all its communes sit in
        one old daira that no other row names, that old daira is renamed.
        """
        dairas = {(d.wilaya_id, name_key(d.name_fr)): d for d in Daira.objects.all()}
        communes = {(c.wilaya_id, name_key(c.name_fr)): c for c in Commune.objects.all()}
        by_code = {c.official_code: c for c in communes.values() if c.official_code is not None}
        dairas_created = communes_created = 0

        def existing_commune(row: dict) -> Commune | None:
            """The stored commune for a data row: by official code first, then by wilaya and name key."""
            found = by_code.get(int(row["code"])) if row.get("code") else None
            return found or communes.get((int(row["wilaya_code"]), name_key(row["name_fr"])))

        # Daira names the rows use, per wilaya: an old daira still named by a row is never renamed.
        named = {(int(r["wilaya_code"]), name_key(r["daira_fr"])) for r in rows if r.get("daira_fr")}
        groups: dict[tuple[int, str], list[dict]] = {}
        for row in rows:
            if row.get("daira_fr"):
                groups.setdefault((int(row["wilaya_code"]), name_key(row["daira_fr"])), []).append(row)

        for key, group in groups.items():
            first = group[0]
            daira = dairas.get(key)
            if daira is None:
                current = {c.daira_id for c in map(existing_commune, group) if c is not None}
                old = next((d for d in dairas.values() if len(current) == 1 and d.pk in current), None)
                if old is not None and (old.wilaya_id, name_key(old.name_fr)) not in named:
                    dairas.pop((old.wilaya_id, name_key(old.name_fr)))
                    daira = old
                else:
                    daira = Daira(wilaya_id=key[0])
                    dairas_created += 1
                dairas[key] = daira
            daira.name_fr = first["daira_fr"]
            if first.get("daira_ar") or not daira.name_ar:
                daira.name_ar = first.get("daira_ar", "") or daira.name_ar
            daira.save()

        for row in rows:
            wilaya_code = int(row["wilaya_code"])
            values = {
                "name_fr": row["name_fr"],
                "daira": dairas.get((wilaya_code, name_key(row["daira_fr"]))) if row.get("daira_fr") else None,
                "name_ar": row.get("name_ar", ""),
                "name_en": row.get("name_en", ""),
                "postal_code": row.get("postal_code", ""),
                "source": SOURCE_NAME if not row.get("code") else DIVISIONS_SOURCE,
                "valid_from": VALID_FROM,
            }
            if row.get("code"):
                values["official_code"] = int(row["code"])
            if row.get("latitude") and row.get("longitude"):
                values["latitude"], values["longitude"] = Decimal(row["latitude"]), Decimal(row["longitude"])
            commune = existing_commune(row)
            if commune is None:
                commune = Commune.objects.create(wilaya_id=wilaya_code, **values)
                communes_created += 1
            else:
                communes.pop((commune.wilaya_id, name_key(commune.name_fr)), None)
                for name, value in values.items():
                    setattr(commune, name, value)
                commune.save(update_fields=list(values))
            communes[(wilaya_code, name_key(commune.name_fr))] = commune
            if commune.official_code is not None:
                by_code[commune.official_code] = commune
        return dairas_created, communes_created

"""
``python manage.py import_geo_divisions FILE [FILE ...]``: add official "divisions administratives" files.

Each downloaded file (one per wilaya, e.g. ``divisions-administratives-9.json``)
is checked, reduced to the fields we keep (names, daira, postal code, official
commune code and the centre point of the boundary) and saved as
``apps/geo/data/divisions/wilaya_NN.json``. The geography tables are then
refreshed with ``seed_geo``, so the newer data wins over ``communes.json``.
Commit the saved files so every environment gets the same data.
"""

import json
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.geo.divisions import DIVISIONS_DIR, compact_rows

REQUIRED_FIELDS = {"code_commune", "name_fr", "wilaya_code"}
MAX_WILAYA_CODE = 69


class Command(BaseCommand):
    """Save official division files into apps/geo/data/divisions and reload the geography tables."""

    help = "Import divisions-administratives JSON files (one per wilaya) and refresh the geography tables."

    def add_arguments(self, parser):
        """One or more downloaded files; ``--no-seed`` only saves them."""
        parser.add_argument("files", nargs="+", type=Path)
        parser.add_argument("--no-seed", action="store_true", help="Save the files without running seed_geo.")

    def handle(self, *args, **options):
        """Check every file first (nothing is written if one is wrong), then save them and run seed_geo."""
        prepared: dict[int, list[dict]] = {}
        for path in options["files"]:
            prepared.update(self._read(path))

        DIVISIONS_DIR.mkdir(parents=True, exist_ok=True)
        for wilaya_code, rows in sorted(prepared.items()):
            target = DIVISIONS_DIR / f"wilaya_{wilaya_code:02d}.json"
            with open(target, "w", encoding="utf-8", newline="\n") as handle:
                handle.write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]\n")
            self.stdout.write(f"Wilaya {wilaya_code:02d}: {len(rows)} communes saved to {target.name}.")

        if not options["no_seed"]:
            call_command("seed_geo", stdout=self.stdout)

    def _read(self, path: Path) -> dict[int, list[dict]]:
        """Rows of one downloaded file, grouped by wilaya. Raises ``CommandError`` on a malformed file."""
        try:
            with open(path, encoding="utf-8") as handle:
                raw = json.load(handle)
        except (OSError, ValueError) as exc:
            raise CommandError(f"{path}: cannot read JSON ({exc}).") from exc
        if not isinstance(raw, list) or not raw:
            raise CommandError(f"{path}: expected a non-empty list of communes.")
        for i, row in enumerate(raw):
            missing = REQUIRED_FIELDS - set(row) if isinstance(row, dict) else REQUIRED_FIELDS
            if missing:
                raise CommandError(f"{path}: row {i} lacks {', '.join(sorted(missing))}.")
            if not 1 <= int(row["wilaya_code"]) <= MAX_WILAYA_CODE:
                raise CommandError(f"{path}: row {i} has an unknown wilaya code {row['wilaya_code']}.")
        grouped: dict[int, list[dict]] = {}
        for row in compact_rows(raw):
            grouped.setdefault(row["wilaya_code"], []).append(row)
        return grouped

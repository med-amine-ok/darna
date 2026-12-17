# Geography data: where it comes from

- **Source**: https://github.com/el-amin-dev/algeria-wilayas-communes
  (files `data/wilayas.json` and `data/communes.json`, commit
  `4e26e712179f7379fe34578e7b94cc8154817295`).
- **Licence**: CC0 1.0 Universal (public domain dedication).
- **Downloaded**: 2026-11-11.
- **Counts**: 69 wilayas, 1,541 communes, 591 dairas (the dairas are read
  from the commune rows).

## What was changed

The two files were converted to a compact shape; nothing was added or guessed:

- `wilayas.json`: `code` (1 to 69), `name_fr`, `name_ar`, `name_en`.
- `communes.json`: `wilaya_code`, `name_fr`, `name_ar`, `name_en`,
  `postal_code`, `daira_fr`, `daira_ar`.

## Known limits of the source

- No coordinates: `latitude` and `longitude` stay empty.
- No commune code: a commune is identified by its wilaya and French name
  (unique in the dataset).
- 27 communes have no postal code (stored as an empty string).
- The source does not say which former wilaya each of the 11 new wilayas
  (59 to 69) came from, so `legacy_code_58` is empty for them. Wilayas 1 to 58
  keep their own code.

Load or refresh with `python manage.py seed_geo` (safe to run again).

## Official division files (`divisions/`)

Newer per-wilaya files ("divisions administratives", one JSON per wilaya, with
`code_commune`, `name_fr`, `name_ar`, `daira`, `postal_code` and the boundary
as WKT) are laid over `communes.json` by `seed_geo`.

- Add or refresh one: `python manage.py import_geo_divisions path/to/divisions-administratives-NN.json`
  (several files at once are fine). It saves `divisions/wilaya_NN.json` and runs `seed_geo`.
- Kept per commune: official code, French and Arabic names, daira, postal code,
  and the centre of the boundary as `latitude`/`longitude`. The boundary itself is not stored.
- Matching ignores accents, case, spaces and hyphens, so a corrected spelling
  updates the existing commune instead of adding a second one.
- `wilaya_09.json` (Blida, 25 communes): received 2026-12-17. Fixed "Oued  Djer"
  (double space) and gave the Blida communes their codes and map points.

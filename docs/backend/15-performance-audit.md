# 15. Backend and database performance audit (2026-11-29)

> **In plain words**
> We measured every read endpoint of the Django API (131 routes) on the full demo world and counted its SQL queries.
> Several admin and host pages ran one query per row ("N+1"): the admin host list made 119 queries for one page.
> These are fixed: no endpoint repeats a query more than 5 times now, and the total fell from 875 to 472 queries.
> Anonymous public pages (search, map, listing and trip pages) are now cached for 60 seconds and refreshed at once after any change, so visitors browsing do not wake the database.
> Two indexes were added, gunicorn now serves 8 requests at once instead of 2, and regression tests stop N+1 queries from coming back.

## 1. Method

| Step | How |
|---|---|
| Data | The demo world of `seed_demo` (about 24 guests, 12 hosts, 30 listings, trips, 50 bookings, reviews, messages, ledger) in a test database. |
| Coverage | Every `GET` route under `/api/v1`, called as the right person: visitor, guest, organisation host, agency (trips), super admin. |
| Measure | SQL queries per request, time, and the most repeated statement **shape** (same SQL, different values). A shape repeated 5+ times in one request is an N+1. |
| Tool | `apps/core/tests/test_query_profile.py` (runs only on demand, see section 7). |
| Database | SQLite locally (query counts and N+1 are the same on PostgreSQL; timings are not). Production data on Neon was never touched. |

## 2. Results

Totals over the 120 endpoints that answered: **875 → 472 queries**; worst repeat in one request **39 → 5**; summed local time **1,885 → 1,453 ms**. On Neon every query is a network round trip, so the saving in production is larger than these local timings.

| Endpoint | Queries before | after | Worst repeat before | after | ms before (local) | after |
|---|---|---|---|---|---|---|
| `admin/hosts` | 119 | 5 | 39 | 1 | 115.9 | 14.6 |
| `admin/bookings` | 60 | 4 | 32 | 1 | 85.1 | 49.5 |
| `admin/trips` | 67 | 7 | 16 | 2 | 80.5 | 34.9 |
| `host/listings` | 53 | 10 | 8 | 1 | 67.0 | 28.9 |
| `admin/wallets` | 23 | 4 | 20 | 1 | 33.4 | 16.3 |
| `admin/dashboard/attention` | 28 | 18 | 15 | 5 | 39.7 | 20.9 |
| `admin/moderation/cases` | 27 | 17 | 12 | 2 | 37.5 | 29.9 |
| `admin/moderation/counts` | 20 | 10 | 11 | 1 | 26.5 | 20.5 |
| `host/earnings` | 19 | 8 | 12 | 2 | 31.3 | 15.6 |
| `trips` (public) | 16 | 4 | 7 | 1 | 27.0 | 15.2 |
| `host/trips` | 21 | 9 | 4 | 2 | 32.5 | 20.3 |
| `host/listings/{id}` | 21 | 9 | 2 | 1 | 31.1 | 19.7 |
| `admin/listings/{id}` | 19 | 8 | 2 | 1 | 29.0 | 16.1 |
| `admin/finance/summary` | 8 | 5 | 4 | 1 | 20.0 | 15.5 |
| `admin/hosts/{id}` | 12 | 6 | 3 | 1 | 19.6 | 14.2 |
| `admin/trips/{id}` | 12 | 6 | 2 | 2 | 17.9 | 13.8 |

The N+1 regression tests (section 6) prove the lists are now flat: on the old code their query count grew with the rows (admin hosts 23 → 63, host listings 16 → 60, trips 4 → 12, admin bookings 6 → 14); now it stays the same.

## 3. What was slow, and the fix

| # | Problem | Where | Fix |
|---|---|---|---|
| 1 | Platform settings read from the database for every row (commission rate, credit floor): 38 reads on the admin host list, 20 on wallets | `apps/config/services.get_settings` | Per-request memo (`apps/core/request_cache.py` + middleware): read once per HTTP request, dropped when settings are saved. Cron jobs and the shell are unchanged. |
| 2 | Organisation owner looked up 3 times per host row (owner, email, phone), 2 queries each | `hosts/serializers.AdminHostAccountSerializer` | `selectors.with_owner()` prefetches active owners with their user in one query; the serializer remembers the owner on the row. |
| 3 | Each admin booking loaded its event history and each event's actor one by one, and its dispute | `bookings/selectors.admin_bookings`, `AdminBookingSerializer.get_dispute` | `_with_admin_extras()`: `Prefetch(events, select_related actor)` and `select_related("dispute")`. |
| 4 | Trips loaded photos, departures, itinerary, place and agency per trip | `trips/selectors`, `TripCardSerializer` | `with_trip_card_extras()` (photos, upcoming departures) for cards and favourites; `with_trip_extras()` (plus all departures and itinerary) for trip pages, host and admin lists. |
| 5 | Host and admin listings loaded photos, amenities, room types (each with amenities and photos) and services per listing | `catalog/selectors`, `ListingDetailSerializer`, `HostListingSerializer` | `with_listing_extras()` with nested `Prefetch` of room types and active services. |
| 6 | Moderation pages re-read every open case once while syncing the queue | `trust/services.sync_cases` → `open_case` | `open_case(existing=case)`: the case already loaded is reused. |
| 7 | Host earnings ran one `SUM` per month (12 for a year) | `bookings/selectors.host_earnings` | `ledger_selectors.net_commission_by_month()`: one grouped query; the period total is the sum of the months. |
| 8 | Finance summary ran 4 separate `SUM`s over this month's ledger lines | `ledger/selectors.finance_summary` | One `aggregate()` with conditional sums. |
| 9 | Instant-booking facet counted the same set twice | `search/selectors.listing_facets` | One `aggregate()` with `Count(filter=...)`. |

**Avoiding the opposite mistake.** Writes and single-object lookups (for example a booking checking its listing, the calendar, reviews of a listing) keep **light** querysets: `get_host_listing`, `get_admin_listing`, `get_public_listing`, `get_host_trip`, `get_admin_trip`, `get_public_trip` load the heavy relations only with `full=True`, used by the detail pages. After a write, views drop the prefetched lists before answering, so a response never shows stale photos, rooms or departures.

## 4. Indexes

The schema was already well indexed (bookings by guest, host, listing and job windows; messages, notifications, reviews, moderation queue, sessions, trigram text search). Two gaps matched real queries:

| Index | Table | Used by |
|---|---|---|
| `ledger_tx_kind_occurred (kind, occurred_at)` | `ledger_ledgertransaction` | Finance summary, host earnings, monthly invoices (date windows of commission and top-ups) |
| `ledger_tx_occurred_desc (occurred_at DESC)` | `ledger_ledgertransaction` | Admin ledger list, newest first |
| `booking_created_desc (created_at DESC)` | `bookings_booking` | Admin booking list, newest first over every booking |

Migrations: `ledger/0005_audit_indexes.py`, `bookings/0005_audit_indexes.py`. Both tables are small today, so a normal `CREATE INDEX` takes milliseconds.

## 5. Caching and server settings

**Anonymous public reads (`apps/core/public_cache.py`).** Search, map, facets, listing and services pages, trips and departures, geography, organisation pages, public reviews, public settings and onboarding flows. Rules:
- only `GET` without an `Authorization` header (signed-in users always read fresh);
- only `200` answers, for `PUBLIC_CACHE_SECONDS` (default 60, `0` turns it off);
- any save or delete of a listing, room type, photo, amenity, service, calendar day, room night, slot, trip, departure, booking, review, host account, organisation or settings bumps a version in every key, so the next read is fresh at once. Bulk `QuerySet.update()` sends no signal; the 60 seconds bound that delay;
- the key includes the path, the query string, the language and the `Accept` header;
- with `REDIS_URL` set the cache is shared by every worker; without it each worker keeps its own copy (still correct, fewer hits).

**Gunicorn (`backend/gunicorn.conf.py`, loaded automatically).** `gthread` workers with 4 threads (2 × 4 = 8 requests at once instead of 2), `preload_app`, worker recycling after ~1,000 requests to keep memory flat on 512 MB, 60 s timeout. Flags in the Render start command still win.

**Database connections.** Already right: pooled Neon URL for the app, direct URL for migrations, `CONN_MAX_AGE=60` with health checks, server-side cursors off behind PgBouncer.

## 6. Tests

| File | What it checks |
|---|---|
| `apps/core/tests/test_query_budgets.py` | Admin hosts, host listings, public/host/admin trips and admin bookings: same query count with 2 rows and with 6 rows. Fails on the old code. |
| `apps/core/tests/test_public_cache.py` | Hit on the second anonymous read, never cached when signed in, fresh after a save, errors not cached, language in the key, off with `0`. |
| `apps/core/tests/test_query_profile.py` | The full profile of section 1 (on demand). |

The full suite was compared with a clean copy of the last commit (`e58945b`): **527 passed** (the 517 that passed before plus the 10 new tests) and **the same 39 failures, test for test**; nothing that passed before fails now. Those 39 tests already failed before this work (staff and admin users, privacy, onboarding flows, reason codes, two moderation tests); they are not caused by it and are listed as open items.

## 7. How to re-run the profile

```bash
cd backend
BLADUS_QUERY_PROFILE=1 pytest apps/core/tests/test_query_profile.py -s
BLADUS_QUERY_PROFILE=1 BLADUS_QUERY_REPORT=perf.json pytest apps/core/tests/test_query_profile.py -s   # JSON report
BLADUS_QUERY_PROFILE=1 BLADUS_QUERY_DUMP=admin/hosts pytest apps/core/tests/test_query_profile.py -s  # print the SQL of one endpoint
```

## 8. Cloud cost (Render free + Neon)

| Finding | Effect on cost | Advice |
|---|---|---|
| Neon bills compute while the database is awake; any query wakes it and it pauses after ~5 idle minutes | Every visitor browsing the catalogue kept it awake | The public cache serves repeated anonymous reads without the database. Fewer queries per page (section 2) shorten each wake-up. |
| The keep-awake pinger calls `/api/v1/health`, which does not touch the database | Render stays awake, Neon can still pause | Keep it pointed at `/health`, never at a page that reads data. |
| `render.yaml` was removed from the repository (commit `54688ea`); it described paid cron jobs, one of them **every minute** (`run_outbox`) | Not deployed now, so no cron cost; but if it comes back as written, a per-minute job wakes Neon every minute and keeps it awake 24/7 (about 180 compute-hours a month at 0.25 CU, above the free allowance) | Open item: the scheduled jobs (send outbox, expire requests, complete stays, publish reviews) need a home. Cheapest: run them every 5 to 15 minutes from one GitHub Actions workflow calling `manage.py` against Neon, or from one Render cron. Avoid a per-minute schedule. |
| Render free gives 750 instance hours a month for all free services together | One service kept awake uses ~720 | Do not add a second always-on free service. |
| Redis (Render Key Value) | Optional | With `REDIS_URL` the cache, rate limits and login lockouts are shared between workers. Without it everything still works per worker. |

## 9. Open items

1. **Scheduled jobs are not running** on the current Render setup (no cron after `render.yaml` was removed): queued emails and SMS, request expiry, stay completion and review publication wait until something else triggers them. Decide where they run (section 8).
2. **39 failing tests on the last commit** (before this audit), mostly staff and admin users, onboarding flows and reason codes, plus `admin/staff*`, `admin/users*` answering 403 to a super admin in the profile run. Worth a separate fix.
3. `admin/dashboard/attention` (18 queries) and `admin/moderation/cases` (17) still sync the queue on every view; acceptable now, could move to the scheduled job once it exists.
4. Facets keep one grouped count per filter (13 queries); correct by design, and cached for anonymous visitors.
5. The double-booking exclusion constraint is described in the docs but not present in the migrations; the service layer checks overlaps. Not a performance item; noted for the data-integrity review.

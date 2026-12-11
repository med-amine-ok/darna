# BLADUS security report

Date: 11 December 2026. Scope: the backend (Django on Render, database on Neon), the public website and the admin panel (both Next.js on Vercel).

This report contains no key, password or token. Where a secret matters, it names the setting, never its value.

Nothing described here is committed to Git yet. Every fix is in the working copy, tested on a local copy with a throwaway database. The live site changes only once you commit, push and deploy.

## 1. In short

- **Before:** the site already did many things right. Passwords were stored safely, there were no SQL injection or XSS holes, prices were worked out on the server, and nobody could open another person's data by changing an ID.
- **What was wrong:** unsafe default settings (test mode on, a signing key written in the code), a way to dodge the sign-in limits by faking an IP address, a 60-second lockout, outdated libraries with critical known problems, no security headers on the website, no alerts, no backups outside Neon and no guard against committing secrets.
- **Now:** 13 of the 20 points were fixed and tested. A local attack test found one more bug, now fixed too. Both Next.js apps and the backend have 0 known library problems.
- **Still open:** 4 points you put on hold (1, 11, 13, 14) and a few settings only you can change (section 5). The most important ones: turn on the admin second factor, set up the Neon database user and finish the hosting settings.

## 2. What we checked

| # | Point | Before | Now | Risk now |
|---|---|---|---|---|
| 1 | Admin sign-in and second factor | Partial | Partial (on hold). The Django console part is fixed (point 16). | High until `STAFF_MFA_REQUIRED` is on |
| 2 | API keys | Partial | Fixed (website secret). Seed passwords still in 3 files. | Low |
| 3 | Database | Partial | Unchanged in code: needs the Neon dashboard | High until done |
| 4 | HTTPS only | Partial | Fixed | Low |
| 5 | Password hashing | Protected | Protected | Low |
| 6 | Server-side form checks | Partial | Fixed | Low |
| 7 | XSS, SQL injection, CSRF | Mostly protected | Fixed (origin check always on) | Low |
| 8 | Sign-in attempt limits | Partial | Fixed | Low (Medium without Redis) |
| 9 | CORS and security headers | Partial | Fixed (CSP in report-only mode) | Low |
| 10 | Cookies | Partial | Fixed (Secure flag, test mode off). No idle limit on website sessions yet. | Medium |
| 11 | Password reset links | Partial | Unchanged (on hold) | Medium |
| 12 | File uploads | Mostly protected | Fixed | Low |
| 13 | Prices and payments | Partial | Unchanged (on hold) | High |
| 14 | Debug mode | Protected | Protected (on hold, nothing urgent) | Low |
| 15 | Libraries | Critical | Fixed: 0 known problems in all three parts | Low |
| 16 | Exposed files | Protected in code | Tested, and the Django console is off in production | Low |
| 17 | Keys in Git | Clean, no guard | Guard added on your computer and on GitHub | Low |
| 18 | Backups and firewall | Missing | Daily encrypted backup written, firewall steps written | Medium until you switch them on |
| 19 | Alerts | Missing | Fixed, and a test alert was sent and received | Low |
| 20 | Attack test | Not done | Done on a local copy: 1 bug found and fixed | Low |

## 3. What we fixed, with the files

### Point 2, 7 and 10: safe defaults on the website
- Test mode is off unless set to `1`. It no longer switches off any protection: it only shows the demo accounts. Files: `frontend/lib/test-mode.ts`, `frontend/.env.example`.
- The website refuses to sign anyone in, in production, without a real `DARNA_SESSION_SECRET`. There is no fallback to a key in the code anymore. The session cookie always has the Secure flag in production. File: `frontend/lib/auth/session-token.ts`.
- The sign-in routes always check that the request came from your own site. File: `frontend/lib/server/request-guard.ts`.

### Point 8: sign-in limits
- A made-up `X-Forwarded-For` header no longer gives a fresh limit. The backend works out one trusted address per request. Files: `backend/apps/core/client_ip.py`, `backend/backend/settings.py`, tests in `backend/apps/core/tests/test_client_ip.py`.
- 5 wrong tries on one account lock it for 15 minutes (was 60 seconds). 20 wrong tries from one address lock that address. Wrong reset links count only against the sender's address, so nobody can block someone else's reset. The answer is the same for known and unknown emails. A missing `REDIS_URL` in production logs a critical warning. Files: `backend/apps/accounts/services.py`, `backend/backend/settings.py`, tests in `backend/apps/accounts/tests/test_lockout.py`.

### Point 4 and 9: HTTPS and security headers
- Both apps send a Content-Security-Policy (report-only for now), HSTS for one year, nosniff, a frame ban, a referrer policy and a permissions policy. A new `/api/csp-report` endpoint logs blocked addresses, capped at 60 lines a minute. Files: `frontend/next.config.js`, `admin/next.config.js`, `frontend/app/api/csp-report/route.ts`, `admin/app/api/csp-report/route.ts`.
- Backend: HSTS raised from 1 day to 1 year, listing photo links must use `https://`, and Swagger, ReDoc and the API schema answer 404 in production unless `API_DOCS_PUBLIC=True`. Files: `backend/backend/settings.py`, `backend/apps/catalog/serializers.py`, `backend/backend/urls.py`, tests in `backend/apps/core/tests/test_security_headers.py`.

### Point 19: alerts
- You get a short email (and Telegram, if set) when:
  - an admin account is locked, or one address fails 20 sign-ins;
  - an admin signs in for the first time, or from a new device or country;
  - someone is invited to the team, a role changes, a second factor is reset or a superuser is created;
  - a wallet top-up, adjustment or refund of 100,000 DZD or more happens, or a balance is corrected by hand;
  - 20 server errors happen within 5 minutes, or a new backend version starts.
- Alerts never contain passwords, keys, codes or tokens, and email addresses are shortened. The same alert is sent at most once an hour, and after 20 in an hour you get one "alerts paused" message.
- Files: `backend/apps/core/alerts.py`, `backend/apps/core/management/commands/send_test_alert.py`, `backend/apps/audit/services.py`, `backend/apps/accounts/services.py`, `backend/apps/accounts/models.py`, migration `backend/apps/accounts/migrations/0010_session_country.py`, `admin/lib/api/client.ts` (passes the visitor's country), tests in `backend/apps/core/tests/test_alerts.py`.
- A test alert was sent from the site's own mail settings and reached your inbox.

### Point 6: server-side form checks
- A body that is a list or a single value gets a clear 400 instead of a server error.
- 18 sensitive forms (sign-up, sign-in, password change and reset, the second factor, admin sign-in, staff invites and roles, refunds, disputes, wallet top-ups and adjustments, payouts and payout accounts) refuse fields they do not know, such as `"is_staff": true`.
- The moderation reason must be text of at most 2,000 characters.
- JSON nested thousands of levels deep is refused with a 400 (found by the attack test).
- Files: `backend/apps/core/validation.py`, `backend/backend/settings.py`, the serializers in `backend/apps/accounts`, `bookings`, `ledger` and `hosts`, `backend/apps/catalog/views.py`, tests in `backend/apps/core/tests/test_validation.py`.

### Point 12: file uploads
- PDFs are cleaned before they are stored: scripts, open and click actions, embedded files, media and XFA forms are removed. Normal web links stay.
- Damaged or password-locked PDFs are refused (`invalid_document`).
- The server refuses to start in production with the development stand-in virus scanner.
- Files: `backend/apps/media/compress.py`, `backend/apps/media/services.py`, `backend/backend/settings.py`, tests in `backend/apps/media/tests/test_pdf_safety.py`, `test_compress_cloudinary.py`, `test_media.py` and `backend/apps/accounts/tests/test_security.py`.

### Point 15: libraries
- **Backend** (`backend/requirements.txt`): Django 5.2.5 to 5.2.20, DRF 3.16.1 to 3.18.3, PyJWT 2.10.1 to 2.15.1, cryptography 48.0.0 to 51.0.1, requests 2.32.4 to 2.34.2, Pillow 12.3.0 to 13.0.0, pillow-heif 1.8.1 to 1.9.0, pypdf 6.11.0 to 6.21.4.
- **Website**:
  - Next.js 14 to 16.5.1, React 18 to 19, next-intl 3 to 4 (fixes an open redirect), query-string 8 to 10, maplibre-gl 4 to 6 (fixes a critical XSS);
  - react-leaflet 4 to 5, ESLint 8 to 9.
  - Known problems: 22 (3 critical) before, 0 now.
- **Admin panel**:
  - the same Next.js, React, next-intl and ESLint updates;
  - the unused map libraries were removed.
  - Known problems: 17 (1 critical) before, 0 now.
- **What the upgrade changed in the code:**
  - **Request data is read asynchronously**, as Next.js 16 requires: cookies, headers and page parameters. The sign-in code in both apps is updated (`lib/api/client.ts`, `admin/lib/auth/*`, `frontend/lib/server/session.ts`).
  - **The route guard file is renamed:** `middleware.ts` is now `proxy.ts` in both apps, with the same rules.
  - **ESLint uses the new config format:** `eslint.config.mjs` replaces `.eslintrc.json`, and `npm run lint` now runs `eslint .`.
  - **The map's helper file now comes from your own site:** `frontend/scripts/copy-maplibre-worker.mjs` copies it into `public/vendor/` before every dev and build run.
- **Tests:**
  - both apps pass the type check, lint and production build;
  - on local copies, these were tested in English, French and Arabic: sign-up, sign-in, signed-in pages, favorites, sign-out, the route guards, the language switch, the map, admin sign-in, admin pages and admin redirects.
- **If you need to undo the upgrade:** a copy of both apps from before it is in `%LOCALAPPDATA%\Temp\bladus-fix15-backup\before-next16.tar`.

### Point 16: exposed files
- 45 private addresses were tried on each of the three local copies (`.env`, `.git`, source files, database dumps, folder tricks). Nothing leaked.
- The built-in Django console at `/django-admin/` had no lockout, second factor or alerts. It is now off in production unless `DJANGO_ADMIN_ENABLED=True`.
- Files: `backend/backend/urls.py`, `backend/backend/settings.py`, `backend/DEPLOY.md`, `backend/.env.example`, tests in `backend/apps/core/tests/test_security_headers.py`.

### Point 17: keys in Git
- Before each commit, a check stops keys, tokens, database addresses with passwords and secret files (`.env`, `.pem`, `.key`). It names the file, line and kind, never the value. GitHub runs the same check on every push.
- A harmless example can be let through with the comment `secret-scan: ignore` on its line.
- Files: `scripts/check-secrets.py`, `scripts/test_check_secrets.py`, `.githooks/pre-commit`, `.github/workflows/secret-check.yml`, `.gitattributes`.

### Point 18: backups and firewall
- A GitHub workflow makes a daily encrypted copy of the database, checks it by restoring it into a blank database, and keeps it 30 days. Files: `.github/workflows/database-backup.yml`, `backend/BACKUP.md` (setup, decrypt and restore steps).
- Firewall steps for Vercel are written in `backend/DEPLOY.md`, section 6. Leave Render as it is for now: putting Cloudflare in front of it would reopen the fake-address problem.

### Point 20: attack test (local copy only)
- About 660 attempts to read or change other people's data: nothing leaked.
- 13 injection payloads on 10 search filters: no effect.
- Open redirects, attacks on internal addresses (22 tries), extra fields, price changes, signed download links, sessions, cross-site calls and account discovery: all held.
- One bug: deeply nested JSON crashed the server with a 500. Fixed and retested (see point 6).

## 4. What is still missing, and how risky it is

| What | Risk | Plain-words fix |
|---|---|---|
| Admin second factor is off by default (point 1) | **High** | Set `STAFF_MFA_REQUIRED=True` on Render, after each admin has set up an authenticator app. Also clear the Django "staff" flag when an admin is deactivated (code change). |
| Wallet top-ups: any admin, moderators included, can add money, and the second-admin approval is off (point 13) | **High** | Add a "wallet top-up" permission, turn on the second approval, make duplicate requests safe, and add a price-change test. |
| The app most likely connects to Neon as the database owner (point 3) | **High** | Create a limited app user in Neon for the site, keep the owner for migrations only, and limit which addresses can connect. |
| Password reset links stay valid 3 days, and the reset code without a phone number has one shared limit (point 11) | Medium | Set `PASSWORD_RESET_TIMEOUT` to 30 to 60 minutes and require the phone number with the reset code. |
| Website sessions last 30 days with no idle limit (point 10) | Medium | Add an idle limit, like the admin panel's 30 minutes but longer. |
| The CSP only reports, it does not block yet (point 9) | Medium | After 1 to 2 weeks of clean reports, rename the header to `Content-Security-Policy` in both `next.config.js` files. |
| Backups and the firewall are written but not switched on (point 18) | Medium | Follow section 5. |
| Seed passwords are written in `admin/playwright.config.ts`, `admin/README.md` and `backend/apps/core/management/commands/seed_demo.py` (point 2) | Low | Read them from environment variables, and make sure no live account uses them. |
| The default SMS sender writes one-time codes into the logs (point 5) | Low | Refuse it in production. |
| 81 lint warnings on the website and 64 on the admin panel (mostly new React performance hints) | Low | Clean them up over time. They are not bugs. |
| 44 backend tests already failed before the audit | Low | A separate task; none is caused by these fixes. |

## 5. What you have to do by hand

Do these in order: settings first, then deploy.

**Vercel (website project)**
- Set `DARNA_SESSION_SECRET` to a long random value. Without it, no one can sign in in production.
- Leave `NEXT_PUBLIC_BLADUS_TEST_MODE` unset or `0`. Set it to `1` only on a demo deployment.
- Check that the Node.js version is 20.9 or newer (Settings > Build and Deployment). Next.js 16 needs it.
- Firewall: follow `backend/DEPLOY.md` section 6 for both projects.

**Render (backend)**
- Set `TRUSTED_PROXY_HOPS=1`.
- Set `REDIS_URL` (without it, each server process counts failed sign-ins separately).
- Set `SECURITY_ALERT_EMAILS` to your address. Optional: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
- Keep `DJANGO_ADMIN_ENABLED` and `API_DOCS_PUBLIC` unset or `False`.
- Check that `EMAIL_HOST` and `EMAIL_HOST_USER` have no space or tab at the end. Your local `backend/.env` has a trailing tab on both, which broke sending until it was removed.
- Deploy. The build installs the new libraries from `backend/requirements.txt` and must run the new migration `0010_session_country` (`python manage.py migrate`).
- In the Render shell, run `python manage.py send_test_alert` once to confirm alerts arrive from production.
- When ready: `STAFF_MFA_REQUIRED=True` (section 4).

**Neon**
- Create a limited database user for the app and a read-only user for backups (steps in `backend/BACKUP.md`).
- Limit which addresses can connect, if your plan allows it.
- Make sure the old password mentioned in `backend/DEPLOY.md` was changed.

**GitHub (repository settings > Secrets and variables > Actions)**
- Add the secrets `BACKUP_DATABASE_URL` (the read-only user) and `BACKUP_PASSPHRASE` (keep a copy somewhere safe: without it, the backups cannot be opened).
- Add the variable `PG_MAJOR` with your Neon PostgreSQL major version (for example `17`).
- After the first night, check that the "Database backup" run passed, then try one restore into a Neon branch (steps in `backend/BACKUP.md`).

**Your computer**
- Turn on the secret check for commits (once per clone):

```powershell
git config core.hooksPath .githooks
```

- Before the first commit, mark the hook as runnable so it also works on Mac and Linux:

```powershell
git add --chmod=+x .githooks/pre-commit
```

- Install the new backend libraries in your own Python environment:

```powershell
pip install -r backend/requirements.txt
```

- Install the updated website and admin libraries:

```powershell
npm --prefix frontend install
```

```powershell
npm --prefix admin install
```

**One test file in the live database**
- During the upload test, one harmless test file (about 1 KB) was stored by mistake in your real database's upload quarantine. Its key is `01a265cc-dcf1-7462-b889-c66e86b57f11/id-card.pdf`. You chose to let the daily `clean_quarantine` job remove it. Check once that it is gone.

**After deploying**
- Watch the `csp` lines in the Vercel logs for 1 to 2 weeks. If they only show addresses you trust, switch the CSP to blocking (section 4).

## 6. Monthly checklist

- [ ] Libraries: run `npm audit` in `frontend` and `admin`, and `pip-audit -r backend/requirements.txt`. Update anything marked high or critical.
- [ ] Backups: the "Database backup" workflow passed every night. Restore one copy into a Neon branch every 3 months.
- [ ] Alerts: run `python manage.py send_test_alert` on Render and confirm it arrives.
- [ ] Admin team: remove people who left, check roles, and check that every admin has the second factor on.
- [ ] Sign-in alerts: read the month's lockout and new-country alerts. Anything you don't recognise, check in the audit log.
- [ ] CSP reports: look for new blocked addresses in the Vercel logs.
- [ ] Secrets check: the "Secret check" workflow passed on every push. Change any key that was ever shared by mistake.
- [ ] Settings: on Render, `DJANGO_ADMIN_ENABLED` and `API_DOCS_PUBLIC` are still off. On Vercel, test mode is still off.
- [ ] Wallet: review top-ups, adjustments and refunds of 100,000 DZD or more.
- [ ] Hosting: Vercel, Render and Neon show no security notices, and the Neon database user is still the limited one.

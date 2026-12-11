# Database backups and restore (BLADUS)

Security audit 2026-12-11, point 18. Two layers protect the data:

1. **Neon's own history.** Neon can bring the database back to an earlier
   moment (Neon > your project > Restore, or "Branches > Create branch from a
   past time"). How far back depends on your Neon plan: check it under
   Neon > Settings > Storage (history retention). It only helps if Neon itself
   is reachable and your account is safe.
2. **A daily encrypted copy outside Neon**, made by GitHub Actions
   (`.github/workflows/database-backup.yml`). It is kept 30 days. Each night the
   copy is restored into a throwaway database first, so a broken copy fails
   loudly instead of being discovered on the day you need it.

## Setup (once)

1. **Make a read-only role for backups** (it can copy, never change or delete).
   In Neon > SQL Editor, on your production branch, run (choose your own
   password, do not reuse one):

   ```sql
   CREATE ROLE bladus_backup LOGIN PASSWORD 'choose-a-long-random-password';  -- secret-scan: ignore
   GRANT pg_read_all_data TO bladus_backup;
   ```

   Then copy its **direct** connection string (Neon > Connect, role
   `bladus_backup`, "Connection pooling" off: no `-pooler` in the host).
   If your Neon plan does not let you create roles, use the owner's direct
   connection string instead.

2. **Make a passphrase**: 24 characters or more, random. Save it in your
   password manager **now**. Without it, no backup can ever be opened, by you
   or anyone else.

3. In GitHub > the repository > Settings > Secrets and variables > Actions:
   - Secret `BACKUP_DATABASE_URL`: the connection string from step 1.
   - Secret `BACKUP_PASSPHRASE`: the passphrase from step 2.
   - Variable `PG_MAJOR` only if your Neon project is not PostgreSQL 17
     (Neon > Settings > General shows the version).

4. GitHub > Actions > "Database backup" > **Run workflow**. It should end green
   and show "Restored: N tables, N migrations, N accounts." Download nothing
   yet; just check it worked.

5. Make sure GitHub tells you when it fails: GitHub > your avatar > Settings >
   Notifications > Actions: "Send notifications for failed workflows only".

## Get a backup

GitHub > Actions > "Database backup" > pick a run (one per day) > Artifacts >
`bladus-db-YYYY-MM-DD.dump.gpg`. GitHub gives a `.zip` that contains the
encrypted file.

Open it on your computer (needs GnuPG; Git for Windows already includes `gpg`
in Git Bash):

```sh
gpg --decrypt --output bladus.dump bladus-db-YYYY-MM-DD.dump.gpg
```

It asks for the passphrase. The `bladus.dump` file now holds all the site's
data, personal data included: keep it on an encrypted disk and delete it when
you are done.

## Restore (never straight over the live database)

1. In Neon, create a **new branch** (Branches > New branch), for example
   `restore-2026-12-20`. Copy its direct connection string.
2. Restore into that branch (needs the PostgreSQL tools, `pg_restore`, from
   postgresql.org, same major version as Neon):

   ```sh
   pg_restore --no-owner --no-privileges --exit-on-error --dbname="<connection string of the new branch>" bladus.dump
   ```

3. Check it: sign in to a copy of the site pointed at that branch, or count
   rows (`select count(*) from accounts_user;`).
4. Only then switch production: in Render, set `DATABASE_URL` and
   `DATABASE_DIRECT_URL` to the restored branch (pooled and direct strings) and
   redeploy, or make the restored branch the default one in Neon.
5. Keep the old branch a few days before deleting it, in case something is
   missing.

## Test a restore every few months

The nightly run already restores each copy into a throwaway database. Once a
quarter, also do steps "Get a backup" and "Restore" yourself into a Neon test
branch, so you know the passphrase, the tools and the steps still work for you.

# Security notes (Challenger)

## What protects your data
- **In transit:** the site is served over HTTPS (GitHub Pages) and talks to Supabase over HTTPS and WSS. The page also sets a Content-Security-Policy that blocks other sites' scripts, frames and plugins and upgrades insecure requests.
- **At rest:** Supabase encrypts its database storage. Passwords are stored as hashes by Supabase Auth, never in this repository.
- **Access control:** row-level security (RLS) limits each row to its owner. The public key in `config.js` is safe to expose only because RLS is on. Never put a service_role or secret key in this repository.
- **Two-step verification (TOTP):** Settings > Security. After you enable it, signing in also needs a code from an authenticator app. Run `supabase-enforce-mfa.sql` so the database refuses logins without the code.
- **Sessions:** kept in memory, 30 minutes of inactivity signs you out. The optional "keep me signed in for 7 days" stores a token on that device only, so use it on a personal phone with a passcode.
- **Login throttling:** repeated failed sign-ins are slowed down in the page, and Supabase also rate-limits on the server.

## What is NOT end-to-end encrypted
Your progress, notes and resource links are stored readable in your Supabase database. Anyone with access to your Supabase account or to the platform could read them. Do not write passwords, secrets or confidential workplace data in notes. If you need end-to-end encryption, ask for it: it needs a separate passphrase, and a forgotten passphrase means the data cannot be recovered.

## Checklist
1. Supabase > Authentication: disable new sign-ups.
2. Run `supabase-rls-check.sql` and confirm RLS is on for both tables.
3. Turn on two-step verification, test a fresh sign-in, then run `supabase-enforce-mfa.sql`.
4. Turn on two-factor authentication for your GitHub account.
5. Never commit backups or keys. Export backups from Settings and store them privately.

# Challenger

A private learning dashboard (HTML, CSS, JavaScript) with login and cloud sync.

- Your plan and progress live in your own Supabase project, not in this repository.
- The Supabase client (v2.120.1, from npm) is bundled as `supabase.js`. No CDN is used.
- Offline mode is not supported. `sw.js` only removes old caches.
- Read `SECURITY.md`. Keep the SQL helper files (`supabase-rls-check.sql`, `supabase-enforce-mfa.sql`) in your private notes, not in this repository.
- Optional but recommended: turn on two-step verification in Settings, then run `supabase-enforce-mfa.sql` from your notes.
- `logic.js` holds the pure logic (TK-101 state, drift detection, STAR stories, backup migration and diff). It is loaded before `app.js`.

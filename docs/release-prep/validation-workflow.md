# Release validation
The release branch has a non-deploying GitHub Actions workflow:
`.github/workflows/validate-admin-suite-release.yml`

It checks:
- TypeScript syntax/types for the merged `admin-api`.
- Inline JavaScript syntax for the public site, in-platform admin dashboard, user messages page, and admin inbox.
- Admin PWA manifest JSON.
- Required files and cross-path links for both the in-platform dashboard and independent backup Worker.

This workflow does not deploy, modify Supabase, or touch Cloudflare resources.
- SQL parser check for the draft migration using PostgreSQL grammar, without applying it to any database.

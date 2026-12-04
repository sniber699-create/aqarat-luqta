#!/usr/bin/env bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
BRANCH="$(git -C "$ROOT" branch --show-current)"
COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
EXPECTED_BRANCH="release/production-candidate-2026-12-04"

if [[ "$BRANCH" != "$EXPECTED_BRANCH" ]]; then
  echo "Refusing to package from unexpected branch: $BRANCH" >&2
  exit 1
fi

OUT="$ROOT/dist/aqarat-luqta-production-candidate"
ZIP="$ROOT/dist/aqarat-luqta-production-candidate.zip"
rm -rf "$OUT" "$ZIP"
mkdir -p "$OUT/cloudflare/public" "$OUT/cloudflare/admin" \
  "$OUT/supabase/functions" "$OUT/supabase/migrations" \
  "$OUT/deployment" "$OUT/docs" "$OUT/qa" "$OUT/scripts"

# Public Cloudflare Worker assets.
cp "$ROOT/index.html" "$ROOT/office.html" "$ROOT/office-manager.html" \
  "$ROOT/manifest.json" "$ROOT/service-worker.js" "$OUT/cloudflare/public/"
cp -R "$ROOT/icons" "$OUT/cloudflare/public/icons"

# Independent admin Worker assets. These must remain on the admin origin.
cp "$ROOT/admin/index.html" "$ROOT/admin/manifest.webmanifest" "$ROOT/admin/admin-sw.js" "$OUT/cloudflare/admin/"
cp -R "$ROOT/icons" "$OUT/cloudflare/admin/icons"

# Supabase Edge Function source and shared dependencies.
cp -R "$ROOT/supabase/functions/admin-api" "$OUT/supabase/functions/"
cp -R "$ROOT/supabase/functions/manager-api" "$OUT/supabase/functions/"
cp -R "$ROOT/supabase/functions/sponsored-ads-api" "$OUT/supabase/functions/"
mkdir -p "$OUT/supabase/functions/shared"
cp "$ROOT/supabase/functions/shared/site-url.ts" "$OUT/supabase/functions/shared/"

# Keep the complete migration ledger source. Six versions are already recorded in production;
# only the three later versions are new production migrations.
test ! -e "$ROOT/supabase/migrations/20261203000100_site_maintenance_mode.sql"
test -s "$ROOT/supabase/migrations/20261203074735_site_maintenance_mode.sql"
cp "$ROOT"/supabase/migrations/*.sql "$OUT/supabase/migrations/"
test -s "$ROOT/supabase/production-release-2026-12-04.sql"
cp "$ROOT/supabase/production-release-2026-12-04.sql" "$OUT/supabase/"
cp "$ROOT/scripts/build-production-candidate.sh" "$OUT/scripts/"

cp "$ROOT/wrangler.public.jsonc" "$ROOT/wrangler.admin.jsonc" "$OUT/deployment/"
cp "$ROOT/.github/workflows/deploy-cloudflare-static-assets.yml" "$OUT/deployment/"
cp "$ROOT/.github/workflows/deploy-admin-ui-only.yml" "$OUT/deployment/"
cp -R "$ROOT/docs/." "$OUT/docs/"
cp "$ROOT/qa/RELEASE-GATES-2026-12-04.md" "$OUT/qa/"
cp -R "$ROOT/qa/deno" "$OUT/qa/"
cp -R "$ROOT/qa/playwright" "$OUT/qa/"

cat > "$OUT/RELEASE-STATUS.txt" <<EOF
Aqarat Luqta production candidate
Branch: $BRANCH
Commit: $COMMIT
Status: NOT APPROVED FOR PRODUCTION

Closed review items:
- Static SECURITY DEFINER function definitions and effective execute privileges reviewed on QA; see docs/SECURITY-DEFINER-REVIEW-2026-12-04.md.
- Manual-only admin deployment guard merged to the default branch in PR #16 (commit c9d02f2d3810b45dc5b788654ffe7570b0e5f7ec). The main-branch admin workflow now has no push trigger and requires workflow_dispatch with exact DEPLOY-ADMIN confirmation.

Open release gates:
- Complete positive authenticated authorization matrix for platform admin, office manager, and employee, including employee delete-request API path. The isolated manager-only office-assets Storage API lifecycle test passed, but it does not close the full role matrix.
- Real property-image upload -> signed preview -> admin publish -> public download -> cleanup; verify office logo/cover changes through the actual UI and public office page.
- End-to-end signup confirmation, admin resend-confirmation, and password-recovery email flow.

Latest QA evidence (2026-12-04, candidate commit 177c654c5bd2c3a1d395f79ca4b73c435b820ebf):
- Manager-only office-assets Storage lifecycle: 1 passed (upload, public read, delete, and Storage object-list absence check).
- API boundary suite: 69 passed.
- Browser smoke suite: 84 passed, 12 skipped. Skipped tests are not counted as passing.
- Full manager/employee/admin authenticated role suite remains unexecuted; the manager-only Storage test ran independently.

No production database, Auth, Storage, Edge Function, or Cloudflare Worker was changed while preparing this package.
Do not deploy until the release gates are closed and the owner explicitly approves production deployment.
EOF

(
  cd "$OUT"
  find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
)

mkdir -p "$ROOT/dist"
(
  cd "$ROOT/dist"
  zip -qr "$(basename "$ZIP")" "$(basename "$OUT")"
  sha256sum "$(basename "$ZIP")" > "$(basename "$ZIP").sha256"
)
echo "Created: $ZIP"

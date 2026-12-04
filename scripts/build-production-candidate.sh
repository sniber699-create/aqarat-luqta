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
- Confirm/configure custom SMTP for both QA and production. Supabase's default hosted email provider only sends to organization team addresses and currently allows 2 messages/hour; available project inspection tools do not expose whether custom SMTP is already configured.
- Complete controlled real-email end-to-end tests for signup confirmation, Admin resend-confirmation, and password recovery after SMTP is verified. Current browser tests mock email endpoints and intentionally send no real messages.
- Complete final production migration, Edge Function, Auth/Storage, and Cloudflare configuration parity review, then confirm deployment sequencing and obtain explicit owner approval.
- Test and enable Leaked Password Protection on QA and production before launch; it is currently disabled in both projects. Re-review the intentional SECURITY DEFINER grants after the final deployment.

Latest QA evidence (2026-12-04):
- Authenticated manager/employee/admin, property-image lifecycle, office asset Storage, office branding UI/public logo+cover rendering, rollback cleanup, signup/reset request handling, recovery event timing, and resend authorization: **17 passed, 0 failed** in workflow [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857).
- The office branding test restored the original logo/cover and reconciled the full Storage listing; a read-only query confirmed exactly **2** original office-assets objects remain.
- API boundary suite: **69 passed, 0 failed** in workflow [47297815229](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297815229).
- Browser smoke suite: **87 passed, 14 skipped** in workflow [47297814867](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814867). The 14 credential-gated cases are covered by the dedicated authenticated workflow, which ran 17 tests and passed all 17.
- Auth email UI tests mock the Auth endpoints. They verify the request payloads and redirect handling but do not prove SMTP delivery. No real email was sent.
- Read-only parity snapshot: production migration ledger has 6 entries; QA contains additional release and test migrations. The guarded production SQL adds the three release migrations absent from production. Deployed Edge Function versions differ: production \`admin-api v4\`, \`manager-api v1\`, \`sponsored-ads-api v2\`; QA \`admin-api v36\`, \`manager-api v33\`, \`sponsored-ads-api v12\`, plus QA-only \`qa-release-runner v2\`.
- See \`docs/audits/2026-12-04-auth-email-flow-review.md\` and \`qa/RELEASE-GATES-2026-12-04.md\` for evidence and remaining limits.
- Candidate remains **NOT APPROVED FOR PRODUCTION**.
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

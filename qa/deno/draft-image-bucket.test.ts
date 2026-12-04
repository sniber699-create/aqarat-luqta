const sourceFiles = [
  new URL("../../index.html", import.meta.url),
  new URL("../../supabase/functions/admin-api/index.ts", import.meta.url),
  new URL("../../supabase/functions/manager-api/index.ts", import.meta.url),
  new URL("../../supabase/migrations/20261204032321_private_draft_image_bucket.sql", import.meta.url),
];

Deno.test("all property draft image flows use the shared private bucket", async () => {
  for (const fileUrl of sourceFiles) {
    const source = await Deno.readTextFile(fileUrl);
    if (!source.includes("property-images-draft")) {
      throw new Error(`Missing shared private draft bucket reference in ${fileUrl.pathname}`);
    }
    if (source.includes("property-images-draft-qa")) {
      throw new Error(`Legacy QA-only bucket reference remains in ${fileUrl.pathname}`);
    }
  }
});

Deno.test("private draft bucket migration keeps the bucket non-public and owner-scoped", async () => {
  const migration = await Deno.readTextFile(sourceFiles[3]);
  for (const marker of [
    "public = false",
    "for select",
    "for insert",
    "for delete",
    "(select auth.uid())",
    "public.is_admin()",
  ]) {
    if (!migration.toLowerCase().includes(marker.toLowerCase())) {
      throw new Error(`Private draft bucket migration is missing required guard: ${marker}`);
    }
  }
});

import { resolveSiteUrlForSupabaseProject } from "../../supabase/functions/shared/site-url.ts";

function assertEquals(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

Deno.test("test Supabase project redirects only to the test preview", () => {
  assertEquals(
    resolveSiteUrlForSupabaseProject("https://aapduimdllxsqgohmnad.supabase.co"),
    "https://aqarat-luqta-test-ui.pages.dev/",
    "test project destination",
  );
});

Deno.test("production Supabase project redirects only to the production Worker", () => {
  assertEquals(
    resolveSiteUrlForSupabaseProject("https://lslcprusixcatigmaoza.supabase.co"),
    "https://aqarat-luqta.sniber699.workers.dev/",
    "production project destination",
  );
});

Deno.test("unknown Supabase projects fail closed", () => {
  assertEquals(
    resolveSiteUrlForSupabaseProject("https://unknown-project.supabase.co"),
    null,
    "unknown project destination",
  );
});

Deno.test("malformed, non-HTTPS, and URL-injected project values fail closed", () => {
  for (const value of [
    "not-a-url",
    "http://aapduimdllxsqgohmnad.supabase.co",
    "https://user:pass@aapduimdllxsqgohmnad.supabase.co",
    "https://aapduimdllxsqgohmnad.supabase.co.evil.example",
    "https://aapduimdllxsqgohmnad.supabase.co/path",
  ]) {
    assertEquals(resolveSiteUrlForSupabaseProject(value), null, value);
  }
});

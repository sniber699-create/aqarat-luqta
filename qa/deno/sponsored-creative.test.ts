import { validateSponsoredCreativeMetadata as validate } from "../../supabase/functions/sponsored-ads-api/sponsored-creative.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

Deno.test("accepts supported image MIME and a non-empty file within 10 MiB", () => {
  assert(validate({ contentType: "image/jpeg", size: 1024 }, "image").valid, "valid JPEG should pass");
  assert(validate({ contentType: "image/png", size: 10 * 1024 * 1024 }, "image").valid, "10 MiB image should pass");
});

Deno.test("accepts supported video MIME", () => {
  assert(validate({ contentType: "video/mp4", size: 4096 }, "video").valid, "MP4 should pass");
  assert(validate({ contentType: "video/webm", size: "4096" }, "video").valid, "WebM should pass");
});

Deno.test("rejects unsupported or mismatched MIME types", () => {
  assert(!validate({ contentType: "image/gif", size: 100 }, "image").valid, "GIF should fail");
  assert(!validate({ contentType: "application/octet-stream", size: 100 }, "image").valid, "generic MIME should fail");
  assert(!validate({ contentType: "video/mp4", size: 100 }, "image").valid, "video cannot satisfy image creative");
  assert(!validate({ contentType: "image/png", size: 100 }, "video").valid, "image cannot satisfy video creative");
});

Deno.test("rejects missing, empty, negative, non-finite and oversized files", () => {
  assert(!validate(null, "image").valid, "missing metadata should fail");
  assert(!validate({ contentType: "image/png", size: 0 }, "image").valid, "empty file should fail");
  assert(!validate({ contentType: "image/png", size: -1 }, "image").valid, "negative size should fail");
  assert(!validate({ contentType: "image/png", size: "not-a-size" }, "image").valid, "invalid size should fail");
  assert(!validate({ contentType: "image/png", size: 10 * 1024 * 1024 + 1 }, "image").valid, "oversized file should fail");
});

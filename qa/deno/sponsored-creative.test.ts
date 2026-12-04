import { inferSponsoredCreativeType as infer, validateSponsoredCreativeMetadata as validate } from "../../supabase/functions/sponsored-ads-api/sponsored-creative.ts";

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


Deno.test("infers legacy sponsored upload type from declared MIME", () => {
  assert(infer("image/jpeg") === "image", "legacy JPEG upload should infer image");
  assert(infer("video/mp4") === "video", "legacy MP4 upload should infer video");
  assert(infer("image/webp", "image") === "image", "new UI image declaration should pass");
  assert(infer("video/webm", "video") === "video", "new UI video declaration should pass");
});

Deno.test("rejects declared sponsored type that conflicts with MIME", () => {
  assert(infer("video/mp4", "image") === null, "video cannot be declared as image");
  assert(infer("image/png", "video") === null, "image cannot be declared as video");
  assert(infer("application/octet-stream") === null, "generic MIME must not infer a type");
  assert(infer("image/jpeg", "text") === null, "text is not an upload type");
});

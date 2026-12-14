export type StoredCreativeInfo = {
  contentType?: string | null;
  size?: number | string | null;
} | null | undefined;

export function validateSponsoredCreativeMetadata(
  info: StoredCreativeInfo,
  creativeType: string,
): { valid: boolean } {
  if (!info) return { valid: false };

  const contentType = String(info.contentType || "").trim().toLowerCase();
  const size = Number(info.size ?? 0);
  const allowedByType: Record<string, readonly string[]> = {
    image: ["image/jpeg", "image/png", "image/webp"],
    video: ["video/mp4", "video/webm"],
  };
  const allowed = allowedByType[creativeType] || [];

  return {
    valid: allowed.includes(contentType)
      && Number.isFinite(size)
      && size > 0
      && size <= 10 * 1024 * 1024,
  };
}


export function inferSponsoredCreativeType(
  contentType: string,
  declaredType?: string | null,
): "image" | "video" | null {
  const mime = String(contentType || "").trim().toLowerCase();
  const declared = String(declaredType || "").trim().toLowerCase();
  const inferred = mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
    ? "video"
    : null;

  if (declared && declared !== "image" && declared !== "video") return null;
  if (declared && declared !== inferred) return null;
  return declared ? declared as "image" | "video" : inferred;
}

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

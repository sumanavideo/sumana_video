export interface VideoVariant {
  id: string;
  label: string;
  rank: number;
  sizeBytes: number;
  mimeType: string;
}

export interface VideoItem {
  key: string;
  title: string;
  thumbName: string;
  primaryId: string;
  durationMs: number;
  variants: VideoVariant[];
}

interface DriveRawFile {
  id: string;
  name: string;
  size?: string;
  mimeType?: string;
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string;
  };
}

const QUALITY_REGEX =
  /[\s_-]*[\[(]?(2160p|4k|1440p|1080p|720p|480p|360p|240p)[\])]?\s*$/i;

function parseQualityRank(
  label: string,
  height?: number
): { label: string; rank: number } {
  const lower = label.toLowerCase();
  if (lower.includes("2160") || lower.includes("4k")) return { label: "1080p", rank: 1080 };
  if (lower.includes("1440")) return { label: "1080p", rank: 1080 };
  if (lower.includes("1080")) return { label: "1080p", rank: 1080 };
  if (lower.includes("720")) return { label: "720p", rank: 720 };
  if (lower.includes("480")) return { label: "480p", rank: 480 };
  if (lower.includes("360")) return { label: "360p", rank: 360 };
  if (lower.includes("240")) return { label: "240p", rank: 240 };

  if (height) {
    if (height >= 1000) return { label: "1080p", rank: 1080 };
    if (height >= 650) return { label: "720p", rank: 720 };
    if (height >= 420) return { label: "480p", rank: 480 };
    if (height >= 300) return { label: "360p", rank: 360 };
    return { label: "240p", rank: 240 };
  }
  return { label: "1080p", rank: 1080 };
}

export function groupDriveVideos(files: DriveRawFile[]): VideoItem[] {
  const map = new Map<string, VideoItem>();

  for (const file of files) {
    const nameWithoutExt = file.name.replace(/\.[^/.]+$/, "").trim();
    const match = nameWithoutExt.match(QUALITY_REGEX);
    const rawBase = match
      ? nameWithoutExt.replace(QUALITY_REGEX, "").trim()
      : nameWithoutExt;

    const cleanTitle = rawBase.replace(/[_\s]+/g, " ").trim();
    const key = cleanTitle.toLowerCase();
    const thumbName = cleanTitle.replace(/\s+/g, "_");

    const parsed = parseQualityRank(
      match ? match[1] : "",
      file.videoMediaMetadata?.height
    );

    const variant: VideoVariant = {
      id: file.id,
      label: parsed.label,
      rank: parsed.rank,
      sizeBytes: Number(file.size || 0),
      mimeType: file.mimeType || "video/mp4",
    };

    const existing = map.get(key);
    const durationMs = Number(file.videoMediaMetadata?.durationMillis || 0);

    if (!existing) {
      map.set(key, {
        key,
        title: cleanTitle,
        thumbName,
        primaryId: file.id,
        durationMs,
        variants: [variant],
      });
    } else {
      const sameRankIdx = existing.variants.findIndex((v) => v.rank === variant.rank);
      if (sameRankIdx === -1) {
        existing.variants.push(variant);
      } else if (variant.sizeBytes > 0 && existing.variants[sameRankIdx].sizeBytes === 0) {
        existing.variants[sameRankIdx] = variant;
      }
      if (!existing.durationMs && durationMs) existing.durationMs = durationMs;
    }
  }

  return Array.from(map.values())
    .map((item) => {
      item.variants.sort((a, b) => b.rank - a.rank);
      item.primaryId = item.variants[0].id;
      return item;
    })
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
}

export function getDirectStreamUrl(fileId: string): string {
  const apiKey = process.env.NEXT_PUBLIC_DRIVE_API_KEY || "";
  return `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${apiKey}`;
}

export function getLocalThumbnailUrl(thumbName: string): string {
  return `/thumbnails/${thumbName}.jpg`;
}

export function getDriveThumbnailUrl(fileId: string): string {
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w640`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return "";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}
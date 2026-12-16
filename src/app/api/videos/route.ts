import { NextResponse } from "next/server";
import { groupDriveVideos } from "@/lib/drive";

export async function GET() {
  const apiKey = process.env.NEXT_PUBLIC_DRIVE_API_KEY;
  const folderId = process.env.NEXT_PUBLIC_DRIVE_FOLDER_ID;

  if (!apiKey || !folderId) {
    return NextResponse.json(
      { error: "Missing NEXT_PUBLIC_DRIVE_API_KEY or NEXT_PUBLIC_DRIVE_FOLDER_ID in .env.local" },
      { status: 500 }
    );
  }

  const q = encodeURIComponent(
    `'${folderId}' in parents and mimeType contains 'video/' and trashed = false`
  );
  const fields = encodeURIComponent(
    "files(id,name,size,mimeType,videoMediaMetadata(width,height,durationMillis))"
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=name_natural&key=${apiKey}`;

  try {
    const res = await fetch(url, { next: { revalidate: 60 } });
    const data = await res.json();

    if (!res.ok) {
      return NextResponse.json(
        { error: data.error?.message || "Google Drive API error" },
        { status: res.status }
      );
    }

    const videos = groupDriveVideos(data.files || []);
    return NextResponse.json({ videos });
  } catch {
    return NextResponse.json({ error: "Failed to reach Google Drive API" }, { status: 500 });
  }
}
"use client";

import React, { useEffect, useState, useCallback } from "react";
import { ArrowLeft, Play, RefreshCw, Film } from "lucide-react";
import {
  VideoItem,
  formatTime,
  getDriveThumbnailUrl,
  getLocalThumbnailUrl,
} from "@/lib/drive";
import VideoPlayer from "./VideoPlayer";

function VideoThumb({
  video,
  index,
  compact = false,
}: {
  video: VideoItem;
  index: number;
  compact?: boolean;
}) {
  const [stage, setStage] = useState<"local" | "drive" | "placeholder">("local");

  useEffect(() => {
    setStage("local");
  }, [video.key]);

  if (stage === "placeholder") {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#191919] via-[#101010] to-[#080808] flex flex-col items-center justify-center gap-1 select-none">
        <Film className={compact ? "w-4 h-4 text-neutral-500" : "w-5 h-5 text-neutral-500"} />
        <span className="font-mono text-[10px] tracking-widest text-neutral-500">
          {String(index + 1).padStart(2, "0")}
        </span>
      </div>
    );
  }

  const src =
    stage === "local"
      ? getLocalThumbnailUrl(video.thumbName)
      : getDriveThumbnailUrl(video.primaryId);

  return (
    <img
      src={src}
      alt={video.title}
      loading="lazy"
      onError={() => setStage((s) => (s === "local" ? "drive" : "placeholder"))}
      className="w-full h-full object-cover"
    />
  );
}

export default function LibraryApp() {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dataSaver, setDataSaver] = useState(false);
  const [resumeMap, setResumeMap] = useState<Record<string, number>>({});

  useEffect(() => {
    const saved = localStorage.getItem("sumana_data_saver");
    if (saved === "1") setDataSaver(true);
  }, []);

  const handleToggleDataSaver = useCallback((next: boolean) => {
    setDataSaver(next);
    localStorage.setItem("sumana_data_saver", next ? "1" : "0");
  }, []);

  const refreshResumeProgress = useCallback((list: VideoItem[]) => {
    const nextMap: Record<string, number> = {};
    for (const v of list) {
      const pos = Number(localStorage.getItem(`vp_pos_${v.key}`) || 0);
      if (pos > 3 && v.durationMs > 0) {
        nextMap[v.key] = Math.min(100, (pos / (v.durationMs / 1000)) * 100);
      }
    }
    setResumeMap(nextMap);
  }, []);

  const fetchVideos = useCallback(
    async (isManual = false) => {
      try {
        if (isManual) setRefreshing(true);
        else setLoading(true);
        setError(null);

        const res = await fetch("/api/videos", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load videos");

        const list: VideoItem[] = data.videos || [];
        setVideos(list);
        refreshResumeProgress(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load library");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [refreshResumeProgress]
  );

  useEffect(() => {
    fetchVideos(false);
  }, [fetchVideos]);

  const activeVideo = activeIndex !== null ? videos[activeIndex] ?? null : null;
  const hasNext = activeIndex !== null && activeIndex < videos.length - 1;

  const openVideo = (idx: number) => {
    setActiveIndex(idx);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleClosePlayer = () => {
    refreshResumeProgress(videos);
    setActiveIndex(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  return (
    <div className="min-h-screen w-full bg-black text-white flex justify-center">
      {/* Permanent Mobile App Frame (430px centered on laptop/PC) */}
      <div className="w-full max-w-[430px] min-h-screen bg-[#080808] sm:border-x sm:border-white/10 flex flex-col">
        {/* Compact YouTube-Style Top Bar */}
        <header className="sticky top-0 z-40 h-12 px-3.5 bg-[#080808]/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between">
          {activeVideo ? (
            <button
              type="button"
              onClick={handleClosePlayer}
              className="flex items-center gap-2 text-[13px] font-medium text-white active:scale-95 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Library</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="w-6 h-5 rounded-[5px] bg-white text-black flex items-center justify-center">
                <Play className="w-3 h-3 fill-current ml-0.5" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-white">
                Sumana
              </span>
            </div>
          )}

          {activeVideo ? (
            <span className="text-[11px] font-mono text-neutral-400">
              {String((activeIndex ?? 0) + 1).padStart(2, "0")} /{" "}
              {String(videos.length).padStart(2, "0")}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => fetchVideos(true)}
              disabled={refreshing}
              className="p-1.5 rounded-full text-neutral-300 hover:bg-white/10 active:scale-90 transition"
              aria-label="Refresh videos"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          )}
        </header>

        {/* Watch View */}
        {activeVideo ? (
          <main className="flex-1 flex flex-col animate-fade-in">
            {/* Pinned Player */}
            <div className="sticky top-12 z-30 bg-black border-b border-white/10">
              <VideoPlayer
                video={activeVideo}
                dataSaver={dataSaver}
                onToggleDataSaver={handleToggleDataSaver}
                hasNext={hasNext}
                onNext={() => {
                  if (hasNext && activeIndex !== null) setActiveIndex(activeIndex + 1);
                }}
              />
            </div>

            {/* Video Title Bar */}
            <div className="px-3.5 py-3 border-b border-white/10">
              <h1 className="text-[15px] font-semibold leading-snug text-white">
                {activeVideo.title}
              </h1>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                Sumana · {activeVideo.durationMs ? formatTime(activeVideo.durationMs / 1000) : "Video"} · {activeVideo.variants.length} qualities
              </p>
            </div>

            {/* Up Next Queue (1 -> 2 -> 3 -> 4) */}
            <section className="px-3.5 py-3 space-y-2.5 pb-10">
              <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                Up next
              </p>

              <div className="space-y-2.5">
                {videos.map((item, idx) => {
                  const isCurrent = idx === activeIndex;
                  return (
                    <button
                      type="button"
                      key={item.key}
                      onClick={() => openVideo(idx)}
                      className={`w-full flex items-start gap-2.5 p-1.5 rounded-xl text-left transition active:scale-[0.985] ${
                        isCurrent
                          ? "bg-white/10 ring-1 ring-white/20"
                          : "hover:bg-white/5"
                      }`}
                    >
                      <div className="relative w-32 aspect-video rounded-lg overflow-hidden bg-[#141414] shrink-0">
                        <VideoThumb video={item} index={idx} compact />
                        {item.durationMs > 0 && (
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white leading-none">
                            {formatTime(item.durationMs / 1000)}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="text-[13px] font-medium text-white truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-0.5">
                          Part {idx + 1} · {isCurrent ? "Playing" : `${item.variants.length} qualities`}
                        </p>
                      </div>

                      {isCurrent && (
                        <div className="flex items-end gap-[2px] h-3 self-center pr-1">
                          <span className="w-[2px] h-full bg-white rounded-full animate-eq-1" />
                          <span className="w-[2px] h-full bg-white rounded-full animate-eq-2" />
                          <span className="w-[2px] h-full bg-white rounded-full animate-eq-3" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          </main>
        ) : (
          /* Home Feed: Clean YouTube Mobile Cards (Play Nothing by Default) */
          <main className="flex-1 pb-10">
            {error && (
              <div className="m-3.5 p-3.5 rounded-xl bg-[#121212] border border-white/15 text-center space-y-2.5 animate-fade-in">
                <p className="text-xs text-neutral-300">{error}</p>
                <button
                  type="button"
                  onClick={() => fetchVideos(true)}
                  className="px-4 py-1.5 rounded-lg bg-white text-black text-xs font-semibold active:scale-95 transition"
                >
                  Retry
                </button>
              </div>
            )}

            {loading ? (
              <div className="divide-y divide-white/5">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="pb-4">
                    <div className="w-full aspect-video skeleton-shimmer" />
                    <div className="flex items-center gap-2.5 px-3.5 pt-2.5">
                      <div className="w-8 h-8 rounded-full skeleton-shimmer shrink-0" />
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 w-32 rounded skeleton-shimmer" />
                        <div className="h-2.5 w-24 rounded skeleton-shimmer" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-5 pt-2">
                {videos.map((video, idx) => {
                  const pct = resumeMap[video.key] || 0;
                  return (
                    <button
                      type="button"
                      key={video.key}
                      onClick={() => openVideo(idx)}
                      style={{ animationDelay: `${idx * 60}ms` }}
                      className="w-full text-left block animate-fade-up active:opacity-85 transition"
                    >
                      {/* Clean Edge-to-Edge YouTube Thumbnail (No oversized center play icon) */}
                      <div className="relative w-full aspect-video bg-[#141414] overflow-hidden">
                        <VideoThumb video={video} index={idx} />

                        {video.durationMs > 0 && (
                          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono text-white leading-none">
                            {formatTime(video.durationMs / 1000)}
                          </span>
                        )}

                        {pct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                            <div
                              className="h-full bg-white"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {/* YouTube Mobile Metadata Row */}
                      <div className="px-3.5 pt-2.5 flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#1a1a1a] border border-white/10 flex items-center justify-center text-[11px] font-mono text-neutral-300 shrink-0">
                          {String(idx + 1).padStart(2, "0")}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-[14px] font-medium leading-snug text-white truncate">
                            {video.title}
                          </h2>
                          <p className="text-[11px] text-neutral-400 mt-0.5">
                            Sumana · {video.variants.length} qualities · 360p default
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </main>
        )}
      </div>
    </div>
  );
}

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
      <div className="w-full h-full bg-gradient-to-br from-[#1b1b1b] via-[#101010] to-[#070707] flex flex-col items-center justify-center gap-1.5 select-none">
        <Film className={compact ? "w-5 h-5 text-neutral-500" : "w-7 h-7 text-neutral-500"} />
        <span
          className={`font-mono tracking-widest text-neutral-400 ${
            compact ? "text-[10px]" : "text-xs"
          }`}
        >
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
      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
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

  const handleClosePlayer = () => {
    refreshResumeProgress(videos);
    setActiveIndex(null);
  };

  return (
    <div className="min-h-dvh w-full bg-black text-white flex justify-center overflow-x-hidden">
      {/* Permanent Mobile-First App Shell (430px centered on laptop/PC) */}
      <div className="w-full max-w-[430px] min-h-dvh bg-[#060606] sm:border-x sm:border-white/10 flex flex-col relative">
        {/* Top App Bar */}
        <header className="sticky top-0 z-40 h-14 px-4 bg-[#060606]/85 backdrop-blur-xl border-b border-white/10 flex items-center justify-between">
          {activeVideo ? (
            <button
              onClick={handleClosePlayer}
              className="flex items-center gap-2 text-sm font-medium text-white active:scale-95 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Library</span>
            </button>
          ) : (
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white text-black flex items-center justify-center">
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              </div>
              <div className="leading-tight">
                <h1 className="text-sm font-semibold tracking-tight text-white">Sumana</h1>
                <p className="text-[10px] font-mono text-neutral-500">
                  {loading ? "SYNCING" : `${videos.length} VIDEOS`}
                </p>
              </div>
            </div>
          )}

          {activeVideo ? (
            <span className="text-[11px] font-mono text-neutral-400">
              {String((activeIndex ?? 0) + 1).padStart(2, "0")} /{" "}
              {String(videos.length).padStart(2, "0")}
            </span>
          ) : (
            <button
              onClick={() => fetchVideos(true)}
              disabled={refreshing}
              className="p-2 rounded-full bg-white/5 border border-white/10 text-neutral-200 hover:bg-white/10 active:scale-90 transition"
              aria-label="Refresh videos"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          )}
        </header>

        {/* Main Content */}
        {activeVideo ? (
          <main className="flex-1 flex flex-col animate-view-in">
            {/* Pinned Player */}
            <div className="sticky top-14 z-30 bg-black border-b border-white/10">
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

            {/* Now Playing Info */}
            <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-white">
                  {activeVideo.title}
                </h2>
                <p className="text-xs text-neutral-400 mt-0.5 font-mono">
                  {activeVideo.durationMs
                    ? formatTime(activeVideo.durationMs / 1000)
                    : "Stream"}
                  {" · "}
                  {activeVideo.variants.length} qualities
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white text-black text-[10px] font-semibold tracking-wide uppercase">
                Playing
              </span>
            </div>

            {/* Playlist Queue (1 -> 2 -> 3 -> 4) */}
            <section className="px-4 py-4 space-y-2.5 flex-1">
              <p className="text-[11px] font-mono uppercase tracking-widest text-neutral-500">
                Playlist · 1 to {videos.length}
              </p>

              <div className="space-y-2">
                {videos.map((item, idx) => {
                  const isCurrent = idx === activeIndex;
                  return (
                    <button
                      key={item.key}
                      onClick={() => setActiveIndex(idx)}
                      className={`group w-full flex items-center gap-3 p-2 rounded-2xl border text-left transition-all active:scale-[0.98] ${
                        isCurrent
                          ? "bg-white/10 border-white/30"
                          : "bg-[#0e0e0e] border-white/5 hover:border-white/15"
                      }`}
                    >
                      <div className="relative w-28 aspect-video rounded-xl overflow-hidden bg-[#161616] shrink-0">
                        <VideoThumb video={item} index={idx} compact />
                        {item.durationMs > 0 && (
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white">
                            {formatTime(item.durationMs / 1000)}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-neutral-500">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <p className="text-sm font-medium text-white truncate">
                            {item.title}
                          </p>
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-1">
                          {isCurrent ? "Now playing" : "Tap to play"}
                        </p>
                      </div>

                      {isCurrent && (
                        <div className="flex items-end gap-[2px] h-3.5 pr-1.5">
                          <span className="w-[2.5px] h-full bg-white rounded-full animate-eq-1" />
                          <span className="w-[2.5px] h-full bg-white rounded-full animate-eq-2" />
                          <span className="w-[2.5px] h-full bg-white rounded-full animate-eq-3" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          </main>
        ) : (
          /* Default Home Screen: Play Nothing, Show Only 4 Video Cards */
          <main className="flex-1 px-4 py-4 space-y-4">
            {error && (
              <div className="p-4 rounded-2xl bg-[#111111] border border-white/15 text-center space-y-3 animate-fade-in">
                <p className="text-xs text-neutral-300">{error}</p>
                <button
                  onClick={() => fetchVideos(true)}
                  className="px-4 py-2 rounded-xl bg-white text-black text-xs font-semibold active:scale-95 transition"
                >
                  Retry
                </button>
              </div>
            )}

            {loading ? (
              <div className="space-y-4">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="space-y-2.5">
                    <div className="w-full aspect-video rounded-2xl skeleton-shimmer" />
                    <div className="flex items-center justify-between px-1">
                      <div className="h-3.5 w-24 rounded skeleton-shimmer" />
                      <div className="h-3 w-14 rounded skeleton-shimmer" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4 pb-8">
                {videos.map((video, idx) => {
                  const pct = resumeMap[video.key] || 0;
                  return (
                    <button
                      key={video.key}
                      onClick={() => setActiveIndex(idx)}
                      style={{ animationDelay: `${idx * 75}ms` }}
                      className="group w-full text-left block animate-fade-up active:scale-[0.985] transition-transform"
                    >
                      <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-[#121212] border border-white/10">
                        <VideoThumb video={video} index={idx} />

                        {/* Subtle bottom gradient */}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />

                        {/* Episode Badge */}
                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-sm border border-white/15 text-[10px] font-mono text-neutral-200">
                          {String(idx + 1).padStart(2, "0")}
                        </span>

                        {/* Center Play Glyph */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-12 h-12 rounded-full bg-white/90 text-black flex items-center justify-center shadow-lg transition-transform duration-300 group-hover:scale-110">
                            <Play className="w-5 h-5 fill-current ml-0.5" />
                          </div>
                        </div>

                        {/* Duration */}
                        {video.durationMs > 0 && (
                          <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 text-[11px] font-mono text-white">
                            {formatTime(video.durationMs / 1000)}
                          </span>
                        )}

                        {/* Resume Bar */}
                        {pct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
                            <div
                              className="h-full bg-white"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="mt-2.5 px-1 flex items-center justify-between">
                        <h2 className="text-sm font-semibold tracking-tight text-white">
                          {video.title}
                        </h2>
                        <span className="text-[11px] font-mono text-neutral-500">
                          {video.variants.length} resolutions
                        </span>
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
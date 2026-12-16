"use client";

import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  Play,
  Pause,
  SkipForward,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Settings,
  Maximize,
  Minimize,
  Loader2,
  Check,
  ChevronRight,
  ChevronLeft,
  Lock,
  Unlock,
  Gauge,
  SlidersHorizontal,
  Wifi,
  X,
} from "lucide-react";
import {
  VideoItem,
  VideoVariant,
  formatBytes,
  formatTime,
  getDirectStreamUrl,
} from "@/lib/drive";

interface VideoPlayerProps {
  video: VideoItem;
  dataSaver: boolean;
  onToggleDataSaver: (next: boolean) => void;
  hasNext: boolean;
  onNext: () => void;
}

interface QualityOption {
  label: string;
  rank: number;
  variant: VideoVariant | null;
}

const QUALITY_TIERS = [
  { label: "1080p", rank: 1080 },
  { label: "720p", rank: 720 },
  { label: "480p", rank: 480 },
  { label: "360p", rank: 360 },
  { label: "240p", rank: 240 },
] as const;

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export default function VideoPlayer({
  video,
  dataSaver,
  onToggleDataSaver,
  hasNext,
  onNext,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; side: "left" | "right" | "center" }>({
    time: 0,
    side: "center",
  });
  const pendingSeekRef = useRef<{ time: number; rate: number; play: boolean } | null>(null);

  const qualityOptions = useMemo<QualityOption[]>(() => {
    return QUALITY_TIERS.map((tier) => {
      const matched =
        video.variants.find(
          (v) =>
            v.rank === tier.rank ||
            v.label.toLowerCase() === tier.label.toLowerCase()
        ) || null;
      return { ...tier, variant: matched };
    });
  }, [video.variants]);

  const resolveVariantForTier = useCallback(
    (tierLabel: string): { label: string; variant: VideoVariant } => {
      const exact = qualityOptions.find((q) => q.label === tierLabel && q.variant);
      if (exact?.variant) return { label: exact.label, variant: exact.variant };

      // Fallback order centered around 360p or 240p
      const fallbackOrder =
        tierLabel === "240p"
          ? ["240p", "360p", "480p", "720p", "1080p"]
          : ["360p", "480p", "240p", "720p", "1080p"];

      for (const label of fallbackOrder) {
        const hit = qualityOptions.find((q) => q.label === label && q.variant);
        if (hit?.variant) return { label: hit.label, variant: hit.variant };
      }
      return {
        label: video.variants[0].label,
        variant: video.variants[0],
      };
    },
    [qualityOptions, video.variants]
  );

  const initialResolved = resolveVariantForTier(dataSaver ? "240p" : "360p");
  const [selectedQuality, setSelectedQuality] = useState<string>(initialResolved.label);
  const [activeVariant, setActiveVariant] = useState<VideoVariant>(initialResolved.variant);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationMs ? video.durationMs / 1000 : 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [showControls, setShowControls] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsMenu, setSettingsMenu] = useState<"closed" | "main" | "speed" | "quality">(
    "closed"
  );
  const [seekRipple, setSeekRipple] = useState<{
    id: number;
    side: "left" | "right";
    label: string;
  } | null>(null);

  // Reset cleanly whenever switching to another video (1 -> 2 -> 3 -> 4)
  useEffect(() => {
    const resolved = resolveVariantForTier(dataSaver ? "240p" : "360p");
    setSelectedQuality(resolved.label);
    setActiveVariant(resolved.variant);
    setStreamError(null);
    setIsBuffering(true);
    setCurrentTime(0);
    setBufferedPct(0);
    setDuration(video.durationMs ? video.durationMs / 1000 : 0);
    setSettingsMenu("closed");
    setIsLocked(false);

    const saved = Number(localStorage.getItem(`vp_pos_${video.key}`) || 0);
    pendingSeekRef.current = { time: saved > 3 ? saved : 0, rate: playbackRate, play: true };
  }, [video.key]);

  // Persist watch progress
  useEffect(() => {
    if (currentTime <= 2) return;
    const t = setTimeout(() => {
      localStorage.setItem(`vp_pos_${video.key}`, String(Math.floor(currentTime)));
    }, 1500);
    return () => clearTimeout(t);
  }, [currentTime, video.key]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const resetHideTimer = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setShowControls(true);
    if (isPlaying && settingsMenu === "closed") {
      hideTimerRef.current = setTimeout(() => setShowControls(false), 2800);
    }
  }, [isPlaying, settingsMenu]);

  useEffect(() => {
    if (isPlaying && settingsMenu === "closed") {
      hideTimerRef.current = setTimeout(() => setShowControls(false), 2800);
    } else {
      setShowControls(true);
    }
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, settingsMenu]);

  const switchQualityTier = useCallback(
    (tierLabel: string) => {
      const resolved = resolveVariantForTier(tierLabel);
      setSelectedQuality(resolved.label);

      if (resolved.variant.id !== activeVariant.id) {
        const el = videoRef.current;
        pendingSeekRef.current = {
          time: el ? el.currentTime : currentTime,
          rate: playbackRate,
          play: el ? !el.paused : true,
        };
        setStreamError(null);
        setIsBuffering(true);
        setActiveVariant(resolved.variant);
      }
    },
    [activeVariant.id, currentTime, playbackRate, resolveVariantForTier]
  );

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
    resetHideTimer();
  }, [resetHideTimer]);

  const seekBy = useCallback(
    (delta: number) => {
      const el = videoRef.current;
      if (!el) return;
      const target = Math.max(0, Math.min(el.duration || duration, el.currentTime + delta));
      el.currentTime = target;
      setCurrentTime(target);
      setSeekRipple({
        id: Date.now(),
        side: delta < 0 ? "left" : "right",
        label: `${Math.abs(delta)}s`,
      });
      setTimeout(() => setSeekRipple(null), 500);
      resetHideTimer();
    },
    [duration, resetHideTimer]
  );

  const toggleMute = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const node = containerRef.current;
    if (!node) return;
    try {
      if (!document.fullscreenElement) {
        await node.requestFullscreen();
        const orientation = screen.orientation as unknown as {
          lock?: (o: string) => Promise<void>;
        };
        await orientation?.lock?.("landscape").catch(() => {});
      } else {
        await document.exitFullscreen();
        const orientation = screen.orientation as unknown as { unlock?: () => void };
        orientation?.unlock?.();
      }
    } catch {
      // Safe fallback
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (e.code === "Space" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, seekBy, toggleMute, toggleFullscreen]);

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (settingsMenu !== "closed") {
      setSettingsMenu("closed");
      return;
    }
    if (isLocked) {
      setShowControls((prev) => !prev);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const side: "left" | "right" | "center" =
      ratio < 0.32 ? "left" : ratio > 0.68 ? "right" : "center";
    const now = Date.now();

    if (
      now - lastTapRef.current.time < 280 &&
      lastTapRef.current.side === side &&
      side !== "center"
    ) {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      lastTapRef.current = { time: 0, side: "center" };
      seekBy(side === "left" ? -10 : 10);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = setTimeout(() => {
      setShowControls((prev) => !prev);
    }, 220);
  };

  const selectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setSettingsMenu("closed");
  };

  const selectQuality = (option: QualityOption) => {
    if (!option.variant) return;
    if (option.label === "240p" && !dataSaver) onToggleDataSaver(true);
    if (option.label !== "240p" && dataSaver) onToggleDataSaver(false);
    switchQualityTier(option.label);
    setSettingsMenu("closed");
  };

  const handleDataSaverSwitch = () => {
    const next = !dataSaver;
    onToggleDataSaver(next);
    switchQualityTier(next ? "240p" : "360p");
    setSettingsMenu("closed");
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      <div
        ref={containerRef}
        onMouseMove={resetHideTimer}
        className="relative w-full aspect-video bg-black overflow-hidden select-none"
      >
        <video
          key={activeVariant.id}
          ref={videoRef}
          src={getDirectStreamUrl(activeVariant.id)}
          playsInline
          preload={dataSaver ? "none" : "metadata"}
          className="w-full h-full bg-black object-contain"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setDuration(el.duration || duration);
            el.muted = isMuted;
            if (pendingSeekRef.current) {
              const { time, rate, play } = pendingSeekRef.current;
              el.playbackRate = rate;
              if (time > 0 && time < el.duration - 2) el.currentTime = time;
              if (play) el.play().catch(() => {});
              pendingSeekRef.current = null;
            }
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onProgress={(e) => {
            const el = e.currentTarget;
            if (el.buffered.length > 0 && el.duration > 0) {
              const end = el.buffered.end(el.buffered.length - 1);
              setBufferedPct(Math.min(100, (end / el.duration) * 100));
            }
          }}
          onPlay={() => {
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onPause={() => setIsPlaying(false)}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onEnded={() => {
            localStorage.removeItem(`vp_pos_${video.key}`);
            if (hasNext) onNext();
          }}
          onError={() => {
            setIsBuffering(false);
            setStreamError("Unable to load stream. Check your network or switch quality.");
          }}
        />

        {/* Gesture Surface */}
        <div onClick={handleSurfaceClick} className="absolute inset-0 z-10" />

        {/* Double-Tap Seek Ripple */}
        {seekRipple && (
          <div
            key={seekRipple.id}
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center w-20 h-20 rounded-full bg-white/15 backdrop-blur-md text-white animate-pop-burst ${
              seekRipple.side === "left" ? "left-7" : "right-7"
            }`}
          >
            {seekRipple.side === "left" ? (
              <RotateCcw className="w-5 h-5 mb-0.5" />
            ) : (
              <RotateCw className="w-5 h-5 mb-0.5" />
            )}
            <span className="text-[11px] font-semibold tracking-tight">
              {seekRipple.side === "left" ? `-${seekRipple.label}` : `+${seekRipple.label}`}
            </span>
          </div>
        )}

        {/* Buffering Spinner */}
        {isBuffering && !streamError && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
            <Loader2 className="w-9 h-9 text-white animate-spin" />
          </div>
        )}

        {/* Stream Error Overlay */}
        {streamError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/90 animate-fade-in">
            <div className="max-w-xs w-full bg-[#111111] border border-white/15 rounded-2xl p-4 text-center space-y-3">
              <p className="text-xs text-neutral-300 leading-relaxed">{streamError}</p>
              <button
                onClick={() => {
                  setStreamError(null);
                  setIsBuffering(true);
                  videoRef.current?.load();
                  videoRef.current?.play().catch(() => {});
                }}
                className="w-full py-2.5 rounded-xl bg-white text-black text-xs font-semibold active:scale-95 transition"
              >
                Retry Stream
              </button>
            </div>
          </div>
        )}

        {/* Screen Lock Pill */}
        {isLocked && showControls && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsLocked(false);
              resetHideTimer();
            }}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-black/85 border border-white/25 text-xs font-medium text-white animate-fade-in active:scale-95 transition"
          >
            <Unlock className="w-3.5 h-3.5" />
            Tap to Unlock
          </button>
        )}

        {/* Top Quality Pill */}
        {!isLocked && showControls && !streamError && (
          <div className="pointer-events-none absolute top-2.5 left-3 right-3 z-20 flex items-center justify-between animate-fade-in">
            <span className="px-2 py-0.5 rounded-md bg-black/70 border border-white/15 text-[10px] font-mono tracking-wide text-neutral-200">
              {selectedQuality}
              {dataSaver ? " · SAVER" : ""}
            </span>
          </div>
        )}

        {/* Center Play / Seek Controls */}
        {!isLocked && showControls && !streamError && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-8 bg-black/25 animate-fade-in">
            <button
              onClick={(e) => {
                e.stopPropagation();
                seekBy(-10);
              }}
              className="pointer-events-auto p-2.5 rounded-full bg-black/55 border border-white/15 text-white active:scale-90 transition"
              aria-label="Rewind 10 seconds"
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              className="pointer-events-auto w-14 h-14 rounded-full bg-white text-black flex items-center justify-center shadow-[0_0_24px_rgba(255,255,255,0.28)] active:scale-90 transition"
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                seekBy(10);
              }}
              className="pointer-events-auto p-2.5 rounded-full bg-black/55 border border-white/15 text-white active:scale-90 transition"
              aria-label="Fast forward 10 seconds"
            >
              <RotateCw className="w-5 h-5" />
            </button>
          </div>
        )}

        {/* Bottom Scrubber & Controls */}
        {!isLocked && showControls && !streamError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/65 to-transparent pt-7 pb-2 px-3 space-y-1 animate-fade-in"
          >
            <div className="relative flex items-center h-4">
              <div className="absolute inset-x-0 h-[3px] rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-white/40 transition-all duration-300"
                  style={{ width: `${bufferedPct}%` }}
                />
              </div>
              <div
                className="pointer-events-none absolute left-0 h-[3px] rounded-full bg-white"
                style={{ width: `${progressPct}%` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.5}
                value={currentTime}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (videoRef.current) videoRef.current.currentTime = val;
                  resetHideTimer();
                }}
                className="vp-scrubber relative z-10 w-full"
              />
            </div>

            <div className="flex items-center justify-between text-white">
              <div className="flex items-center gap-1">
                <button
                  onClick={togglePlay}
                  className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                  aria-label={isPlaying ? "Pause" : "Play"}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                </button>

                {hasNext && (
                  <button
                    onClick={onNext}
                    className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                    aria-label="Next video"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                )}

                <button
                  onClick={toggleMute}
                  className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                  aria-label={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-neutral-400" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>

                <span className="text-[11px] font-mono text-neutral-200 pl-1">
                  {formatTime(currentTime)} <span className="text-neutral-500">/</span>{" "}
                  {formatTime(duration)}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() =>
                    setSettingsMenu((m) => (m === "closed" ? "main" : "closed"))
                  }
                  className={`p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition-transform duration-200 ${
                    settingsMenu !== "closed" ? "rotate-90 bg-white/15" : ""
                  }`}
                  aria-label="Player settings"
                >
                  <Settings className="w-4 h-4" />
                </button>

                <button
                  onClick={toggleFullscreen}
                  className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                  aria-label="Fullscreen"
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" />
                  ) : (
                    <Maximize className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Monochrome Mobile Bottom Sheet for Settings */}
      {settingsMenu !== "closed" && (
        <div
          onClick={() => setSettingsMenu("closed")}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] rounded-t-3xl bg-[#111111] border-t border-x border-white/15 pb-7 pt-2 text-sm text-white max-h-[78dvh] overflow-y-auto animate-sheet-up"
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-2" />

            {settingsMenu === "main" && (
              <div>
                <div className="flex items-center justify-between px-5 py-2.5 border-b border-white/10">
                  <span className="text-xs font-semibold uppercase tracking-widest text-neutral-400">
                    Playback Settings
                  </span>
                  <button
                    onClick={() => setSettingsMenu("closed")}
                    className="p-1 rounded-full bg-white/10 text-neutral-300 active:scale-90 transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <button
                  onClick={() => setSettingsMenu("quality")}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
                >
                  <span className="flex items-center gap-3">
                    <SlidersHorizontal className="w-4 h-4 text-neutral-400" />
                    <span>Quality</span>
                  </span>
                  <span className="flex items-center gap-1 text-neutral-400 text-xs font-mono">
                    {selectedQuality}
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </button>

                <button
                  onClick={() => setSettingsMenu("speed")}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
                >
                  <span className="flex items-center gap-3">
                    <Gauge className="w-4 h-4 text-neutral-400" />
                    <span>Playback speed</span>
                  </span>
                  <span className="flex items-center gap-1 text-neutral-400 text-xs font-mono">
                    {playbackRate === 1 ? "Normal" : `${playbackRate}x`}
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </button>

                <button
                  onClick={handleDataSaverSwitch}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
                >
                  <span className="flex items-center gap-3">
                    <Wifi className="w-4 h-4 text-neutral-400" />
                    <span className="text-left">
                      <span className="block">Data Saver</span>
                      <span className="block text-[11px] text-neutral-500">
                        Forces 240p &amp; disables preloading
                      </span>
                    </span>
                  </span>
                  <span
                    className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                      dataSaver ? "bg-white justify-end" : "bg-neutral-700 justify-start"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full transition-colors ${
                        dataSaver ? "bg-black" : "bg-neutral-300"
                      }`}
                    />
                  </span>
                </button>

                <button
                  onClick={() => {
                    setIsLocked(true);
                    setShowControls(false);
                    setSettingsMenu("closed");
                  }}
                  className="w-full flex items-center justify-between px-5 py-3.5 border-t border-white/10 hover:bg-white/5 active:bg-white/10 transition"
                >
                  <span className="flex items-center gap-3">
                    <Lock className="w-4 h-4 text-neutral-400" />
                    <span>Lock screen</span>
                  </span>
                  <span className="text-neutral-500 text-xs">Tap</span>
                </button>
              </div>
            )}

            {settingsMenu === "quality" && (
              <div>
                <button
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-2 px-4 py-3 border-b border-white/10 text-sm font-semibold hover:bg-white/5"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Quality
                </button>
                {qualityOptions.map((opt) => {
                  const isSelected = selectedQuality === opt.label;
                  const available = opt.variant !== null;
                  return (
                    <button
                      key={opt.label}
                      disabled={!available}
                      onClick={() => selectQuality(opt)}
                      className={`w-full flex items-center justify-between px-5 py-3.5 text-left transition ${
                        available
                          ? "hover:bg-white/5 active:bg-white/10"
                          : "opacity-35 cursor-not-allowed"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={
                            isSelected ? "text-white font-semibold" : "text-neutral-300"
                          }
                        >
                          {opt.label}
                        </span>
                        {opt.label === "360p" && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-neutral-300">
                            Default
                          </span>
                        )}
                        {opt.variant && opt.variant.sizeBytes > 0 && (
                          <span className="text-[11px] font-mono text-neutral-500">
                            {formatBytes(opt.variant.sizeBytes)}
                          </span>
                        )}
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
              </div>
            )}

            {settingsMenu === "speed" && (
              <div>
                <button
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-2 px-4 py-3 border-b border-white/10 text-sm font-semibold hover:bg-white/5"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Playback speed
                </button>
                {SPEED_OPTIONS.map((rate) => {
                  const isSelected = playbackRate === rate;
                  return (
                    <button
                      key={rate}
                      onClick={() => selectSpeed(rate)}
                      className="w-full flex items-center justify-between px-5 py-3 hover:bg-white/5 active:bg-white/10 transition"
                    >
                      <span
                        className={
                          isSelected ? "text-white font-semibold" : "text-neutral-300"
                        }
                      >
                        {rate === 1 ? "Normal" : `${rate}x`}
                      </span>
                      {isSelected && <Check className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
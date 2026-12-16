"use client";

import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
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
  const settingsOpenedAtRef = useRef<number>(0);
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

  // Synced refs prevent stale closures during rapid touch events
  const showControlsRef = useRef(showControls);
  const isPlayingRef = useRef(isPlaying);
  const settingsMenuRef = useRef(settingsMenu);

  useEffect(() => {
    showControlsRef.current = showControls;
  }, [showControls]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    settingsMenuRef.current = settingsMenu;
  }, [settingsMenu]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const clearPendingTap = useCallback(() => {
    if (tapTimerRef.current) {
      clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
  }, []);

  const showAndScheduleHide = useCallback(() => {
    clearHideTimer();
    setShowControls(true);
    if (isPlayingRef.current && settingsMenuRef.current === "closed") {
      hideTimerRef.current = setTimeout(() => {
        if (settingsMenuRef.current === "closed" && isPlayingRef.current) {
          setShowControls(false);
        }
      }, 3500);
    }
  }, [clearHideTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      clearPendingTap();
    };
  }, [clearHideTimer, clearPendingTap]);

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
    setShowControls(true);

    const saved = Number(localStorage.getItem(`vp_pos_${video.key}`) || 0);
    pendingSeekRef.current = { time: saved > 3 ? saved : 0, rate: playbackRate, play: true };
  }, [video.key]);

  useEffect(() => {
    if (currentTime <= 2) return;
    const t = setTimeout(() => {
      localStorage.setItem(`vp_pos_${video.key}`, String(Math.floor(currentTime)));
    }, 1500);
    return () => clearTimeout(t);
  }, [currentTime, video.key]);

  useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element };
    const onFsChange = () => {
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  // Pause auto-hide whenever paused or while Settings is open
  useEffect(() => {
    clearHideTimer();
    if (settingsMenu !== "closed") {
      clearPendingTap();
      setShowControls(true);
      return;
    }
    if (isPlaying) {
      hideTimerRef.current = setTimeout(() => {
        if (settingsMenuRef.current === "closed" && isPlayingRef.current) {
          setShowControls(false);
        }
      }, 3500);
    } else {
      setShowControls(true);
    }
    return () => clearHideTimer();
  }, [isPlaying, settingsMenu, clearHideTimer, clearPendingTap]);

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
    clearPendingTap();
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
    showAndScheduleHide();
  }, [clearPendingTap, showAndScheduleHide]);

  const seekBy = useCallback(
    (delta: number) => {
      clearPendingTap();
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
      setTimeout(() => setSeekRipple(null), 450);
      showAndScheduleHide();
    },
    [duration, clearPendingTap, showAndScheduleHide]
  );

  const toggleMute = useCallback(() => {
    clearPendingTap();
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
    showAndScheduleHide();
  }, [clearPendingTap, showAndScheduleHide]);

  const toggleFullscreen = useCallback(async () => {
    clearPendingTap();
    const node = containerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
      | null;
    const videoEl = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };

    if (!node) return;
    setSettingsMenu("closed");

    const activeFs = doc.fullscreenElement || doc.webkitFullscreenElement;
    try {
      if (!activeFs) {
        if (node.requestFullscreen) {
          await node.requestFullscreen();
        } else if (node.webkitRequestFullscreen) {
          await node.webkitRequestFullscreen();
        } else if (videoEl?.webkitEnterFullscreen) {
          videoEl.webkitEnterFullscreen();
          return;
        }
        const orientation = screen.orientation as unknown as {
          lock?: (o: string) => Promise<void>;
        };
        orientation?.lock?.("landscape").catch(() => {});
      } else {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
        const orientation = screen.orientation as unknown as { unlock?: () => void };
        orientation?.unlock?.();
      }
    } catch {
      if (videoEl?.webkitEnterFullscreen) {
        videoEl.webkitEnterFullscreen();
      }
    }
  }, [clearPendingTap]);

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

  const handleOpenSettings = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearPendingTap();
    clearHideTimer();
    settingsOpenedAtRef.current = Date.now();
    setShowControls(true);
    setSettingsMenu((m) => (m === "closed" ? "main" : "closed"));
  };

  const handleCloseSettings = () => {
    setSettingsMenu("closed");
    showAndScheduleHide();
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (settingsMenuRef.current !== "closed") return;

    if (isLocked) {
      if (showControlsRef.current) {
        clearHideTimer();
        setShowControls(false);
      } else {
        showAndScheduleHide();
      }
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const side: "left" | "right" | "center" =
      ratio < 0.3 ? "left" : ratio > 0.7 ? "right" : "center";
    const now = Date.now();

    // Double-tap left/right seeks ±10s
    if (
      now - lastTapRef.current.time < 280 &&
      lastTapRef.current.side === side &&
      side !== "center"
    ) {
      clearPendingTap();
      lastTapRef.current = { time: 0, side: "center" };
      seekBy(side === "left" ? -10 : 10);
      return;
    }

    lastTapRef.current = { time: now, side };

    // When hidden, show controls immediately on tap without flipping back off
    if (!showControlsRef.current) {
      clearPendingTap();
      showAndScheduleHide();
      return;
    }

    // When visible, center tap hides immediately; side tap waits 250ms for double-tap seek
    if (side === "center") {
      clearPendingTap();
      clearHideTimer();
      setShowControls(false);
    } else {
      clearPendingTap();
      tapTimerRef.current = setTimeout(() => {
        if (settingsMenuRef.current === "closed") {
          clearHideTimer();
          setShowControls(false);
        }
      }, 250);
    }
  };

  const selectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    handleCloseSettings();
  };

  const selectQuality = (option: QualityOption) => {
    if (!option.variant) return;
    if (option.label === "240p" && !dataSaver) onToggleDataSaver(true);
    if (option.label !== "240p" && dataSaver) onToggleDataSaver(false);
    switchQualityTier(option.label);
    handleCloseSettings();
  };

  const handleDataSaverSwitch = () => {
    const next = !dataSaver;
    onToggleDataSaver(next);
    switchQualityTier(next ? "240p" : "360p");
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const settingsSheet =
    settingsMenu !== "closed" ? (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target !== e.currentTarget) return;
          if (Date.now() - settingsOpenedAtRef.current < 350) return;
          handleCloseSettings();
        }}
        className={`${
          isFullscreen ? "absolute" : "fixed"
        } inset-0 z-[9999] bg-black/75 backdrop-blur-[2px] flex items-end justify-center animate-fade-in`}
      >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`w-full ${
            isFullscreen ? "max-w-sm rounded-2xl mb-3" : "max-w-[430px] rounded-t-2xl"
          } bg-[#141414] border border-white/15 pb-5 pt-2 text-[13px] text-white max-h-[78dvh] overflow-y-auto overscroll-contain touch-pan-y animate-sheet-up`}
        >
          <div className="w-9 h-1 rounded-full bg-white/20 mx-auto mb-1.5" />

          {settingsMenu === "main" && (
            <div>
              <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Settings
                </span>
                <button
                  type="button"
                  onClick={handleCloseSettings}
                  className="p-1.5 rounded-full hover:bg-white/10 text-neutral-300"
                  aria-label="Close settings"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSettingsMenu("quality")}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
              >
                <span className="flex items-center gap-3">
                  <SlidersHorizontal className="w-4 h-4 text-neutral-400" />
                  <span>Quality</span>
                </span>
                <span className="flex items-center gap-1 text-neutral-400 text-xs font-mono">
                  {selectedQuality}
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsMenu("speed")}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
              >
                <span className="flex items-center gap-3">
                  <Gauge className="w-4 h-4 text-neutral-400" />
                  <span>Playback speed</span>
                </span>
                <span className="flex items-center gap-1 text-neutral-400 text-xs font-mono">
                  {playbackRate === 1 ? "Normal" : `${playbackRate}x`}
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={handleDataSaverSwitch}
                className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-white/5 active:bg-white/10 transition"
              >
                <span className="flex items-center gap-3">
                  <Wifi className="w-4 h-4 text-neutral-400" />
                  <span className="text-left">
                    <span className="block">Data Saver</span>
                    <span className="block text-[10px] text-neutral-500">
                      240p · No preloading
                    </span>
                  </span>
                </span>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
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
                type="button"
                onClick={() => {
                  setIsLocked(true);
                  setSettingsMenu("closed");
                  clearHideTimer();
                  setShowControls(false);
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 border-t border-white/10 hover:bg-white/5 active:bg-white/10 transition"
              >
                <span className="flex items-center gap-3">
                  <Lock className="w-4 h-4 text-neutral-400" />
                  <span>Lock screen</span>
                </span>
              </button>
            </div>
          )}

          {settingsMenu === "quality" && (
            <div>
              <button
                type="button"
                onClick={() => setSettingsMenu("main")}
                className="w-full flex items-center gap-1.5 px-3.5 py-3 border-b border-white/10 text-xs font-semibold hover:bg-white/5"
              >
                <ChevronLeft className="w-4 h-4" />
                Quality
              </button>
              {qualityOptions.map((opt) => {
                const isSelected = selectedQuality === opt.label;
                const available = opt.variant !== null;
                return (
                  <button
                    type="button"
                    key={opt.label}
                    disabled={!available}
                    onClick={() => selectQuality(opt)}
                    className={`w-full flex items-center justify-between px-4 py-3 text-left transition ${
                      available
                        ? "hover:bg-white/5 active:bg-white/10"
                        : "opacity-35 cursor-not-allowed"
                    }`}
                  >
                    <div className="flex items-center gap-2">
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
                        <span className="text-[10px] font-mono text-neutral-500">
                          {formatBytes(opt.variant.sizeBytes)}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          )}

          {settingsMenu === "speed" && (
            <div>
              <button
                type="button"
                onClick={() => setSettingsMenu("main")}
                className="w-full flex items-center gap-1.5 px-3.5 py-3 border-b border-white/10 text-xs font-semibold hover:bg-white/5"
              >
                <ChevronLeft className="w-4 h-4" />
                Playback speed
              </button>
              {SPEED_OPTIONS.map((rate) => {
                const isSelected = playbackRate === rate;
                return (
                  <button
                    type="button"
                    key={rate}
                    onClick={() => selectSpeed(rate)}
                    className="w-full flex items-center justify-between px-4 py-3 hover:bg-white/5 active:bg-white/10 transition"
                  >
                    <span
                      className={
                        isSelected ? "text-white font-semibold" : "text-neutral-300"
                      }
                    >
                      {rate === 1 ? "Normal" : `${rate}x`}
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    ) : null;

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" && settingsMenuRef.current === "closed") {
          showAndScheduleHide();
        }
      }}
      className={`relative bg-black overflow-hidden select-none ${
        isFullscreen ? "w-screen h-screen" : "w-full aspect-video"
      }`}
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
          setStreamError("Unable to load stream. Switch quality or retry.");
        }}
      />

      {/* Gesture Surface */}
      <div onClick={handleSurfaceClick} className="absolute inset-0 z-10 touch-pan-y" />

      {/* Double-Tap Seek Ripple */}
      {seekRipple && (
        <div
          key={seekRipple.id}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center w-14 h-14 rounded-full bg-black/55 backdrop-blur-sm text-white animate-pop-burst ${
            seekRipple.side === "left" ? "left-6" : "right-6"
          }`}
        >
          {seekRipple.side === "left" ? (
            <RotateCcw className="w-4 h-4 mb-0.5" />
          ) : (
            <RotateCw className="w-4 h-4 mb-0.5" />
          )}
          <span className="text-[10px] font-medium">
            {seekRipple.side === "left" ? `-${seekRipple.label}` : `+${seekRipple.label}`}
          </span>
        </div>
      )}

      {/* Compact Buffering Spinner */}
      {isBuffering && !streamError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/20">
          <Loader2 className="w-7 h-7 text-white/90 animate-spin" />
        </div>
      )}

      {/* Stream Error Overlay */}
      {streamError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/90 animate-fade-in">
          <div className="max-w-xs w-full bg-[#121212] border border-white/15 rounded-xl p-3.5 text-center space-y-2.5">
            <p className="text-xs text-neutral-300">{streamError}</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setStreamError(null);
                setIsBuffering(true);
                videoRef.current?.load();
                videoRef.current?.play().catch(() => {});
              }}
              className="w-full py-2 rounded-lg bg-white text-black text-xs font-semibold active:scale-95 transition"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Screen Lock Pill */}
      {isLocked && showControls && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            clearPendingTap();
          }}
          onClick={(e) => {
            e.stopPropagation();
            setIsLocked(false);
            showAndScheduleHide();
          }}
          className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/80 border border-white/25 text-[11px] font-medium text-white animate-fade-in active:scale-95 transition"
        >
          <Unlock className="w-3 h-3" />
          Unlock
        </button>
      )}

      {/* Top Overlay */}
      {!isLocked && showControls && !streamError && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            clearPendingTap();
          }}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-2.5 pt-2 pb-5 bg-gradient-to-b from-black/70 to-transparent animate-fade-in"
        >
          <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-mono text-neutral-200">
            {selectedQuality}
            {dataSaver ? " · SAVER" : ""}
          </span>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              clearPendingTap();
              clearHideTimer();
            }}
            onClick={handleOpenSettings}
            className={`p-2 rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform duration-200 ${
              settingsMenu !== "closed" ? "rotate-90 bg-white/15" : ""
            }`}
            aria-label="Settings"
          >
            <Settings className="w-[17px] h-[17px]" />
          </button>
        </div>
      )}

      {/* Compact Center Controls */}
      {!isLocked && showControls && !streamError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-7 animate-fade-in">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              clearPendingTap();
            }}
            onClick={(e) => {
              e.stopPropagation();
              seekBy(-10);
            }}
            className="pointer-events-auto w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center active:scale-90 transition"
            aria-label="Rewind 10 seconds"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              clearPendingTap();
            }}
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            className="pointer-events-auto w-11 h-11 rounded-full bg-black/55 text-white flex items-center justify-center active:scale-90 transition"
            aria-label={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              clearPendingTap();
            }}
            onClick={(e) => {
              e.stopPropagation();
              seekBy(10);
            }}
            className="pointer-events-auto w-9 h-9 rounded-full bg-black/45 text-white flex items-center justify-center active:scale-90 transition"
            aria-label="Forward 10 seconds"
          >
            <RotateCw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Bottom Controls & Scrubber */}
      {!isLocked && showControls && !streamError && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            clearPendingTap();
          }}
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent pt-6 pb-1.5 px-2.5 animate-fade-in"
        >
          <div className="flex items-center justify-between text-white mb-0.5">
            <span className="text-[11px] font-mono text-neutral-100 pl-0.5">
              {formatTime(currentTime)} <span className="text-neutral-400">/</span>{" "}
              {formatTime(duration)}
            </span>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMute();
                }}
                className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                aria-label={isMuted ? "Unmute" : "Mute"}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-neutral-400" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              {hasNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNext();
                  }}
                  className="p-1.5 rounded-full hover:bg-white/15 active:scale-90 transition"
                  aria-label="Next video"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreen();
                }}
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

          <div className="relative flex items-center h-4">
            <div className="absolute inset-x-0 h-[2.5px] rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-white/45 transition-all duration-300"
                style={{ width: `${bufferedPct}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute left-0 h-[2.5px] rounded-full bg-white"
              style={{ width: `${progressPct}%` }}
            />
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={currentTime}
              onPointerDown={(e) => {
                e.stopPropagation();
                clearHideTimer();
              }}
              onPointerUp={() => showAndScheduleHide()}
              onChange={(e) => {
                const val = Number(e.target.value);
                setCurrentTime(val);
                if (videoRef.current) videoRef.current.currentTime = val;
              }}
              className="vp-scrubber relative z-10 w-full"
            />
          </div>
        </div>
      )}

      {/* Settings Sheet: Inside fullscreen container when fullscreen, portaled to body otherwise */}
      {settingsSheet &&
        (isFullscreen
          ? settingsSheet
          : typeof document !== "undefined"
            ? createPortal(settingsSheet, document.body)
            : null)}
    </div>
  );
}
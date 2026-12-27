/**
 * @module web/src/components/WebPlayer
 * Fullscreen web player with HTTP 206 Direct Play, automatic/manual **audio-only**
 * fallback (`-c:v copy`), iOS HLS remux, 1-click Native Player, customizable Netflix-style
 * subtitles, auto-saved progress, and Next Episode countdown.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CodecInfo,
  Profile,
  SubtitlePrefs,
  SubtitleSize,
  SubtitleStyle,
  SubtitleTrack,
} from "../../../shared/types";
import { api } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { formatTimestamp } from "../lib/format";
import { chooseWebStreamMode, detectPlatform, type WebStreamMode } from "../lib/nativeLinks";
import { computeScrubRatio } from "../lib/uiHelpers";
import { parseVtt, type VttCue } from "../lib/vtt";
import type { PlayRequest } from "./DetailsModal";
import {
  IconAudio,
  IconBack,
  IconExternal,
  IconFullscreen,
  IconMuted,
  IconPause,
  IconPlay,
  IconSubtitles,
} from "./Icons";
import { NetflixSubtitles } from "./NetflixSubtitles";
import { SegmentedControl } from "./ui";

interface WebPlayerProps {
  request: PlayRequest;
  profile: Profile;
  onClose: () => void;
  onPlayNext: (req: PlayRequest) => void;
  onPlayNativeHost: (
    ownerKind: "movie" | "episode",
    ownerId: number,
    title: string,
    defaultSubId?: number | null,
  ) => void;
  onSubtitlePrefsChange: (prefs: SubtitlePrefs) => void;
}

const SIZE_KEYS: Array<{ id: SubtitleSize; key: TranslationKey }> = [
  { id: "sm", key: "player.sizeSm" },
  { id: "md", key: "player.sizeMd" },
  { id: "lg", key: "player.sizeLg" },
  { id: "xl", key: "player.sizeXl" },
];

const STYLE_KEYS: Array<{ id: SubtitleStyle; key: TranslationKey }> = [
  { id: "netflix", key: "player.styleNetflix" },
  { id: "yellow", key: "player.styleYellow" },
  { id: "subtle", key: "player.styleSubtle" },
  { id: "contrast", key: "player.styleContrast" },
];

export function WebPlayer({
  request,
  profile,
  onClose,
  onPlayNext,
  onPlayNativeHost,
  onSubtitlePrefsChange,
}: WebPlayerProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);
  const lastTapRef = useRef<{ time: number; side: "left" | "right" }>({ time: 0, side: "left" });
  const [seekBadge, setSeekBadge] = useState<string | null>(null);
  const [centerPulse, setCenterPulse] = useState<"play" | "pause" | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const scrubbingRef = useRef(false);

  const platform = detectPlatform();
  const [codecInfo, setCodecInfo] = useState<CodecInfo | null>(request.codecInfo);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>(request.subtitles);
  const [streamMode, setStreamMode] = useState<WebStreamMode>(() =>
    chooseWebStreamMode({
      platform,
      container: request.codecInfo?.container,
      needsAudioCompat: request.codecInfo?.needsAudioCompat,
    }),
  );
  const [audioIdx, setAudioIdx] = useState(0);
  const [compatStartSec, setCompatStartSec] = useState(request.startSec);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(request.startSec);
  const [duration, setDuration] = useState(request.codecInfo?.durationSec ?? 0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openPopover, setOpenPopover] = useState<"subs" | "audio" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<SubtitlePrefs>(profile.subtitlePrefs);
  const [selectedSubId, setSelectedSubId] = useState<number | null>(() => {
    if (profile.subtitlePrefs.language === "off") return null;
    const exact = request.subtitles.find((s) => s.language === profile.subtitlePrefs.language);
    return exact?.id ?? request.subtitles.find((s) => s.isDefault)?.id ?? request.subtitles[0]?.id ?? null;
  });
  const [cues, setCues] = useState<VttCue[]>([]);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const isCompat = streamMode === "compat";
  const isHls = streamMode === "hls";

  const streamUrl = isHls
    ? `/api/hls/${request.ownerKind}/${request.ownerId}/index.m3u8?audioIdx=${audioIdx}`
    : isCompat
      ? `/api/stream/${request.ownerKind}/${request.ownerId}/compat?start=${compatStartSec.toFixed(1)}&audioIdx=${audioIdx}`
      : `/api/stream/${request.ownerKind}/${request.ownerId}`;

  const effectiveTime = isCompat ? compatStartSec + currentTime : currentTime;

  // Lazy-probe codecs and embedded subtitles if unknown
  useEffect(() => {
    let active = true;
    api
      .probeMedia(request.ownerKind, request.ownerId)
      .then((res) => {
        if (!active) return;
        setCodecInfo(res.codec);
        setSubtitles(res.subtitles);
        if (res.codec.durationSec > 0) setDuration(res.codec.durationSec);
        if (!request.codecInfo) {
          const nextMode = chooseWebStreamMode({
            platform,
            container: res.codec.container,
            needsAudioCompat: res.codec.needsAudioCompat,
          });
          if (nextMode !== "direct") {
            setCompatStartSec(effectiveTime);
            setStreamMode(nextMode);
          }
        }
        if (selectedSubId === null && profile.subtitlePrefs.language !== "off" && res.subtitles.length > 0) {
          const match =
            res.subtitles.find((s) => s.language === profile.subtitlePrefs.language) ??
            res.subtitles.find((s) => s.isDefault) ??
            res.subtitles[0]!;
          setSelectedSubId(match.id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [request.ownerKind, request.ownerId]);

  // Load and parse selected subtitle track
  useEffect(() => {
    if (!selectedSubId) {
      setCues([]);
      return;
    }
    let active = true;
    fetch(`/api/subtitles/${selectedSubId}.vtt`)
      .then((r) => (r.ok ? r.text() : ""))
      .then((text) => {
        if (active) setCues(text ? parseVtt(text) : []);
      })
      .catch(() => {
        if (active) setCues([]);
      });
    return () => {
      active = false;
    };
  }, [selectedSubId]);

  const updatePrefs = (patch: Partial<SubtitlePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    onSubtitlePrefsChange(next);
  };

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, []);

  useEffect(() => {
    revealControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [revealControls]);

  const saveProgressNow = useCallback(
    (pos: number, dur: number) => {
      if (dur <= 0 || pos < 1) return;
      api.saveProgress(profile.id, request.ownerKind, request.ownerId, pos, dur).catch(() => {});
    },
    [profile.id, request.ownerKind, request.ownerId],
  );

  // Persist progress on unmount
  useEffect(() => {
    return () => {
      const v = videoRef.current;
      const pos = isCompat ? compatStartSec + (v?.currentTime ?? 0) : (v?.currentTime ?? 0);
      const dur = duration || v?.duration || 0;
      if (pos > 2 && dur > 0) {
        api.saveProgress(profile.id, request.ownerKind, request.ownerId, pos, dur).catch(() => {});
      }
    };
  }, [isCompat, compatStartSec, duration, profile.id, request.ownerKind, request.ownerId]);

  const seekTo = useCallback(
    (targetSec: number) => {
      const clamped = Math.max(0, duration > 0 ? Math.min(duration - 1, targetSec) : targetSec);
      if (isCompat) {
        setCompatStartSec(clamped);
        setCurrentTime(0);
      } else if (videoRef.current) {
        videoRef.current.currentTime = clamped;
        setCurrentTime(clamped);
      }
      revealControls();
    },
    [isCompat, duration, revealControls],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setCenterPulse("play");
    } else {
      v.pause();
      setCenterPulse("pause");
    }
    window.setTimeout(() => setCenterPulse(null), 420);
    revealControls();
  }, [revealControls]);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen();
    } else if (v?.webkitEnterFullscreen) {
      v.webkitEnterFullscreen();
    }
  }, []);

  const triggerNextEpisode = useCallback(() => {
    if (!request.nextEpisode) return;
    const { episode, showTitle, allEpisodes } = request.nextEpisode;
    const idx = allEpisodes.findIndex((e) => e.id === episode.id);
    const after = idx >= 0 && idx + 1 < allEpisodes.length ? allEpisodes[idx + 1]! : null;
    onPlayNext({
      mediaId: request.mediaId,
      mediaKind: "show",
      ownerKind: "episode",
      ownerId: episode.id,
      title: showTitle,
      subtitle: `${t("common.seasonShort", { s: episode.seasonNumber, e: episode.episodeNumber })} — ${episode.title}`,
      startSec: 0,
      subtitles: episode.subtitles ?? [],
      codecInfo: episode.codecInfo,
      nextEpisode: after ? { episode: after, showTitle, allEpisodes } : null,
    });
  }, [request, onPlayNext]);

  // Keyboard / Smart TV remote shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (openPopover) setOpenPopover(null);
        else onClose();
      } else if (e.key === " " || e.key === "k" || e.key === "Enter") {
        if ((e.target as HTMLElement)?.tagName === "BUTTON") return;
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(effectiveTime - 10);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTo(effectiveTime + 10);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.min(1, volume + 0.1);
        setVolume(next);
        if (videoRef.current) videoRef.current.volume = next;
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.max(0, volume - 0.1);
        setVolume(next);
        if (videoRef.current) videoRef.current.volume = next;
      } else if (e.key.toLowerCase() === "f") {
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "m") {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === "c") {
        setOpenPopover((p) => (p === "subs" ? null : "subs"));
        revealControls();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [effectiveTime, openPopover, onClose, revealControls, seekTo, toggleFullscreen, togglePlay, volume]);

  // Next episode countdown
  useEffect(() => {
    if (!request.nextEpisode || duration <= 0) {
      setNextCountdown(null);
      return;
    }
    const remaining = duration - effectiveTime;
    if (remaining <= 20 && remaining > 0) {
      setNextCountdown(Math.ceil(remaining));
    } else {
      setNextCountdown(null);
    }
  }, [duration, effectiveTime, request.nextEpisode]);

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    const totalPos = isCompat ? compatStartSec + v.currentTime : v.currentTime;
    const totalDur = duration || v.duration || 0;
    const now = Date.now();
    if (now - lastSavedRef.current > 5000) {
      lastSavedRef.current = now;
      saveProgressNow(totalPos, totalDur);
    }
  };

  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    setErrorMsg(null);
    if (!isCompat && !isHls && v.duration && Number.isFinite(v.duration)) {
      setDuration(v.duration);
    }
    if (!isCompat && request.startSec > 2 && Math.abs(v.currentTime - request.startSec) > 3) {
      v.currentTime = request.startSec;
    }
    v.playbackRate = speed;
    v.volume = volume;
    v.muted = muted;
    void v.play().catch(() => {});
  };

  const handleVideoError = () => {
    if (streamMode === "direct") {
      setCompatStartSec(effectiveTime);
      setStreamMode(platform === "ios" ? "hls" : "compat");
      return;
    }
    if (streamMode === "compat") {
      setStreamMode("hls");
      return;
    }
    setErrorMsg(t("player.errorHint"));
  };

  const pct = duration > 0 ? Math.min(100, (effectiveTime / duration) * 100) : 0;

  return (
    <div
      ref={rootRef}
      className={`player-root ${!controlsVisible && playing && !openPopover ? "player-root--idle" : ""}`}
      onMouseMove={revealControls}
      onClick={(e) => {
        if (!(e.target as HTMLElement).classList.contains("player-video")) return;
        setOpenPopover(null);
        const now = Date.now();
        const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const side: "left" | "right" = e.clientX - rect.left < rect.width / 2 ? "left" : "right";
        if (now - lastTapRef.current.time < 280 && lastTapRef.current.side === side) {
          const delta = side === "left" ? -10 : 10;
          seekTo(effectiveTime + delta);
          setSeekBadge(delta < 0 ? "-10s" : "+10s");
          window.setTimeout(() => setSeekBadge(null), 550);
          lastTapRef.current.time = 0;
          return;
        }
        lastTapRef.current = { time: now, side };
        togglePlay();
      }}
    >
      <video
        key={streamUrl}
        ref={videoRef}
        className="player-video"
        src={streamUrl}
        autoPlay
        playsInline
        muted={muted}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onError={handleVideoError}
        onEnded={() => {
          saveProgressNow(duration, duration);
          if (request.nextEpisode) triggerNextEpisode();
        }}
      />

      {centerPulse && (
        <div className="center-pulse" aria-hidden="true">
          {centerPulse === "play" ? <IconPlay size={34} /> : <IconPause size={34} />}
        </div>
      )}

      {seekBadge && (
        <div className={`seek-ripple ${seekBadge.startsWith("-") ? "seek-ripple--left" : "seek-ripple--right"}`}>
          {seekBadge}
        </div>
      )}

      {selectedSubId && (
        <NetflixSubtitles
          cues={cues}
          currentTimeSec={effectiveTime}
          syncOffsetSec={prefs.syncOffset}
          size={prefs.size}
          styleMode={prefs.style}
          controlsVisible={controlsVisible || Boolean(openPopover)}
        />
      )}

      {nextCountdown !== null && request.nextEpisode && (
        <div className="next-ep-card">
          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            {t("player.nextEpisode")} ({nextCountdown}s)
          </div>
          <strong>
            {t("common.seasonShort", { s: request.nextEpisode.episode.seasonNumber, e: request.nextEpisode.episode.episodeNumber })} •{" "}
            {request.nextEpisode.episode.title}
          </strong>
          <div className="row-inline">
            <button className="btn btn--play btn--sm" onClick={triggerNextEpisode}>
              <IconPlay size={14} /> {t("common.play")}
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setNextCountdown(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="player-error">
          <h3>{t("player.errorTitle")}</h3>
          <p style={{ maxWidth: 460, color: "var(--text-secondary)", margin: 0 }}>{errorMsg}</p>
          <div className="row-inline">
            <button
              className="btn btn--accent"
              onClick={() => {
                onPlayNativeHost(request.ownerKind, request.ownerId, request.title, selectedSubId);
                onClose();
              }}
            >
              <IconExternal /> {t("common.nativePlayer")}
            </button>
            <button className="btn btn--ghost" onClick={onClose}>
              {t("common.back")}
            </button>
          </div>
        </div>
      )}

      <div className={`player-chrome ${controlsVisible || !playing || openPopover ? "player-chrome--visible" : ""}`}>
        <div className="player-top">
          <div className="player-top__left">
            <button className="p-btn" onClick={onClose} aria-label={t("player.back")}>
              <IconBack />
            </button>
            <div className="player-title">
              <h2>{request.title}</h2>
              {request.subtitle && <span>{request.subtitle}</span>}
            </div>
          </div>

          <div className="row-inline">
            <button
              className={`mode-pill ${streamMode !== "direct" ? "mode-pill--compat" : ""}`}
              onClick={() => {
                const pos = effectiveTime;
                setCompatStartSec(pos);
                setStreamMode((m) => (m === "direct" ? "compat" : m === "compat" ? "hls" : "direct"));
              }}
              title="Direct Play / Compat Audio / HLS"
            >
              {isHls ? t("player.modeHls") : isCompat ? t("player.modeCompat") : t("player.modeDirect")}
            </button>
            <button
              className="btn btn--secondary btn--sm"
              onClick={() => {
                onPlayNativeHost(request.ownerKind, request.ownerId, request.title, selectedSubId);
              }}
            >
              <IconExternal size={14} /> {t("player.nativeBtn")}
            </button>
          </div>
        </div>

        <div className="player-bottom">
          <div className="scrub-row">
            <span className="scrub-time">{formatTimestamp(effectiveTime)}</span>
            <div
              className={`scrub-bar ${scrubbing ? "scrub-bar--dragging" : ""}`}
              onPointerDown={(e) => {
                if (duration <= 0) return;
                scrubbingRef.current = true;
                setScrubbing(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                seekTo(computeScrubRatio(e.clientX, rect.left, rect.width) * duration);
              }}
              onPointerMove={(e) => {
                if (!scrubbingRef.current || duration <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                seekTo(computeScrubRatio(e.clientX, rect.left, rect.width) * duration);
              }}
              onPointerUp={(e) => {
                if (!scrubbingRef.current) return;
                scrubbingRef.current = false;
                setScrubbing(false);
                e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onPointerCancel={() => {
                scrubbingRef.current = false;
                setScrubbing(false);
              }}
            >
              <div className="scrub-bar__track">
                <div className="scrub-bar__fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="scrub-bar__thumb" style={{ left: `${pct}%` }} aria-hidden="true" />
            </div>
            <span className="scrub-time">{formatTimestamp(duration)}</span>
          </div>

          <div className="controls-bar">
            <div className="controls-group">
              <button className="p-btn" onClick={togglePlay} aria-label={t("player.playPause")}>
                {playing ? <IconPause size={22} /> : <IconPlay size={22} />}
              </button>
              <button className="p-btn" onClick={() => seekTo(effectiveTime - 10)} title={t("player.rewind10")}>
                -10s
              </button>
              <button className="p-btn" onClick={() => seekTo(effectiveTime + 10)} title={t("player.forward10")}>
                +10s
              </button>
              <button className="p-btn" onClick={() => setMuted((m) => !m)} aria-label={t("player.muteToggle")}>
                {muted || volume === 0 ? <IconMuted /> : <IconAudio />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                className="volume-slider"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  setMuted(val === 0);
                  if (videoRef.current) videoRef.current.volume = val;
                }}
              />
            </div>

            <div className="controls-group">
              <button
                className="p-btn"
                onClick={() => {
                  const next = speed === 1 ? 1.25 : speed === 1.25 ? 1.5 : speed === 1.5 ? 2 : 1;
                  setSpeed(next);
                  if (videoRef.current) videoRef.current.playbackRate = next;
                }}
                title={t("player.speed")}
              >
                {speed}x
              </button>

              {codecInfo && codecInfo.audioTracks.length > 1 && (
                <div className="popover-anchor">
                  <button
                    className={`p-btn ${openPopover === "audio" ? "p-btn--active" : ""}`}
                    onClick={() => setOpenPopover((p) => (p === "audio" ? null : "audio"))}
                    title={t("player.audioTrack")}
                  >
                    {t("player.audioTrack")}
                  </button>
                  {openPopover === "audio" && (
                    <div className="player-popover">
                      <div>
                        <h4>{t("player.audioTrack")}</h4>
                        <div className="chip-row">
                          {codecInfo.audioTracks.map((tr) => (
                            <button
                              key={tr.index}
                              className={`chip ${audioIdx === tr.index ? "chip--active" : ""}`}
                              onClick={() => {
                                setCompatStartSec(effectiveTime);
                                setAudioIdx(tr.index);
                                setStreamMode(platform === "ios" ? "hls" : "compat");
                                setOpenPopover(null);
                              }}
                            >
                              {tr.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="popover-anchor">
                <button
                  className={`p-btn ${openPopover === "subs" ? "p-btn--active" : ""}`}
                  onClick={() => setOpenPopover((p) => (p === "subs" ? null : "subs"))}
                  title={t("player.subtitles")}
                >
                  <IconSubtitles />
                </button>
                {openPopover === "subs" && (
                  <div className="player-popover">
                    <div>
                      <h4>{t("common.language")}</h4>
                      <div className="chip-row">
                        <button
                          className={`chip ${selectedSubId === null ? "chip--active" : ""}`}
                          onClick={() => {
                            setSelectedSubId(null);
                            updatePrefs({ language: "off" });
                          }}
                        >
                          {t("player.subtitleOff")}
                        </button>
                        {subtitles.map((s) => (
                          <button
                            key={s.id}
                            className={`chip ${selectedSubId === s.id ? "chip--active" : ""}`}
                            onClick={() => {
                              setSelectedSubId(s.id);
                              updatePrefs({ language: s.language });
                            }}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h4>{t("player.subtitleSize")}</h4>
                      <SegmentedControl<SubtitleSize>
                        label={t("player.subtitleSize")}
                        value={prefs.size}
                        compact
                        fullWidth
                        options={SIZE_KEYS.map((sz) => ({ value: sz.id, label: t(sz.key) }))}
                        onChange={(size) => updatePrefs({ size })}
                      />
                    </div>

                    <div>
                      <h4>{t("player.subtitleStyle")}</h4>
                      <SegmentedControl<SubtitleStyle>
                        label={t("player.subtitleStyle")}
                        value={prefs.style}
                        compact
                        fullWidth
                        options={STYLE_KEYS.map((st) => ({ value: st.id, label: t(st.key) }))}
                        onChange={(style) => updatePrefs({ style })}
                      />
                    </div>

                    <div>
                      <h4>{t("player.subtitleSync")} ({prefs.syncOffset > 0 ? `+${prefs.syncOffset.toFixed(1)}s` : `${prefs.syncOffset.toFixed(1)}s`})</h4>
                      <SegmentedControl
                        label={t("player.subtitleSync")}
                        value="0"
                        compact
                        fullWidth
                        options={[
                          { value: "-0.1", label: "-0.1s" },
                          { value: "0", label: "0.0s" },
                          { value: "+0.1", label: "+0.1s" },
                        ]}
                        onChange={(delta) => {
                          if (delta === "0") updatePrefs({ syncOffset: 0 });
                          else if (delta === "-0.1") {
                            updatePrefs({
                              syncOffset: Math.max(-5, Math.round((prefs.syncOffset - 0.1) * 10) / 10),
                            });
                          } else {
                            updatePrefs({
                              syncOffset: Math.min(5, Math.round((prefs.syncOffset + 0.1) * 10) / 10),
                            });
                          }
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <button className="p-btn" onClick={toggleFullscreen} title={t("player.fullscreen")}>
                <IconFullscreen />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

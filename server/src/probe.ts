/**
 * @module server/src/probe
 * On-demand (lazy) `ffprobe` inspector. Detects video/audio codecs,
 * native browser compatibility, and embedded text subtitle tracks.
 */

import type { AudioTrack, CodecInfo, VideoInfo } from "../../shared/types";
import type { EmbeddedSubtitleInput } from "./db";

const WEB_COMPAT_AUDIO = new Set(["aac", "mp3", "opus", "vorbis", "flac"]);
const TEXT_SUB_CODECS = new Set(["subrip", "ass", "ssa", "mov_text", "webvtt", "text"]);

export interface ProbeResult {
  codec: CodecInfo;
  embeddedSubtitles: EmbeddedSubtitleInput[];
}

function resolutionLabel(width: number, height: number): string {
  if (width >= 3200 || height >= 1600) return "4K";
  if (width >= 1600 || height >= 900) return "1080p";
  if (width >= 1100 || height >= 600) return "720p";
  if (height > 0) return `${height}p`;
  return "SD";
}

function parseBitDepth(pixFmt: string | null): number | null {
  if (!pixFmt) return null;
  if (pixFmt.includes("12le") || pixFmt.includes("12be")) return 12;
  if (pixFmt.includes("10le") || pixFmt.includes("10be")) return 10;
  return 8;
}

const LANG_LABELS: Record<string, string> = {
  por: "Portuguese",
  pob: "Portuguese (BR)",
  "pt-br": "Portuguese (BR)",
  pt: "Portuguese",
  eng: "English",
  en: "English",
  jpn: "Japanese",
  ja: "Japanese",
  spa: "Spanish",
  es: "Spanish",
  fre: "French",
  fra: "French",
  fr: "French",
};

function formatLangLabel(lang: string, title?: string): string {
  const lower = lang.toLowerCase();
  const base = LANG_LABELS[lower] ?? (lang && lang !== "und" ? lang.toUpperCase() : "Unknown");
  if (title && !title.toLowerCase().includes(base.toLowerCase())) {
    return `${base} (${title})`;
  }
  return base;
}

/** Runs `ffprobe` and returns structured codec info plus embedded text subtitle tracks. */
export async function probeMedia(videoPath: string): Promise<ProbeResult> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      videoPath,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  if (code !== 0 || !out.trim()) {
    throw new Error(`ffprobe failed for "${videoPath}" (exit code ${code}).`);
  }

  const json = JSON.parse(out) as {
    format?: { duration?: string; format_name?: string };
    streams?: Array<{
      index: number;
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      pix_fmt?: string;
      channels?: number;
      channel_layout?: string;
      disposition?: { default?: number };
      tags?: { language?: string; title?: string };
    }>;
  };

  const streams = json.streams ?? [];
  let video: VideoInfo | null = null;
  const audioTracks: AudioTrack[] = [];
  const embeddedSubtitles: EmbeddedSubtitleInput[] = [];
  let audioRelIdx = 0;

  for (const s of streams) {
    const codec = (s.codec_name ?? "unknown").toLowerCase();
    if (s.codec_type === "video" && !video) {
      const width = s.width ?? 0;
      const height = s.height ?? 0;
      const pixFmt = s.pix_fmt ?? null;
      video = {
        codec,
        width,
        height,
        resolutionLabel: resolutionLabel(width, height),
        pixFmt,
        bitDepth: parseBitDepth(pixFmt),
      };
    } else if (s.codec_type === "audio") {
      const lang = s.tags?.language ?? "und";
      const channels = s.channels ?? 2;
      const chLabel = channels === 6 ? "5.1" : channels === 8 ? "7.1" : `${channels}.0`;
      const baseLabel = formatLangLabel(lang, s.tags?.title);
      audioTracks.push({
        index: audioRelIdx++,
        streamIndex: s.index,
        codec,
        channels,
        channelLayout: s.channel_layout ?? null,
        language: lang,
        label: `${baseLabel} • ${codec.toUpperCase()} ${chLabel}`,
        webCompatible: WEB_COMPAT_AUDIO.has(codec),
      });
    } else if (s.codec_type === "subtitle" && TEXT_SUB_CODECS.has(codec)) {
      const langRaw = (s.tags?.language ?? "und").toLowerCase();
      const title = s.tags?.title ?? "";
      const isPtBr =
        langRaw === "pob" ||
        langRaw === "pt-br" ||
        (langRaw === "por" && /br|brasil|brazil/i.test(title));
      const lang = isPtBr ? "pt-BR" : langRaw;
      embeddedSubtitles.push({
        streamIndex: s.index,
        language: lang,
        label: `${formatLangLabel(lang, title)} (Embedded)`,
        format: codec === "subrip" ? "srt" : codec,
        isDefault: isPtBr || s.disposition?.default === 1,
      });
    }
  }

  const durationSec = Number.parseFloat(json.format?.duration ?? "0") || 0;
  const container = json.format?.format_name?.split(",")[0] ?? "unknown";
  const needsAudioCompat =
    audioTracks.length > 0 ? !audioTracks[0]!.webCompatible : false;

  return {
    codec: {
      durationSec,
      container,
      video,
      audioTracks,
      needsAudioCompat,
    },
    embeddedSubtitles,
  };
}

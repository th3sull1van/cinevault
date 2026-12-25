/**
 * @module server/src/streaming
 * Zero-copy streaming engine (`HTTP 206 Partial Content`), audio-only compatible remux
 * (`-c:v copy -c:a aac`), `.m3u` playlist generator, and host native player launcher.
 */

import { existsSync, statSync } from "node:fs";
import { extname } from "node:path";

const MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
};

function getMimeType(filePath: string): string {
  return MIME_BY_EXT[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Zero-copy Direct Play with full `Range: bytes=start-end` (`206 Partial Content`)
 * and `HEAD` support for web and native players.
 */
export function handleDirectStream(req: Request, videoPath: string): Response {
  if (!existsSync(videoPath)) {
    return new Response("Video file not found.", { status: 404 });
  }

  const totalSize = statSync(videoPath).size;
  const contentType = getMimeType(videoPath);
  const rangeHeader = req.headers.get("range");

  if (req.method === "HEAD" && !rangeHeader) {
    return new Response(null, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(totalSize),
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      },
    });
  }

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      return new Response("Invalid Range", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }
    const startStr = match[1];
    const endStr = match[2];
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

    if (!startStr && endStr) {
      // Suffix range: bytes=-500
      const suffix = Number.parseInt(endStr, 10);
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start >= totalSize || start > end) {
      return new Response("Range Not Satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;
    const headers = {
      "Content-Type": contentType,
      "Content-Length": String(chunkSize),
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };

    if (req.method === "HEAD") {
      return new Response(null, { status: 206, headers });
    }

    const slice = Bun.file(videoPath).slice(start, end + 1);
    return new Response(slice, { status: 206, headers });
  }

  return new Response(Bun.file(videoPath), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(totalSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    },
  });
}

export interface CompatStreamOptions {
  startSec?: number;
  audioIdx?: number;
  videoCodec?: string | null;
}

/**
 * Real-time remux converting **only audio** (`-c:v copy -c:a aac -ac 2 -b:a 192k`)
 * into fragmented MP4. Immediately kills the `ffmpeg` process on abort/disconnect.
 */
export function handleCompatStream(
  req: Request,
  videoPath: string,
  opts: CompatStreamOptions = {},
): Response {
  if (!existsSync(videoPath)) {
    return new Response("Video file not found.", { status: 404 });
  }

  const startSec = Math.max(0, Number.isFinite(opts.startSec) ? opts.startSec! : 0);
  const audioIdx = Math.max(0, Math.floor(opts.audioIdx ?? 0));

  const args = [
    "ffmpeg",
    "-hide_banner",
    "-loglevel",
    "error",
    ...(startSec > 0 ? ["-ss", startSec.toFixed(2)] : []),
    "-i",
    videoPath,
    "-map",
    "0:v:0",
    "-map",
    `0:a:${audioIdx}?`,
    "-c:v",
    "copy",
    ...(opts.videoCodec?.toLowerCase() === "hevc" ? ["-tag:v", "hvc1"] : []),
    "-c:a",
    "aac",
    "-ac",
    "2",
    "-b:a",
    "192k",
    "-f",
    "mp4",
    "-movflags",
    "frag_keyframe+empty_moov+default_base_moof",
    "pipe:1",
  ];

  const proc = Bun.spawn(args, {
    stdout: "pipe",
    stderr: "ignore",
  });

  let killed = false;
  const killProc = () => {
    if (killed) return;
    killed = true;
    try {
      proc.kill();
    } catch {
      // Process already exited
    }
  };

  req.signal.addEventListener("abort", killProc, { once: true });

  const reader = proc.stdout.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (killed) {
        controller.close();
        return;
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          killProc();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch {
        killProc();
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
    cancel() {
      killProc();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Cache-Control": "no-store",
      "X-CineVault-Mode": "audio-compat-copy",
    },
  });
}

/** Generates an `.m3u` playlist payload for external players on the local network. */
export function buildM3uPlaylist(title: string, streamUrl: string): string {
  const safeTitle = title.replace(/[\r\n]+/g, " ").trim();
  return `#EXTM3U\n#EXTINF:-1,${safeTitle}\n${streamUrl}\n`;
}

/** Builds launch arguments for the Windows default player, MPV, or VLC with optional external subtitles. */
export function buildNativeLaunchArgs(
  playerCmd: string,
  videoPath: string,
  subtitlePath?: string | null,
): { cmd: string[] } {
  const trimmed = playerCmd.trim();
  if (!trimmed) {
    return { cmd: ["cmd", "/c", "start", "", videoPath] };
  }
  const lower = trimmed.toLowerCase();
  if (subtitlePath) {
    if (lower.includes("mpv")) {
      return { cmd: [trimmed, `--sub-file=${subtitlePath}`, videoPath] };
    }
    if (lower.includes("vlc")) {
      return { cmd: [trimmed, "--sub-file", subtitlePath, videoPath] };
    }
  }
  return { cmd: [trimmed, videoPath] };
}

/** Launches the configured native player detached on the host machine. */
export function launchNativePlayer(
  playerCmd: string,
  videoPath: string,
  subtitlePath?: string | null,
): { ok: boolean; error?: string } {
  if (!existsSync(videoPath)) {
    return { ok: false, error: "Video file not found." };
  }
  try {
    const { cmd } = buildNativeLaunchArgs(playerCmd, videoPath, subtitlePath);
    const proc = Bun.spawn(cmd, {
      stdout: "ignore",
      stderr: "ignore",
      stdin: "ignore",
    });
    proc.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

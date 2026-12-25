import { describe, expect, test } from "bun:test";
import { findActiveCues, parseVtt, sanitizeCueHtml } from "./vtt";

describe("WebVTT parser & binary-search cue lookup", () => {
  test("parses cues accurately ignoring headers and comments", () => {
    const vtt = `WEBVTT

NOTE ignored comment

00:00:01.000 --> 00:00:03.500
Primeira fala

00:00:05.000 --> 00:00:08.000
<i>Segunda</i>
fala`;
    const cues = parseVtt(vtt);
    expect(cues.length).toBe(2);
    expect(cues[0]?.start).toBeCloseTo(1, 3);
    expect(cues[0]?.end).toBeCloseTo(3.5, 3);
    expect(cues[1]?.text).toBe("<i>Segunda</i>\nfala");
  });

  test("finds active cues with syncOffset accurately", () => {
    const cues = parseVtt(`WEBVTT

00:00:10.000 --> 00:00:12.000
A

00:00:11.000 --> 00:00:13.000
B

00:01:00.000 --> 00:01:05.000
C`);
    expect(findActiveCues(cues, 9.5, 0)).toEqual([]);
    expect(findActiveCues(cues, 11.5, 0).map((c) => c.text)).toEqual(["A", "B"]);
    // Positive syncOffset delays subtitles by +2s (at video t=12s, lookup t=10s)
    expect(findActiveCues(cues, 12.0, 2.0).map((c) => c.text)).toEqual(["A"]);
    expect(findActiveCues(cues, 62.0, 0).map((c) => c.text)).toEqual(["C"]);
  });

  test("sanitizes cue HTML preserving only i/b/u and newlines", () => {
    expect(sanitizeCueHtml('<i>Oi</i> <img src=x onerror=alert(1)><b>mundo</b>\nlinha 2')).toBe(
      "<i>Oi</i> <b>mundo</b><br />linha 2",
    );
  });
});

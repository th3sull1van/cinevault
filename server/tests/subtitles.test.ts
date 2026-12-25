import { describe, expect, test } from "bun:test";
import {
  assToVtt,
  decodeSubtitleBytes,
  detectSubtitleLanguage,
  srtToVtt,
} from "../src/subtitles";

const SAMPLE_SRT = [
  "1",
  "00:00:01,000 --> 00:00:03,500",
  "Não há tempo a perder — ação imediata!",
  "",
  "2",
  "00:00:04,250 --> 00:00:07,800",
  "<i>Você está pronto?</i>",
  "É agora ou nunca.",
  "",
  "3",
  "00:00:09,000 --> 00:00:12,100",
  "Coração tranquilo, visão clara.",
  "",
].join("\r\n");

function buildLargeAss(): string {
  const header = `[Script Info]
Title: Fixture Subtitle
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const lines: string[] = [];
  for (let i = 0; i < 450; i++) {
    const startSec = i * 2;
    const endSec = startSec + 1;
    const sh = Math.floor(startSec / 3600);
    const sm = Math.floor((startSec % 3600) / 60);
    const ss = startSec % 60;
    const eh = Math.floor(endSec / 3600);
    const em = Math.floor((endSec % 3600) / 60);
    const es = endSec % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    lines.push(
      `Dialogue: 0,${sh}:${pad(sm)}:${pad(ss)}.12,${eh}:${pad(em)}:${pad(es)}.80,Default,,0,0,0,,{\\an8\\i1}Ação número ${i}, atenção!\\NContinuação com acentuação: é, ç, ã, õ.{\\i0}`,
    );
  }
  return header + lines.join("\n");
}

describe("subtitle encoding & language detection", () => {
  test("decodes UTF-8 properly", () => {
    const bytes = new TextEncoder().encode("Não é possível — ação!");
    expect(decodeSubtitleBytes(bytes)).toBe("Não é possível — ação!");
  });

  test("falls back to windows-1252 for legacy PT-BR subtitles", () => {
    // "Não é possível — ação!" in Windows-1252
    const win1252 = new Uint8Array([
      0x4e, 0xe3, 0x6f, 0x20, 0xe9, 0x20, 0x70, 0x6f, 0x73, 0x73, 0xed, 0x76, 0x65, 0x6c,
      0x20, 0x97, 0x20, 0x61, 0xe7, 0xe3, 0x6f, 0x21,
    ]);
    expect(decodeSubtitleBytes(win1252)).toBe("Não é possível — ação!");
  });

  test("detects subtitle language and default flag from filename", () => {
    expect(detectSubtitleLanguage("Movie (2024).pob.srt")).toEqual({
      language: "pt-BR",
      label: "Portuguese (BR)",
      isDefault: false,
    });
    expect(detectSubtitleLanguage("Movie.pt-br.ass")).toEqual({
      language: "pt-BR",
      label: "Portuguese (BR)",
      isDefault: false,
    });
    expect(detectSubtitleLanguage("Show - S01E01.por.srt")).toEqual({
      language: "pt",
      label: "Portuguese",
      isDefault: false,
    });
    expect(detectSubtitleLanguage("Show - S01E01.eng.ass")).toEqual({
      language: "en",
      label: "English",
      isDefault: true,
    });
    expect(detectSubtitleLanguage("Show - S01E01.spa.srt")).toEqual({
      language: "es",
      label: "Spanish",
      isDefault: false,
    });
    expect(detectSubtitleLanguage("Movie.srt")).toEqual({
      language: "und",
      label: "External Subtitle",
      isDefault: false,
    });
  });
});

describe("SRT to WebVTT converter", () => {
  test("converts fixture .pob.srt preserving PT-BR accents", () => {
    const raw = decodeSubtitleBytes(new TextEncoder().encode(SAMPLE_SRT));
    const t0 = performance.now();
    const vtt = srtToVtt(raw);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(20);
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    expect(vtt).toContain("Não há tempo a perder — ação imediata!");
    expect(vtt).toMatch(/\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}/);
    expect(vtt).not.toMatch(/\d{2}:\d{2}:\d{2},\d{3} -->/);
  });

  test("preserves <i> and <b> while stripping unsafe tags", () => {
    const srt = "1\r\n00:00:01,250 --> 00:00:03,500\r\n<i>Olá</i> <script>alert(1)</script><b>mundo</b>\r\n";
    const vtt = srtToVtt(srt);
    expect(vtt).toContain("00:00:01.250 --> 00:00:03.500");
    expect(vtt).toContain("<i>Olá</i>");
    expect(vtt).toContain("<b>mundo</b>");
    expect(vtt).not.toContain("<script>");
  });
});

describe("ASS to WebVTT converter", () => {
  test("converts synthetic .pob.ass (~45KB) cleanly under 20ms", () => {
    const assText = buildLargeAss();
    expect(assText.length).toBeGreaterThan(40_000);
    const raw = decodeSubtitleBytes(new TextEncoder().encode(assText));
    const t0 = performance.now();
    const vtt = assToVtt(raw);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(20);
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    expect(vtt).toMatch(/\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}/);
    expect(vtt).not.toContain("{\\");
    expect(vtt).not.toContain("\\N");
  });

  test("converts italics, linebreaks and skips vector drawings", () => {
    const ass = `[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:05.12,0:00:08.50,Default,,0,0,0,,{\\an8\\i1}Primeira linha\\NSegunda linha{\\i0}
Dialogue: 0,0:00:09.00,0:00:10.00,Sign,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}
Dialogue: 0,0:00:11.00,0:00:12.00,Default,,0,0,0,,Texto simples com vírgula, e continuação`;
    const vtt = assToVtt(ass);

    expect(vtt).toContain("00:00:05.120 --> 00:00:08.500");
    expect(vtt).toContain("<i>Primeira linha\nSegunda linha</i>");
    expect(vtt).not.toContain("{\\an8");
    expect(vtt).not.toContain("m 0 0 l 100");
    expect(vtt).toContain("Texto simples com vírgula, e continuação");
  });
});

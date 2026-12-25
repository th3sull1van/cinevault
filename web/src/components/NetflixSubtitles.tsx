/**
 * @module web/src/components/NetflixSubtitles
 * Custom HTML Netflix-style subtitle overlay using O(log n) binary search,
 * customizable size/style/sync, and automatic vertical offset when player controls appear.
 */

import { useMemo } from "react";
import type { SubtitleSize, SubtitleStyle } from "../../../shared/types";
import { findActiveCues, sanitizeCueHtml, type VttCue } from "../lib/vtt";

interface NetflixSubtitlesProps {
  cues: VttCue[];
  currentTimeSec: number;
  syncOffsetSec: number;
  size: SubtitleSize;
  styleMode: SubtitleStyle;
  controlsVisible: boolean;
}

export function NetflixSubtitles({
  cues,
  currentTimeSec,
  syncOffsetSec,
  size,
  styleMode,
  controlsVisible,
}: NetflixSubtitlesProps) {
  const active = useMemo(
    () => findActiveCues(cues, currentTimeSec, syncOffsetSec),
    [cues, currentTimeSec, syncOffsetSec],
  );

  if (active.length === 0) return null;

  return (
    <div
      className={`nf-subs nf-subs--${size} nf-subs--${styleMode} ${controlsVisible ? "nf-subs--raised" : ""}`}
      aria-live="off"
    >
      {active.map((cue, idx) => (
        <div
          key={`${cue.start}-${idx}`}
          className="nf-subs__line"
          dangerouslySetInnerHTML={{ __html: sanitizeCueHtml(cue.text) }}
        />
      ))}
    </div>
  );
}

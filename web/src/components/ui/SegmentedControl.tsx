/**
 * @module web/src/components/ui/SegmentedControl
 * Accessible connected segmented radiogroup with Arrow/Home/End keyboard support.
 */

import { useRef } from "react";
import { resolveSegmentedNextIndex } from "../../lib/uiHelpers";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  compact?: boolean;
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
  fullWidth = false,
  className = "",
}: SegmentedControlProps<T>) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));

  const rootClass = [
    "segmented-control",
    compact ? "segmented-control--compact" : "",
    fullWidth ? "segmented-control--full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClass} role="radiogroup" aria-label={label}>
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={idx === activeIdx ? 0 : -1}
            className={`segmented-control__btn ${selected ? "segmented-control__btn--active" : ""}`}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => {
              const nextIdx = resolveSegmentedNextIndex(idx, options.length, e.key);
              if (nextIdx === null) return;
              e.preventDefault();
              onChange(options[nextIdx]!.value);
              btnRefs.current[nextIdx]?.focus();
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

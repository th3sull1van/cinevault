/**
 * @module web/src/components/ui/CheckboxField
 * Non-wrapping inline checkbox control with optional secondary hint text.
 */

interface CheckboxFieldProps {
  id: string;
  name: string;
  checked: boolean;
  label: string;
  hint?: string;
  onChange: (checked: boolean) => void;
}

export function CheckboxField({
  id,
  name,
  checked,
  label,
  hint,
  onChange,
}: CheckboxFieldProps) {
  return (
    <>
      <label htmlFor={id} className="check-field">
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{label}</span>
      </label>
      {hint && <small className="check-field__hint">{hint}</small>}
    </>
  );
}

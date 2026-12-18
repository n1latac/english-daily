// The 6-digit code from the email. One real input (so the phone offers the code from Mail/Messages,
// a pasted «123 456» or «Code: 123456» works, and screen readers read one field), drawn as six cells.
import { forwardRef } from "react";

export const CODE_LEN = 6;
/** Digits only, at most six: what is left of anything typed or pasted. */
export const cleanCode = (raw: string) => raw.replace(/\D/g, "").slice(0, CODE_LEN);

interface Props {
  value: string;
  onChange(v: string): void;
  /** Called once when the sixth digit arrives: the form sends itself. */
  onComplete(v: string): void;
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Bumped on each wrong code: the cells shake once. */
  shake?: number;
  describedBy?: string;
}

export default forwardRef<HTMLInputElement, Props>(function CodeInput({ value, onChange, onComplete, label, disabled, invalid, shake = 0, describedBy }, ref) {
  return (
    <div className="acc-code" data-invalid={invalid || undefined}>
      <input ref={ref} id="acc-code" data-testid="acc-code" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" enterKeyHint="go" spellCheck={false} autoCorrect="off"
        disabled={disabled} value={value}
        onChange={(e) => {
          const v = cleanCode(e.target.value);
          onChange(v);
          if (v.length === CODE_LEN && value.length !== CODE_LEN) onComplete(v);
        }} />
      <span key={shake} className={`acc-cells${shake ? " is-shake" : ""}`} aria-hidden="true">
        {Array.from({ length: CODE_LEN }, (_, i) => (
          <i key={i} className={value[i] ? "on" : i === value.length ? "now" : ""}>{value[i] ?? ""}</i>
        ))}
      </span>
    </div>
  );
});

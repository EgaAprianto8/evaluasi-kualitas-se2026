"use client";

import { useLayoutEffect, useRef } from "react";

const ID_INT_FMT = new Intl.NumberFormat("id-ID");

/** Strips non-digits and parses an integer cleanly while displaying Indonesian thousand dots on screen. */
export default function FormattedNumberInput({
  value = 0,
  onValueChange,
  disabled = false,
  className = "",
  prefix = "",
  suffix = "",
  ariaLabel = "",
  placeholder = "0",
}) {
  const inputRef = useRef(null);
  const caretDigitsRef = useRef(null);

  const numericValue = Math.max(0, Math.round(Number(value || 0)));
  const formatted = ID_INT_FMT.format(Number.isFinite(numericValue) ? numericValue : 0);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || caretDigitsRef.current === null || document.activeElement !== el) {
      caretDigitsRef.current = null;
      return;
    }
    const targetDigits = caretDigitsRef.current;
    caretDigitsRef.current = null;

    const str = el.value || "";
    let seen = 0;
    let pos = str.length;
    if (targetDigits === 0) {
      pos = 0;
    } else {
      for (let i = 0; i < str.length; i += 1) {
        if (/\d/.test(str[i])) {
          seen += 1;
          if (seen === targetDigits) {
            pos = i + 1;
            break;
          }
        }
      }
    }
    try {
      el.setSelectionRange(pos, pos);
    } catch {
      // Ignore selection range errors on unsupported inputs
    }
  }, [formatted]);

  const handleChange = (e) => {
    const raw = e.target.value || "";
    const cursor = e.target.selectionStart ?? raw.length;
    caretDigitsRef.current = raw.slice(0, cursor).replace(/\D/g, "").length;
    const digitsOnly = raw.replace(/\D/g, "");
    const nextNum = digitsOnly ? Number(digitsOnly) : 0;
    if (typeof onValueChange === "function") {
      onValueChange(Number.isFinite(nextNum) ? nextNum : 0);
    }
  };

  return (
    <div className="relative flex items-center">
      {prefix && (
        <span className="pointer-events-none absolute left-2.5 text-[11px] font-medium text-slate-400">
          {prefix}
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        disabled={disabled}
        value={formatted}
        onChange={handleChange}
        placeholder={placeholder}
        className={`w-full rounded-lg border px-2.5 py-1.5 text-right font-mono text-xs outline-none transition ${
          prefix ? "pl-8" : ""
        } ${suffix ? "pr-12" : ""} ${className}`}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2.5 text-[11px] text-slate-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";

interface NameInputProps {
  initialValue: string;
  placeholder?: string;
  ariaLabel: string;
  onCommit(value: string): void;
  onCancel(): void;
  className?: string;
}

/** Campo de texto en línea: Intro o perder el foco confirma; Esc cancela. */
export function NameInput({ initialValue, placeholder, ariaLabel, onCommit, onCancel, className = "" }: NameInputProps) {
  const [value, setValue] = useState(initialValue);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && value.trim() !== "") onCommit(value);
    else onCancel();
  };

  return (
    <input
      ref={input}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      onBlur={() => finish(true)}
      onClick={(e) => e.stopPropagation()}
      className={`min-w-0 flex-1 rounded-md border border-accent bg-surface-0 px-1.5 py-0.5 text-[13px] text-ink shadow-[0_0_0_3px_var(--color-accent-soft)] outline-none ${className}`}
    />
  );
}

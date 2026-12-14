/** Anillo de progreso (0–1). `label` es el nombre accesible de la barra. */
export function ProgressRing({
  ratio,
  label,
  size = 44,
  stroke = 4,
  children,
}: {
  ratio: number;
  label: string;
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
}) {
  const value = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const done = value >= 1;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={done ? "var(--color-highlight)" : "var(--color-accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - value)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[11px] font-semibold tabular-nums">
        {children ?? `${Math.round(value * 100)}%`}
      </span>
    </div>
  );
}

import type { ReactNode } from "react";

export default function Seg<T extends string>({ value, onChange, options, className = "" }: {
  value: T; onChange: (v: T) => void; options: { id: T; label: ReactNode }[]; className?: string;
}) {
  return (
    <div className={`seg ${className}`}>
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? "on" : ""} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

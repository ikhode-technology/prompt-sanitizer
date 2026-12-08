import { IMoon, ISun } from "./Icons";

export type Theme = "dark" | "light";

export default function ThemeToggle({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  return (
    <div className="theme-toggle" role="radiogroup" aria-label="Theme">
      <button className={theme === "light" ? "on" : ""} onClick={() => setTheme("light")} title="Light"><ISun size={14} /></button>
      <button className={theme === "dark" ? "on" : ""} onClick={() => setTheme("dark")} title="Dark"><IMoon size={14} /></button>
    </div>
  );
}

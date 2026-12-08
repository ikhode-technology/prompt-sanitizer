import { useEffect, useState } from "react";

/** Pixel-grid loader with shimmer label and elapsed time. */
export default function Loader({ label = "Scrubbing" }: { label?: string }) {
  const [t0] = useState(() => performance.now());
  const [now, setNow] = useState(t0);
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, []);
  const order = [0, 1, 2, 5, 8, 7, 6, 3, 4];
  return (
    <span className="loader" role="status">
      <span className="pixels">
        {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${order.indexOf(i) * 110}ms` }} />)}
      </span>
      <span className="shimmer">{label}</span>
      <span className="elapsed">{((now - t0) / 1000).toFixed(1)}s</span>
    </span>
  );
}

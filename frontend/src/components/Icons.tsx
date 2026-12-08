import type { ReactNode } from "react";
type P = { size?: number; className?: string };
const base = (size = 15, className?: string) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75,
  strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className,
});
const make = (d: ReactNode) => ({ size, className }: P) => <svg {...base(size, className)}>{d}</svg>;

export const IShield = make(<><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></>);
export const IChat = make(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />);
export const IRules = make(<><path d="M4 6h16M4 12h10M4 18h7" /><circle cx="18" cy="16" r="3" /></>);
export const IRestore = make(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>);
export const IPlus = make(<path d="M12 5v14M5 12h14" />);
export const ITrash = make(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />);
export const ICopy = make(<><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>);
export const ICheck = make(<path d="M5 12l5 5L20 7" />);
export const IArrowUp = make(<path d="M12 19V5M5 12l7-7 7 7" />);
export const ISliders = make(<><path d="M4 6h10M18 6h2M4 18h4M12 18h8M4 12h2M10 12h10" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="18" r="2" /><circle cx="8" cy="12" r="2" /></>);
export const IChevDown = make(<path d="M6 9l6 6 6-6" />);
export const IChevRight = make(<path d="M9 6l6 6-6 6" />);
export const IEye = make(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>);
export const IEdit = make(<path d="M4 20h4L19 9l-4-4L4 16v4z" />);
export const ILock = make(<><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>);
export const ISun = make(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>);
export const IMoon = make(<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />);
export const ISpark = make(<path d="M12 3v6M12 15v6M3 12h6M15 12h6" />);
export const ICode = make(<path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16" />);
export const ISearch = make(<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>);
export const ILines = make(<path d="M4 7h16M4 12h16M4 17h10" />);
export const IKey = make(<><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3" /></>);
export const IGlobe = make(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>);
export const IMail = make(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>);
export const IUser = make(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>);
export const ITerminal = make(<path d="M4 17l6-5-6-5M12 19h8" />);
export const IFile = make(<><path d="M14 3H6v18h12V7l-4-4z" /><path d="M14 3v4h4" /></>);
export const IX = make(<path d="M6 6l12 12M18 6L6 18" />);
export const IArrowLeft = make(<path d="M19 12H5M11 6l-6 6 6 6" />);
export const IGear = make(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>);
export const IArrowRight = make(<path d="M5 12h14M13 6l6 6-6 6" />);

/** Inline SVG icons drawn for Pixi (design/README.md: MIT, no icon library). */
import type { ReactNode } from "react";

type P = { size?: number; className?: string; width?: number; style?: React.CSSProperties };

const icon = (body: ReactNode, opts: { sw?: number; vb?: string; fill?: boolean } = {}) =>
  function Icon({ size = 20, className, width, style }: P) {
    return (
      <svg width={size} height={size} viewBox={opts.vb ?? "0 0 24 24"} fill={opts.fill ? "currentColor" : "none"} stroke={opts.fill ? "none" : "currentColor"}
        strokeWidth={width ?? opts.sw ?? 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={{ flex: "none", ...style }}>
        {body}
      </svg>
    );
  };

export const Link = icon(<path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" />, { sw: 1.9 });
export const Keyboard = icon(<><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>);
export const Rect = icon(<rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />, { sw: 1.9 });
export const Ellipse = icon(<ellipse cx="12" cy="12" rx="8.5" ry="6.5" />, { sw: 1.9 });
export const Free = icon(<path d="M3 16c2.5-6 5-6.5 7-2.5s4.5 4 6.5-1.5S20 6 21 7" />, { sw: 1.9 });
export const Plus = icon(<path d="M12 5v14M5 12h14" />, { sw: 2.2 });
export const Minus = icon(<path d="M5 12h14" />, { sw: 2.2 });
export const Undo = icon(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>);
export const Redo = icon(<><path d="m15 14 5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></>);
export const Trash = icon(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />);
export const Eye = icon(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>);
export const Contrast = icon(<><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor" /></>);
export const History = icon(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>, { sw: 2.2 });
export const Download = icon(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />);
export const Check = icon(<path d="m5 12 5 5 9-10" />, { sw: 2.6 });
export const Lock = icon(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
export const Coin = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v10M15 9.5c0-1.2-1.3-2-3-2s-3 .8-3 2 1.3 1.8 3 2.2 3 1 3 2.3-1.3 2-3 2-3-.8-3-2" /></>);
export const Image = icon(<><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>);
export const Arrows = icon(<path d="m9 7-5 5 5 5M15 7l5 5-5 5" />, { sw: 2 });
export const Chevron = icon(<path d="m6 9 6 6 6-6" />, { sw: 2 });
export const Sparkle = icon(<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />);
export const Search = icon(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>);
export const Close = icon(<path d="M6 6l12 12M18 6 6 18" />, { sw: 2 });
export const Info = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.5" /></>);
export const CheckCircle = icon(<><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>);
export const Alert = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.5" /></>);
export const More = icon(<><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></>, { fill: true });

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 30 30" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="1" y="1" width="28" height="28" rx="8" fill="var(--accent)" />
      <rect x="5.5" y="5.5" width="19" height="19" rx="5" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeDasharray="3 2.4" />
      <rect x="11" y="11" width="9" height="9" rx="2.5" fill="var(--coral)" />
    </svg>
  );
}

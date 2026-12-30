const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export const IconOverview = () => (
  <svg {...base}><rect x="3" y="3" width="7" height="9" /><rect x="14" y="3" width="7" height="5" /><rect x="14" y="12" width="7" height="9" /><rect x="3" y="16" width="7" height="5" /></svg>
);
export const IconList = () => (
  <svg {...base}><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h1M3 12h1M3 18h1" /></svg>
);
export const IconAnalytics = () => (
  <svg {...base}><path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-7" /></svg>
);
export const IconAgents = () => (
  <svg {...base}><circle cx="5" cy="6" r="2" /><circle cx="5" cy="18" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /><path d="M7 7l3.5 3.5M7 17l3.5-3.5M14 12h3" /></svg>
);

/** Quorum's mark: a ring of agents that closes on one decision (the accent tail). */
export const Mark = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="11" cy="11" r="7.5" stroke="#fff" strokeWidth="1.6" strokeDasharray="4.2 1.8" />
    <path d="M15.5 15.5L21 21" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
export const IconCross = () => (
  <svg {...base}><path d="M12 3v6M12 15v6M3 12h6M15 12h6" /><circle cx="12" cy="12" r="1.5" /></svg>
);
export const IconTrend = () => (
  <svg {...base}><path d="M5 19L19 5" /><circle cx="5" cy="19" r="1.6" /><circle cx="19" cy="5" r="1.6" /></svg>
);
export const IconHLine = () => (
  <svg {...base}><path d="M3 12h18" /><circle cx="12" cy="12" r="1.6" /></svg>
);
export const IconFib = () => (
  <svg {...base}><path d="M4 6h16M4 10h12M4 14h16M4 18h8" /></svg>
);
export const IconPosition = () => (
  <svg {...base}><rect x="5" y="4" width="14" height="7" /><rect x="5" y="13" width="14" height="7" /><path d="M12 2v2M12 20v2" /></svg>
);
export const IconRect = () => (
  <svg {...base}><rect x="4" y="6" width="16" height="12" /></svg>
);
export const IconText = () => (
  <svg {...base}><path d="M5 6h14M12 6v13M9 19h6" /></svg>
);
export const IconRuler = () => (
  <svg {...base}><path d="M3 16L16 3l5 5L8 21z" /><path d="M8 11l2 2M11 8l2 2M14 5l2 2" /></svg>
);
export const IconMagnet = () => (
  <svg {...base}><path d="M6 4v8a6 6 0 0 0 12 0V4" /><path d="M6 4h4v8M14 4h4v8" /></svg>
);
export const IconKeep = () => (
  <svg {...base}><path d="M12 3v7M8 10h8l1 4H7z" /><path d="M12 14v7" /></svg>
);
export const IconEye = () => (
  <svg {...base}><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
);
export const IconUndo = () => (
  <svg {...base}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);
export const IconTrash = () => (
  <svg {...base}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" /></svg>
);
export const IconCamera = () => (
  <svg {...base}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
);
export const IconExpand = () => (
  <svg {...base}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
);
export const IconScreen = () => (
  <svg {...base}><path d="M3 5h18l-7 8v6l-4-2v-4L3 5z" /></svg>
);
export const IconBell = () => (
  <svg {...base}><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
);
export const IconJournal = () => (
  <svg {...base}><path d="M5 3h12a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2V3z" /><path d="M9 7h6M9 11h6" /></svg>
);

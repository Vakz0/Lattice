/** Checklist glyph for the taskbar strip (24px, like system tray art). */
export function IconTaskbarCheck() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" fill="#2f7d5b" />
      <rect x="3" y="3" width="18" height="18" rx="5" fill="url(#lattice-taskbar-sheen)" />
      <path
        d="M8 12.4l2.6 2.6L16.2 9.4"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <defs>
        <linearGradient id="lattice-taskbar-sheen" x1="3" y1="3" x2="21" y2="21">
          <stop stopColor="#6fd3a1" stopOpacity="0.55" />
          <stop offset="1" stopColor="#1d5a40" stopOpacity="0.2" />
        </linearGradient>
      </defs>
    </svg>
  )
}

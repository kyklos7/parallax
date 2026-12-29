import React from 'react';

// Sticker-picker category rail icons (pass-6 / cross-ref #6 item 7).
// These mirror the reference rail's icon set: a clock, a URL tile, a Creator
// "A" badge, a Featured burst, a Gaming "G" mark, a photo tile for Anime, a
// pixel face for Memes and a chain link for Linked. Drawn as inline SVG so
// every rail row is a real icon (no letter fallbacks).

export function StickerRailIcon({ cat, size = 22 }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    'aria-hidden': true,
    focusable: 'false',
  };
  if (cat === 'url') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#1e1f22" />
        <text
          x="12"
          y="15.5"
          textAnchor="middle"
          fontFamily="Inter, 'Segoe UI', Arial, sans-serif"
          fontSize="8"
          fontWeight="800"
          letterSpacing="0.2"
          fill="#f2f3f5"
        >
          URL
        </text>
      </svg>
    );
  }
  if (cat === 'creator') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#1e1f22" />
        <path d="M3.5 4.2h3.2l1 1.5h3.1l.9-1.5h2.8l.9 1.5h3.2l-1 2.1H4.5z" fill="#f2f3f5" />
        <path d="M9.4 8h2.9l3.6 4.1-3.6 4.1H9.4l3.5-4.1z" fill="#f2f3f5" />
        <path d="M6.6 8h2.6l3.4 4.1-3.4 4.1H6.6l3.4-4.1z" fill="#f2f3f5" />
      </svg>
    );
  }
  if (cat === 'featured') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#d97928" />
        <path
          d="M12 3.6l1.5 3.4 2.3-.6 1.4 3 3.2.6-1.5 2.9 1.5 2.9-3.2.6-1.4 3-2.3-.6L12 20.4l-1.5-3.4-2.3.6-1.4-3-3.2-.6 1.5-2.9-1.5-2.9 3.2-.6 1.4-3 2.3.6z"
          fill="#fff"
        />
        <circle cx="12" cy="12" r="3.2" fill="#d97928" />
      </svg>
    );
  }
  if (cat === 'gaming') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#1e1f22" />
        <path
          d="M12 4.2l6 3.5v8.6l-6 3.5-6-3.5V7.7z"
          fill="none"
          stroke="#f2f3f5"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path d="M14.8 9.4a3.4 3.4 0 100 5.2h1.4v-2.2h-2.3v1.5h.9a1.9 1.9 0 11-.4-2.3l1.2-1.2a3.4 3.4 0 00-.8-1z" fill="#f2f3f5" />
      </svg>
    );
  }
  if (cat === 'anime') {
    return (
      <svg {...common}>
        <defs>
          <clipPath id="stk-anime-clip">
            <rect x="1" y="1" width="22" height="22" rx="5" />
          </clipPath>
        </defs>
        <g clipPath="url(#stk-anime-clip)">
          <rect x="1" y="1" width="22" height="22" fill="#39455c" />
          <rect x="1" y="1" width="22" height="9" fill="#5c6b85" />
          <circle cx="8" cy="11" r="3.2" fill="#f1c9a5" />
          <path d="M4.8 21c0-3.2 1.6-5.2 3.2-5.2s3.2 2 3.2 5.2z" fill="#d9d9e3" />
          <circle cx="15.6" cy="12" r="2.8" fill="#e8b98f" />
          <path d="M12.9 21c0-2.8 1.3-4.6 2.7-4.6s2.7 1.8 2.7 4.6z" fill="#b9c4d8" />
        </g>
      </svg>
    );
  }
  if (cat === 'memes') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#e03f3f" />
        <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="3.6" fill="#4caf50" />
        <rect x="6.2" y="8" width="4" height="4" fill="#101410" />
        <rect x="13.8" y="8" width="4" height="4" fill="#101410" />
        <path d="M7 15.2h2.6v2.6H7zm2.6 2.6h4.8v2.6h-4.8zm4.8-2.6h2.6v2.6h-2.6z" fill="#101410" />
      </svg>
    );
  }
  if (cat === 'linked') {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="22" height="22" rx="5" fill="#1e1f22" />
        <path
          d="M10 8.2H8.4a3.8 3.8 0 000 7.6H10M14 8.2h1.6a3.8 3.8 0 010 7.6H14"
          fill="none"
          stroke="#2fd6c4"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path d="M9 12h6" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" />
        <circle cx="8.6" cy="12" r="1.1" fill="#2fd6c4" />
        <circle cx="15.4" cy="12" r="1.1" fill="#2fd6c4" />
      </svg>
    );
  }
  return <span aria-hidden="true">🙂</span>;
}

import React from 'react';

const Svg = ({ size = 20, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" {...rest}>
    {children}
  </svg>
);

export const HashIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M10.5 3 8.7 21h-2.2L8.3 3h2.2Zm7 0L15.7 21h-2.2l1.8-18h2.2ZM4 8.3h16v2H4v-2Zm-1 5.4h16v2H3v-2Z" fill="currentColor" />
  </Svg>
);

export const VolumeIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 3.4 7.2 7.5H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3.2l4.8 4.1a.8.8 0 0 0 1.3-.6V4a.8.8 0 0 0-1.3-.6ZM16.5 8.2a5.4 5.4 0 0 1 0 7.6l1.4 1.4a7.4 7.4 0 0 0 0-10.4l-1.4 1.4Zm-2.6 2.6a1.8 1.8 0 0 1 0 2.4l1.4 1.4a3.8 3.8 0 0 0 0-5.2l-1.4 1.4Z" fill="currentColor" />
  </Svg>
);

export const ChevronIcon = ({ size = 16, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M5.3 8.6a1 1 0 0 1 1.4 0L12 13.8l5.3-5.2a1 1 0 1 1 1.4 1.4l-6 5.9a1 1 0 0 1-1.4 0l-6-5.9a1 1 0 0 1 0-1.4Z" fill="currentColor" />
  </Svg>
);

export const PlusIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 4a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5a1 1 0 0 1 1-1Z" fill="currentColor" />
  </Svg>
);

export const CloseIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6 6.4 5Z" fill="currentColor" />
  </Svg>
);

export const GearIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M10.6 2h2.8l.4 2.4c.6.2 1.2.5 1.7.8l2-1.3 2 2-1.2 2c.3.5.6 1.1.8 1.7l2.3.5v2.8l-2.4.4c-.2.6-.4 1.2-.8 1.7l1.3 2-2 2-2-1.2c-.5.3-1.1.6-1.7.8l-.5 2.3h-2.8l-.4-2.4a8 8 0 0 1-1.7-.8l-2 1.3-2-2 1.2-2a8 8 0 0 1-.8-1.7L2 12.6v-2.8l2.4-.4c.2-.6.5-1.2.8-1.7L4 5.7l2-2 2 1.2c.5-.3 1.1-.6 1.7-.8L10.6 2ZM12 8.6a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" fill="currentColor" />
  </Svg>
);

export const MicIcon = ({ size = 20, muted = false, ...p }) => (
  <Svg size={size} {...p}>
    {muted ? (
      <path d="M3.3 2 2 3.3l5 5V12a5 5 0 0 0 7.2 4.5l1.5 1.5A7 7 0 0 1 5 12H3a9 9 0 0 0 8 8.9V23h2v-2.1a8.9 8.9 0 0 0 4.1-1.4l1.6 1.6 1.3-1.3L3.3 2ZM12 15a3 3 0 0 1-3-3V9.1L12.9 13c-.2.6-.5 1-.9 1.4V15Zm6-3h-2v-.6l-3.7-3.7V5a3 3 0 0 1 5.7-1.3c.2.5.3 1 .3 1.3v4a3 3 0 0 1-.3 1.4V12Zm2 0a6.9 6.9 0 0 1-1.1 3.7l1.4 1.4A8.9 8.9 0 0 0 21 12h-2Z" fill="currentColor" />
    ) : (
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Zm-7 10a1 1 0 0 1 1 1 6 6 0 0 0 12 0 1 1 0 1 1 2 0 8 8 0 0 1-7 7.9V23h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.1A8 8 0 0 1 4 12a1 1 0 0 1 1-1Z" fill="currentColor" />
    )}
  </Svg>
);

export const HeadphonesIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 2a9 9 0 0 0-9 9v8a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H6v-3a6 6 0 0 1 12 0v3h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2v-8a9 9 0 0 0-9-9Z" fill="currentColor" />
  </Svg>
);

export const BellIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 2a1 1 0 0 1 1 1v1a6 6 0 0 1 5 5.9V14l1.6 2.3A1 1 0 0 1 18.8 18H5.2a1 1 0 0 1-.8-1.6L6 14V9.9A6 6 0 0 1 11 4V3a1 1 0 0 1 1-1Zm-2.5 17.5h5a2.5 2.5 0 0 1-5 0Z" fill="currentColor" />
  </Svg>
);

export const PinIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="m14.8 2.3 6.9 6.9-2.1 1.4a4 4 0 0 1-2.4 3.9l-2.3 1 1.4 5.7-1.7 1.1-4.2-5.6-4.3 4.7-1.4-1.3 4.7-4.4-5.6-4.2L5 9.8l5.7 1.4 1-2.3a4 4 0 0 1 3.9-2.4l-2-3.4 1.2-.8Z" fill="currentColor" />
  </Svg>
);

export const MembersIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M8 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 10c-3.9 0-6.6 2-7.4 5.2A1 1 0 0 0 1.6 19.5h12.8a1 1 0 0 0 1-1.3C15 15 12.2 13 8 13Zm9-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm.2 8c-.8 0-1.5.1-2.2.3 1.5 1.2 2.5 3 2.9 5.1a1 1 0 0 0 1 .8h2.4a1 1 0 0 0 1-1.3c-.7-3-2.8-4.9-5.1-4.9Z" fill="currentColor" />
  </Svg>
);

export const GiftIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 3.5c-.7-.9-1.7-1.5-2.9-1.5A3 3 0 0 0 6.2 5H3a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h8V5H8.6a1.4 1.4 0 0 1 2.9 0h2a3.4 3.4 0 0 0-1.5-1.5ZM12 5v5h9a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3.2A3 3 0 0 0 14.9 2c-1.2 0-2.2.6-2.9 1.5v1.5Zm-9 8v6a2 2 0 0 0 2 2h6V13H3Zm9 8h6a2 2 0 0 0 2-2v-6h-8v8Zm8-10h-8v-2h8v2ZM3 11h8v2H3v-2Z" fill="currentColor" />
  </Svg>
);

export const GIFIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5Zm6.2 4.2a3.8 3.8 0 1 0 0 5.6V12h1.5V9.8H8.5v1.4h.9a2.3 2.3 0 1 1-.2-1.9V9.2Zm2.5-.4v6.4h1.6V8.8h-1.6Zm3 0v6.4h1.6v-2.4h2v-1.5h-2v-1h2.4V8.8h-4Z" fill="currentColor" />
  </Svg>
);

export const StickerIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9l9-9V5a2 2 0 0 0-2-2H4Zm12 15.5V16a1 1 0 0 1 1-1h2.5L16 18.5ZM8 7a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm7.4 1.1a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4ZM7.5 14.2a1 1 0 0 1 1.4 0 4.3 4.3 0 0 0 5.8 0 1 1 0 1 1 1.4 1.4 6.3 6.3 0 0 1-8.6 0 1 1 0 0 1 0-1.4Z" fill="currentColor" />
  </Svg>
);

export const EditIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M16.7 2.3a1 1 0 0 1 1.4 0l3.6 3.6a1 1 0 0 1 0 1.4l-2.1 2.1-5-5 2.1-2.1ZM13.2 5.8l5 5L8.5 20.5a1 1 0 0 1-.4.3l-5 1.4a1 1 0 0 1-1.3-1.2l1.4-5a1 1 0 0 1 .3-.5l9.7-9.7Z" fill="currentColor" />
  </Svg>
);

export const TrashIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9 2a1 1 0 0 0-1 1v1H4a1 1 0 0 0 0 2h1v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6h1a1 1 0 1 0 0-2h-4V3a1 1 0 0 0-1-1H9Zm1 6a1 1 0 0 1 1 1v7a1 1 0 1 1-2 0V9a1 1 0 0 1 1-1Zm4 0a1 1 0 0 1 1 1v7a1 1 0 1 1-2 0V9a1 1 0 0 1 1-1Z" fill="currentColor" />
  </Svg>
);


export const LinkIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9.2 14.8a1 1 0 0 1 0-1.4l4.2-4.2a1 1 0 1 1 1.4 1.4l-4.2 4.2a1 1 0 0 1-1.4 0Zm-4.9 4.9a5 5 0 0 1 0-7.1l2.8-2.8a1 1 0 1 1 1.4 1.4l-2.8 2.8a3 3 0 1 0 4.2 4.2l2.8-2.8a1 1 0 1 1 1.4 1.4l-2.8 2.8a5 5 0 0 1-7 0Zm12.6-3.6a1 1 0 0 1-1.4-1.4l2.8-2.8a3 3 0 1 0-4.2-4.2l-2.8 2.8a1 1 0 1 1-1.4-1.4l2.8-2.8a5 5 0 1 1 7.1 7.1l-2.9 2.7Z" fill="currentColor" />
  </Svg>
);

export const CheckIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M20.3 5.7a1 1 0 0 1 0 1.4l-11 11a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.4l4.3 4.3 10.3-10.3a1 1 0 0 1 1.4 0Z" fill="currentColor" />
  </Svg>
);

export const CrownIcon = ({ size = 14, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 7.5 7.3 11 12 4l4.7 7L21 7.5 19.2 19H4.8L3 7.5Z" fill="currentColor" />
  </Svg>
);


export const StarIcon = ({ size = 18, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.9-5.4 2.9 1-6L3.2 9.4l6.1-.9L12 3z" />
  </svg>
);
export const Spinner = ({ size = 32 }) => (
  <svg className="spinner" width={size} height={size} viewBox="0 0 24 24" aria-label="Loading">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.25" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
  </svg>
);

export const ParallaxMark = ({ size = 36, mono = false, rounded = true, ...p }) => {
  const gid = `pg${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false" {...p}>
      {!mono ? (
        <>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="#5B5BF0" />
              <stop offset="1" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
          <rect width="48" height="48" rx={rounded ? 13.5 : 0} fill={`url(#${gid})`} />
        </>
      ) : null}
      <g transform="rotate(-10 24 24)">
        <rect x="11.5" y="9.5" width="19.5" height="29" rx="5.5" fill={mono ? 'currentColor' : '#fff'} opacity="0.55" />
        <rect x="18.5" y="12.5" width="19.5" height="29" rx="5.5" fill={mono ? 'currentColor' : '#fff'} />
      </g>
    </svg>
  );
};

export const QrGlyph = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 3h8v8H3V3Zm2 2v4h4V5H5Zm8-2h8v8h-8V3Zm2 2v4h4V5h-4ZM3 13h8v8H3v-8Zm2 2v4h4v-4H5Zm8 0h2v2h-2v-2Zm4-2h2v2h-2v-2Zm2 2h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm2 2h2v2h-2v-2Zm2-4h2v2h-2v-2Zm0 4h2v2h-2v-2Zm-4 0h2v2h-2v-2Z" fill="currentColor" />
  </Svg>
);

export const PasskeyIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M14 3a6 6 0 0 0-5.7 8L2 17.3V21h4.8l1-1v-2.2h2.2l1.3-1.3V14.3h1.3A6 6 0 1 0 14 3Zm2 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z" fill="currentColor" />
  </Svg>
);

export const GoogleGlyph = ({ size = 20, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false" {...p}>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

export const CopyIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9 2a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H9Zm0 2h8v10H9V4ZM4 7a1 1 0 0 0-1 1v10a2 2 0 0 0 2 2h8a1 1 0 1 0 0-2H5V8a1 1 0 0 0-1-1Z" fill="currentColor" />
  </Svg>
);

export const MoreIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z" fill="currentColor" />
  </Svg>
);

export const ReplyIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9.3 5.3 3 11l6.3 5.7v-3.2c4 0 6.8 1.2 9.2 4.2-.8-5.3-3.9-8.4-9.2-8.8V5.3Z" fill="currentColor" />
  </Svg>
);

export const SmileIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16ZM8.3 9.2a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm7.4 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm-8 4.4h8.6a4.6 4.6 0 0 1-8.6 0Z" fill="currentColor" />
  </Svg>
);

export const SearchIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M10 3a7 7 0 1 0 4.2 12.6l4.6 4.6 1.4-1.4-4.6-4.6A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z" fill="currentColor" />
  </Svg>
);

export const KeyboardIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Zm2 0v12h14V6H5Zm1 2h2v2H6V8Zm4 0h2v2h-2V8Zm4 0h2v2h-2V8Zm4 0h1v2h-1V8ZM6 12h2v2H6v-2Zm4 0h8v2h-8v-2Z" fill="currentColor" />
  </Svg>
);

export const DoorIcon = ({ size = 18, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 2a1 1 0 0 1 1 1v9.6l2.3-2.3 1.4 1.4-4.7 4.7-4.7-4.7 1.4-1.4L11 12.6V3a1 1 0 0 1 1-1ZM5 18h14a1 1 0 1 1 0 2H5a1 1 0 1 1 0-2Z" fill="currentColor" />
  </Svg>
);

export const PhoneIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M6.6 3.1a1.6 1.6 0 0 1 1.7.8l1.3 2.7a1.6 1.6 0 0 1-.3 1.9L8 9.8a11.9 11.9 0 0 0 6.2 6.2l1.3-1.3a1.6 1.6 0 0 1 1.9-.3l2.7 1.3a1.6 1.6 0 0 1 .8 1.7l-.4 2.2a2 2 0 0 1-2 1.6C10.1 21 3 13.9 2.8 5.5a2 2 0 0 1 1.6-2l2.2-.4Z" fill="currentColor" />
  </Svg>
);

export const PhoneOffIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 14c5-4 13-4 18 0l-2.2 2.4a1.5 1.5 0 0 1-1.8.3l-2.4-1.3a1.5 1.5 0 0 1-.8-1.5l.2-1.4a12.6 12.6 0 0 0-4 0l.2 1.4a1.5 1.5 0 0 1-.8 1.5l-2.4 1.3a1.5 1.5 0 0 1-1.8-.3L3 14Z" fill="currentColor" />
    <path d="M4.2 3.4 20.6 19.8l-1.4 1.4L2.8 4.8l1.4-1.4Z" fill="currentColor" />
  </Svg>
);

export const ChatBubbleIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 3.2c-5 0-9 3.3-9 7.4 0 2.1 1.1 4 2.9 5.3-.1 1.2-.6 2.4-1.4 3.4-.2.3 0 .7.4.7 2.1 0 3.9-.7 5.2-1.8.6.1 1.2.1 1.9.1 5 0 9-3.3 9-7.4 0-4.1-4-7.4-9-7.4h-.9Z" fill="currentColor" />
  </Svg>
);

export const AppsGlyphIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 4h6.2v6.2H4V4Zm9.8 0H20v6.2h-6.2V4ZM4 13.8h6.2V20H4v-6.2Zm9.8 0H20V20h-6.2v-6.2Z" fill="currentColor" />
  </Svg>
);

export const VideoIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h7A2.5 2.5 0 0 1 15 6.5v2l3.6-2.1A1.4 1.4 0 0 1 21 7.5v9a1.4 1.4 0 0 1-2.4 1.1L15 15.5v2A2.5 2.5 0 0 1 12.5 20h-7A2.5 2.5 0 0 1 3 17.5v-11Z" fill="currentColor" />
  </Svg>
);

export const FileIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M6 2.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1-1.5Zm1.5 2V20h10V9h-4.7V4.5H7.5ZM14 6.3V7.5h1.9L14 6.3ZM9.2 12h5.6v1.6H9.2V12Zm0 3.4h5.6V17H9.2v-1.6Z" fill="currentColor" />
  </Svg>
);

export const ClipIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M16.4 6.3a4.6 4.6 0 0 0-6.5 0l-6 6a3 3 0 0 0 4.2 4.3l6.2-6.1a1 1 0 0 0-1.4-1.4l-6.2 6.1a1 1 0 0 1-1.4-1.4l6-6a2.6 2.6 0 0 1 3.7 3.7l-6.2 6.1a1 1 0 0 0 1.4 1.4l6.2-6.1a4.6 4.6 0 0 0 0-6.6Z" fill="currentColor" />
  </Svg>
);

export const RetryIcon = ({ size = 16, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 5V2L7.5 6 12 10V7a5 5 0 1 1-4.7 6.7l-1.9.7A7 7 0 1 0 12 5Z" fill="currentColor" />
  </Svg>
);

export const UserPlusIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm0 8c3.9 0 7 2.1 7 5v1H2v-1c0-2.9 3.1-5 7-5Zm10-8h2v3h3v2h-3v3h-2v-3h-3V9h3V6Z" fill="currentColor" />
  </Svg>
);

export const SparkleIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 2.5c.4 0 .8.3.9.7l1.5 5.1a2 2 0 0 0 1.3 1.3l5.1 1.5a1 1 0 0 1 0 1.8l-5.1 1.5a2 2 0 0 0-1.3 1.3l-1.5 5.1a1 1 0 0 1-1.8 0l-1.5-5.1a2 2 0 0 0-1.3-1.3l-5.1-1.5a1 1 0 0 1 0-1.8l5.1-1.5a2 2 0 0 0 1.3-1.3l1.5-5.1c.1-.4.5-.7.9-.7Zm6.5 13.5c.3 0 .5.2.6.4l.5 1.5 1.5.5a.7.7 0 0 1 0 1.2l-1.5.5-.5 1.5a.7.7 0 0 1-1.2 0l-.5-1.5-1.5-.5a.7.7 0 0 1 0-1.2l1.5-.5.5-1.5c.1-.2.3-.4.6-.4Z" fill="currentColor" />
  </Svg>
);

export const EyeIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 5C6.5 5 2.6 9.2 1.5 12c1.1 2.8 5 7 10.5 7s9.4-4.2 10.5-7C21.4 9.2 17.5 5 12 5Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" fill="currentColor" />
  </Svg>
);

export const EyeOffIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M3.3 2 2 3.3l3.2 3.2C3.5 8.1 2.1 10 1.5 12c1.1 2.8 5 7 10.5 7 1.9 0 3.6-.5 5-1.2l3.7 3.7 1.3-1.3L3.3 2ZM12 16a4 4 0 0 1-3.7-2.4l1.5 1.5A2 2 0 0 0 12 14c.3 0 .6 0 .9-.1l1.5 1.5c-.7.4-1.5.6-2.4.6Zm0-11c5.5 0 9.4 4.2 10.5 7-.5 1.3-1.7 2.9-3.4 4.2l-1.5-1.5c1.2-.9 2-2.1 2.3-2.7-.8-1.9-3.3-5-7.9-5-.7 0-1.4.1-2 .2L8.4 5.6C9.5 5.2 10.7 5 12 5Z" fill="currentColor" />
  </Svg>
);

export const HelpIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z" fill="currentColor" />
    <path d="M12 7.5a2.7 2.7 0 0 1 2.7 2.7c0 1.3-.8 2-1.6 2.6-.7.5-1.1.9-1.1 1.7v.3h-1.8v-.5c0-1.6.9-2.4 1.8-3 .6-.4 1-.8 1-1.2a1 1 0 0 0-2 0H9.3A2.7 2.7 0 0 1 12 7.5Z" fill="currentColor" />
    <circle cx="12" cy="17" r="1.1" fill="currentColor" />
  </Svg>
);

export const ThreadIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 4h16a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2H9.6l-4.3 3.5A.8.8 0 0 1 4 20.9V18a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1Zm2 4v2h12V8H6Zm0 4v2h8v-2H6Z" fill="currentColor" />
  </Svg>
);

export const InboxIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2v7h4a3 3 0 0 0 6 0h4V6H5Z" fill="currentColor" />
  </Svg>
);

export const PollIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M5 12h4v7H5v-7Zm5-4h4v11h-4V8Zm5-3h4v14h-4V5Zm-11 15h16v2H4v-2Z" fill="currentColor" />
  </Svg>
);

export const VoicemailIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M12 6a6 6 0 0 1 5.7 8H18a4 4 0 1 1 1.3-7.7A6 6 0 0 1 12 6Zm0 2a4 4 0 0 0-3.8 5.1A4 4 0 1 1 6 8.9 4 4 0 0 0 12 8Z" fill="currentColor" />
  </Svg>
);

export const LockGlyph = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    <path
      d="M7 10V8a5 5 0 0 1 10 0v2h1.2c.7 0 1.3.6 1.3 1.3v8.4c0 .7-.6 1.3-1.3 1.3H5.8c-.7 0-1.3-.6-1.3-1.3v-8.4c0-.7.6-1.3 1.3-1.3H7Zm2 0h6V8a3 3 0 0 0-6 0v2Z"
      fill="currentColor"
    />
  </svg>
);

export const EventsIcon = ({ size = 18, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18M8 14h8M8 17h5" />
  </svg>
);

export const MegaphoneIcon = ({ size = 20, ...p }) => (
  <Svg size={size} {...p}>
    <path d="M4 9.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Zm4.2-.9 11-4.5a1 1 0 0 1 1.4.9v14a1 1 0 0 1-1.4.9l-11-4.5a.8.8 0 0 1-.2-.5V9.1a.8.8 0 0 1 .2-.5ZM10 16.4V19a1 1 0 0 0 1 1h1.2a1 1 0 0 0 1-1v-3.1l-3.2 1.5Z" fill="currentColor" />
  </Svg>
);

export const ScheduleIcon = ({ size = 18, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18M12 14v4M10 16h4" />
  </svg>
);

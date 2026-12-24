import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconMail = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M4 7l8 6 8-6" />
  </Svg>
);

export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M16.5 16.5 21 21" />
  </Svg>
);

export const IconStar = ({ size = 18, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
    <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4 6.2 20.5l1.1-6.5L2.6 9.4l6.5-.9L12 2.6z" />
  </svg>
);

export const IconClock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

export const IconMapPin = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Svg>
);

export const IconShield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l7 3v5c0 4.6-3 8.2-7 10-4-1.8-7-5.4-7-10V6l7-3z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);

export const IconSparkles = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11 3l1.7 4.6L17.3 9.3l-4.6 1.7L11 15.6 9.3 11 4.7 9.3 9.3 7.6 11 3z" />
    <path d="M18.5 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z" />
    <path d="M5.5 15.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2L3.8 17l1.2-.5.5-1z" />
  </Svg>
);

export const IconFlame = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.5 2 2.5 0-3 .3-5.5 1-8z" />
  </Svg>
);

export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const IconMinus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);

export const IconX = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const IconArrowRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);

export const IconSend = (p: IconProps) => (
  <Svg {...p}>
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </Svg>
);

export const IconMic = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </Svg>
);

export const IconVolume = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11 5L6 9H2v6h4l5 4V5z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </Svg>
);

export const IconUser = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
  </Svg>
);

export const IconLogOut = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5M21 12H9" />
  </Svg>
);

export const IconBag = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 7h12l1 13H5L6 7z" />
    <path d="M9 7a3 3 0 0 1 6 0" />
  </Svg>
);

export const IconReceipt = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" />
    <path d="M9 8h6M9 12h6" />
  </Svg>
);

export const IconCompass = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" />
  </Svg>
);

export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12l5 5L19 7" />
  </Svg>
);

export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </Svg>
);

export const IconBolt = (p: IconProps) => (
  <Svg {...p}>
    <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
  </Svg>
);

export const IconLeaf = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15" />
    <path d="M5 19c3-4 6-6 10-8" />
  </Svg>
);

export const IconChef = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 13a4 4 0 0 1 .6-7.9A5 5 0 0 1 16 5a4 4 0 0 1 2 8" />
    <path d="M6 13h12v3H6zM7 16v5h10v-5" />
  </Svg>
);

export const IconLock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </Svg>
);

export const IconSliders = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </Svg>
);

export const IconRefresh = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 11a8 8 0 0 0-14.5-4L4 9" />
    <path d="M4 4v5h5" />
    <path d="M4 13a8 8 0 0 0 14.5 4L20 15" />
    <path d="M20 20v-5h-5" />
  </Svg>
);

export const IconUsers = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M2.8 20c0-3.4 2.8-5.4 6.2-5.4s6.2 2 6.2 5.4" />
    <path d="M16 5.2a3.2 3.2 0 0 1 0 5.8M18 14.9c2 .6 3.4 2.2 3.4 5.1" />
  </Svg>
);

export const IconShare = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="18" cy="5" r="2.6" />
    <circle cx="6" cy="12" r="2.6" />
    <circle cx="18" cy="19" r="2.6" />
    <path d="M8.4 10.7l7.2-4.2M8.4 13.3l7.2 4.2" />
  </Svg>
);

export const IconCopy = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2.5" />
    <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
  </Svg>
);

/* ---------- Food, diet & allergens ---------- */
export const IconFlower = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 12c-1.6-2.7-1.2-5.6 0-8 1.2 2.4 1.6 5.3 0 8z" />
    <path d="M12 12c2.9-.9 5.6-.2 7.6 1.5-2.6.7-5.4.4-7.6-1.5z" />
    <path d="M12 12c.9 2.9.2 5.6-1.5 7.6-.7-2.6-.4-5.4 1.5-7.6z" />
    <path d="M12 12c-2.9.9-5.6.2-7.6-1.5 2.6-.7 5.4-.4 7.6 1.5z" />
    <path d="M12 12c1.9 1.5 4.6 1.8 7 1-1.7 2.1-4.5 2.7-7 1z" />
    <path d="M12 12c-1.9-1.5-4.6-1.8-7-1 1.7-2.1 4.5-2.7 7-1z" />
  </Svg>
);

export const IconEgg = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.2c3.5 0 6.4 5.2 6.4 9.8a6.4 6.4 0 0 1-12.8 0c0-4.6 2.9-9.8 6.4-9.8z" />
    <path d="M9.4 14.2c.3 1.6 1.4 2.6 2.9 2.9" />
  </Svg>
);

export const IconDrumstick = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15.4 4.4a4.6 4.6 0 0 1 4.2 7.6c-1.8 1.8-4.2.7-5.6 2.1l-4.5 4.5-2.6-.6-.6-2.6 4.5-4.5c1.4-1.4.3-3.8 2.1-5.6a4.6 4.6 0 0 1 2.5-.9z" />
    <path d="M7.5 15.5l-2.2 2.2" />
  </Svg>
);

export const IconWheat = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21V7" />
    <path d="M12 7c-2.3 0-3.8-1.4-3.8-3.8C10.5 3.2 12 4.6 12 7zM12 7c2.3 0 3.8-1.4 3.8-3.8C13.5 3.2 12 4.6 12 7z" />
    <path d="M12 12c-2.3 0-3.8-1.4-3.8-3.8C10.5 8.2 12 9.6 12 12zM12 12c2.3 0 3.8-1.4 3.8-3.8C13.5 8.2 12 9.6 12 12z" />
    <path d="M12 17c-2.3 0-3.8-1.4-3.8-3.8C10.5 13.2 12 14.6 12 17zM12 17c2.3 0 3.8-1.4 3.8-3.8C13.5 13.2 12 14.6 12 17z" />
  </Svg>
);

export const IconPeanut = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3c4.2 2 6.6 5.4 6.6 9.3S15.9 21 12 21s-6.6-4.8-6.6-8.7S7.8 5 12 3z" />
    <path d="M12 7.2c-1.4 2.4-1.7 6.6 0 9.6" />
  </Svg>
);

export const IconBean = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 15c0-5 4-9 9-9 3 0 5 2 5 5 0 5-4 9-9 9-3 0-5-2-5-5z" />
    <path d="M9.2 15c1.8-2.8 3.9-4.7 6.8-5.8" />
  </Svg>
);

export const IconMilk = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 3h8l2 5v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8l2-5z" />
    <path d="M6 8h12M8 3l1 5M16 3l-1 5" />
  </Svg>
);

export const IconShrimp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 9c0-3-2.5-5-6-5-4 0-8 3.5-8 8 0 3 2 5 4.5 5 2 0 3.5-1.2 3.5-3 0-1.5-1-2.4-2.3-2.4-1 0-1.8.6-2 1.4" />
    <path d="M19 9c.4 2.8-1 5-3 6.5M6 8L3.5 7M5 12H2.5M6 16l-2 1.5M9 5L8 2.5" />
  </Svg>
);

/* ---------- Meal times ---------- */
export const IconSunrise = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v5M9.5 5.5L12 3l2.5 2.5" />
    <path d="M4 18h16M6 21h12" />
    <path d="M7.5 18a4.5 4.5 0 0 1 9 0" />
  </Svg>
);

export const IconSun = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
  </Svg>
);

export const IconSunset = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 8V3M9.5 5.5L12 8l2.5-2.5" />
    <path d="M4 18h16M6 21h12" />
    <path d="M7.5 18a4.5 4.5 0 0 1 9 0" />
  </Svg>
);

export const IconMoon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
  </Svg>
);

export const IconNight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z" />
    <path d="M17 4l.7 1.5 1.5.7-1.5.7L17 8.4l-.7-1.5-1.5-.7 1.5-.7L17 4z" />
  </Svg>
);

/* ---------- Weather ---------- */
export const IconCloud = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 18.5a4.2 4.2 0 0 1-.6-8.4A5.6 5.6 0 0 1 17.2 9a4.7 4.7 0 0 1 .1 9.5H7z" />
  </Svg>
);

export const IconRain = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 15.5a4 4 0 0 1-.5-8A5.4 5.4 0 0 1 16.8 6.6a4.4 4.4 0 0 1 .2 8.9H7z" />
    <path d="M8.5 19l-1 2.2M12.5 19l-1 2.2M16.5 19l-1 2.2" />
  </Svg>
);

export const IconDrizzle = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 15.5a4 4 0 0 1-.5-8A5.4 5.4 0 0 1 16.8 6.6a4.4 4.4 0 0 1 .2 8.9H7z" />
    <path d="M9 19.2v1.6M13 19.2v1.6M17 19.2v1.6" />
  </Svg>
);

export const IconStorm = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 14.5a4 4 0 0 1-.5-8A5.4 5.4 0 0 1 16.8 5.6a4.4 4.4 0 0 1 .2 8.9H7z" />
    <path d="M13 14l-2.5 4.5h3.2L11.5 22" />
  </Svg>
);

export const IconFog = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 13.5a4 4 0 0 1-.5-8A5.4 5.4 0 0 1 16.8 4.6a4.4 4.4 0 0 1 .2 8.9H7z" />
    <path d="M5 17h14M7.5 20.5h9" />
  </Svg>
);

export const IconSnow = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8" />
    <path d="M9.5 4L12 6.2 14.5 4M9.5 20L12 17.8 14.5 20" />
  </Svg>
);

export const IconThermo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4.2 4.2 0 1 0 4 0z" />
    <path d="M12 9v8.5" />
    <path d="M17.5 6.5h3M17.5 10.5h2" />
  </Svg>
);

export const IconBroadcast = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="2" />
    <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2" />
  </Svg>
);

/* ---------- Status & UI ---------- */
export const IconCheckCircle = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.4l2.8 2.8 5.2-5.7" />
  </Svg>
);

export const IconXCircle = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </Svg>
);

export const IconParty = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20l4.5-12 7.5 7.5L4 20z" />
    <path d="M13.5 4.5c.4 1.6 1.2 2.4 2.8 2.8M17.5 3l.5 1.5L19.5 5l-1.5.5-.5 1.5-.5-1.5L15.5 5l1.5-.5.5-1.5zM19 9.5l.4 1.1 1.1.4-1.1.4-.4 1.1-.4-1.1-1.1-.4 1.1-.4.4-1.1zM9 4l.4 1.1 1.1.4-1.1.4L9 7l-.4-1.1-1.1-.4 1.1-.4L9 4z" />
  </Svg>
);

export const IconBike = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="5.5" cy="17.5" r="3" />
    <circle cx="18.5" cy="17.5" r="3" />
    <path d="M8.5 17.5H13l2-7h-2.2" />
    <path d="M15 10.5l3.5 7" />
    <path d="M14 6h2.6l1.8 4.5" />
    <path d="M5.5 14.5V12h4" />
  </Svg>
);

export const IconPackage = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
    <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
  </Svg>
);

export const IconAlert = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4l9 16H3L12 4z" />
    <path d="M12 10v4M12 17h.01" />
  </Svg>
);

export const IconInfo = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Svg>
);

export const IconBulb = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.5 18h5M10.3 21h3.4" />
    <path d="M8.5 14.5a6 6 0 1 1 7 0c-.8.7-1.2 1.4-1.3 2.5h-4.4c-.1-1.1-.5-1.8-1.3-2.5z" />
  </Svg>
);

export const IconLink = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" />
    <path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" />
  </Svg>
);

export const IconUtensils = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3v6a2 2 0 0 0 4 0V3M9 3v18" />
    <path d="M17 3c-1.5 2-2 4-2 7 0 1.7 1 3 2 3v8M17 3v18" />
  </Svg>
);

export const IconPlate = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
  </Svg>
);

export const IconStore = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 10l1.5-6h13L20 10" />
    <path d="M4 10a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 10" />
    <path d="M5 12.5V20h14v-7.5M9.5 20v-4.5h5V20" />
  </Svg>
);

export const IconWallet = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 8V7a2 2 0 0 1 2-2h12v3.5" />
    <rect x="4" y="8" width="16" height="11" rx="2.5" />
    <path d="M16 13.5h.01" />
  </Svg>
);

export const IconArrowDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </Svg>
);

/** Twiggy brand mark: a serving cloche with a sparkle. */
export const LogoMark = ({ size = 40 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <linearGradient id="tw-logo-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FF8A3D" />
        <stop offset="1" stopColor="#F0441B" />
      </linearGradient>
    </defs>
    <rect width="48" height="48" rx="15" fill="url(#tw-logo-g)" />
    <path
      d="M10.5 30.5a13.5 13.5 0 0 1 27 0"
      fill="none"
      stroke="#fff"
      strokeWidth="3"
      strokeLinecap="round"
    />
    <path d="M12 34.5h24" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    <circle cx="24" cy="14.5" r="2.6" fill="#fff" />
    <path d="M38.5 8.5l1.1 2.6 2.6 1.1-2.6 1.1-1.1 2.6-1.1-2.6-2.6-1.1 2.6-1.1 1.1-2.6z" fill="#FFE08A" />
  </svg>
);

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`logo ${compact ? 'compact' : ''}`}>
      <LogoMark size={compact ? 34 : 40} />
      {!compact && (
        <span className="logo-text">
          <span className="logo-word">twiggy</span>
          <span className="logo-tag">genie</span>
        </span>
      )}
    </span>
  );
}

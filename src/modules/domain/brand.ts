export const brand = {
  name: "Tech Stories Daily",
  shortName: "TSD",
  newsroomName: "TSD Newsroom",
  byline: "Tech Stories Daily Team",
  legacyBylines: ["TDAG News Team"] as const,
  description:
    "Independent technology journalism for Kenya and Africa, with global developments explained in context.",
  defaultSocialImage: "/brand/tsd/TSD-Social-Avatar.png",
  locale: "en_KE",
  language: "en",
  timezone: "Africa/Nairobi",
  currency: "KES",
  websiteUrl: "https://techstoriesdaily.com",
  futureMediaPlatformUrl: "https://media.techstoriesdaily.com",
  contactEmail: undefined,
  socialLinks: [] as string[],
  colors: {
    ink: "#101820",
    signal: "#FF6940",
    paper: "#F6F5F2",
    white: "#FFFFFF",
  },
  assets: {
    primary: "/brand/tsd/TSD-Primary.svg",
    primaryPng: "/brand/tsd/TSD-Primary.png",
    reversed: "/brand/tsd/TSD-Primary-Reversed.svg",
    stacked: "/brand/tsd/TSD-Stacked.svg",
    stackedReversed: "/brand/tsd/TSD-Stacked-Reversed.svg",
    monogram: "/brand/tsd/TSD-Monogram.svg",
    monogramReversed: "/brand/tsd/TSD-Monogram-Reversed.svg",
    monochrome: "/brand/tsd/TSD-Primary-Monochrome.svg",
    white: "/brand/tsd/TSD-Primary-White.svg",
    favicon: "/brand/tsd/TSD-Favicon.svg",
    faviconPng: "/brand/tsd/TSD-Favicon.png",
    faviconIco: "/brand/tsd/TSD-Favicon.ico",
    socialAvatar: "/brand/tsd/TSD-Social-Avatar.png",
    socialAvatarLight: "/brand/tsd/TSD-Social-Avatar-Light.png",
  },
} as const;

export type EditorialByline = typeof brand.byline | (typeof brand.legacyBylines)[number];

export function publicByline(value: string): string {
  return (brand.legacyBylines as readonly string[]).includes(value) ? brand.byline : value;
}

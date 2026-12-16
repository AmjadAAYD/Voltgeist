export function badgeIdToIconKey(rawId: string): string {
  const clean = (rawId || "").trim();
  if (!clean) return "badge-og-v0026";
  const map: Record<string, string> = {
    "amjad-verified": "badge-owner",
    "pixel-smith": "badge-screen-smith",
    "upvoted-10": "badge-rising-spark",
    "upvoted-100": "badge-community-pillar",
    "upvoted-500": "badge-karma-legend",
    "verified-tester": "badge-community-hero",
  };
  if (map[clean]) return map[clean];
  return clean.startsWith("badge-") ? clean : `badge-${clean}`;
}

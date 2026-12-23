export interface EnvironmentInfo {
  /** null when the browser does not say. */
  browser: string | null;
  platform: string | null;
  userAgent: string;
}

interface Brand {
  brand: string;
  version: string;
}

/** User-Agent Client Hints; Chromium only, not yet in the DOM typings. */
interface UserAgentData {
  brands: Brand[];
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<{
    fullVersionList?: Brand[];
    platformVersion?: string;
  }>;
}

export function browserFromBrands(brands: readonly Brand[]): string | null {
  // Lists include a decoy such as "Not;A=Brand" and the Chromium engine.
  const real = brands.filter((item) => !/not.?a.?brand/i.test(item.brand));
  const chosen = real.find((item) => item.brand !== "Chromium") ?? real[0];
  return chosen ? `${chosen.brand} ${chosen.version}` : null;
}

export function browserFromUserAgent(userAgent: string): string | null {
  const match = /(Edg|OPR|SamsungBrowser|Firefox|CriOS|Chrome|Version)\/([\d.]+)/.exec(userAgent);
  if (!match) return null;
  const names: Record<string, string> = {
    Edg: "Microsoft Edge",
    OPR: "Opera",
    SamsungBrowser: "Samsung Internet",
    CriOS: "Chrome (iOS)",
    Version: "Safari",
  };
  return `${names[match[1]] ?? match[1]} ${match[2]}`;
}

/** Checked in order: Android and ChromeOS user agents also mention others. */
const PLATFORMS: readonly [RegExp, string][] = [
  [/Android/, "Android"],
  [/iPhone|iPad/, "iOS"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

/** Versions are left out because modern browsers report frozen ones. */
export function platformFromUserAgent(userAgent: string): string | null {
  return PLATFORMS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
}

export async function detectEnvironment(): Promise<EnvironmentInfo> {
  const { userAgent } = navigator;
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  let brands = data?.brands ?? [];
  let platform = data?.platform || platformFromUserAgent(userAgent);

  try {
    const detail = await data?.getHighEntropyValues(["fullVersionList", "platformVersion"]);
    if (detail?.fullVersionList) brands = detail.fullVersionList;
    if (detail?.platformVersion && platform) {
      platform = `${platform} (platform version ${detail.platformVersion})`;
    }
  } catch {
    // The browser declined; keep the basic values.
  }

  return {
    browser: browserFromBrands(brands) ?? browserFromUserAgent(userAgent),
    platform,
    userAgent,
  };
}

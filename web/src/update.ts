/** Checks for a newer release each time the app opens or comes back to the front. */
declare const __APP_VERSION__: string;
declare const __BUILD__: string;
declare const __SITE__: string;
declare const __REMOTE_DATA__: boolean;

export const APP_VERSION = __APP_VERSION__;
export const BUILD = __BUILD__;
export const APK_URL = 'https://github.com/adibend/barcode-price-compare/releases/latest/download/sal-chacham.apk';

export interface RemoteVersion {
  version: string;
  build: string;
}

export function newer(remote: string, local: string): boolean {
  const a = remote.split('.').map(Number);
  const b = local.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

export async function checkForUpdate(fetcher: typeof fetch = (...a) => fetch(...a)): Promise<RemoteVersion | null> {
  const url = __REMOTE_DATA__ ? `${__SITE__}version.json` : new URL('version.json', document.baseURI).href;
  try {
    const response = await fetcher(`${url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const remote = (await response.json()) as RemoteVersion;
    return newer(remote.version, APP_VERSION) ? remote : null;
  } catch {
    return null;
  }
}

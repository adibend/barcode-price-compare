/** Nearest branch of each chain. Runs on the phone only; the location is never sent anywhere. */

export interface Point {
  lat: number;
  lon: number;
}

/** [id, name, city, lat, lon] */
export type StoreRow = [string, string, string, number, number];

export interface Stores {
  generated_at: string;
  chains: Record<string, StoreRow[]>;
}

export interface Nearest {
  name: string;
  city: string;
  km: number;
}

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function nearestBranches(stores: Stores, here: Point): Map<string, Nearest> {
  const out = new Map<string, Nearest>();
  for (const [chain, rows] of Object.entries(stores.chains)) {
    let best: Nearest | null = null;
    for (const [, name, city, lat, lon] of rows) {
      const km = distanceKm(here, { lat, lon });
      if (!best || km < best.km) best = { name, city, km };
    }
    if (best) out.set(chain, best);
  }
  return out;
}

/** Distance as people say it: "800 מ'" / "3.4 ק״מ". */
export function formatKm(km: number, lang: 'he' | 'en'): string {
  if (km < 1) return lang === 'he' ? `${Math.round(km * 10) * 100} מ׳` : `${Math.round(km * 10) * 100} m`;
  const n = km < 10 ? km.toFixed(1) : String(Math.round(km));
  return lang === 'he' ? `${n} ק״מ` : `${n} km`;
}

export function currentPosition(timeout = 15000): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('no geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60 * 1000 },
    );
  });
}

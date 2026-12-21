import { describe, expect, it } from 'vitest';
import { distanceKm, formatKm, nearestBranches, type Stores } from '../../src/geo';

describe('geo', () => {
  it('measures distance between Tel Aviv and Jerusalem', () => {
    const km = distanceKm({ lat: 32.0853, lon: 34.7818 }, { lat: 31.7683, lon: 35.2137 });
    expect(km).toBeGreaterThan(50);
    expect(km).toBeLessThan(56);
  });

  it('finds the nearest branch of each chain', () => {
    const stores: Stores = {
      generated_at: '',
      chains: {
        a: [['1', 'far', 'x', 31.0, 34.0], ['2', 'near', 'y', 32.08, 34.78]],
        b: [['9', 'only', 'z', 32.1, 34.8]],
      },
    };
    const near = nearestBranches(stores, { lat: 32.0853, lon: 34.7818 });
    expect(near.get('a')?.name).toBe('near');
    expect(near.get('b')?.km).toBeLessThan(3);
  });

  it('formats distances', () => {
    expect(formatKm(0.84, 'he')).toBe('800 מ׳');
    expect(formatKm(3.42, 'en')).toBe('3.4 km');
    expect(formatKm(23.6, 'he')).toBe('24 ק״מ');
  });
});

import type { QualityLevel } from '../core/settings';

/** Everything that scales with the quality setting, in one place. */
export interface Quality {
  pixelRatio: number;
  shadowSize: number;
  msaa: number;
  ambientOcclusion: boolean;
  bloom: boolean;
  furShells: number;
  bodyCell: number;
  /** Height in pixels of the picture the dressing mirror reflects. */
  mirror: number;
}

export function qualityFor(level: QualityLevel): Quality {
  const dpr = globalThis.devicePixelRatio ?? 1;
  switch (level) {
    case 'low':
      return { pixelRatio: Math.min(dpr, 1), shadowSize: 1024, msaa: 0, ambientOcclusion: false, bloom: true, furShells: 6, bodyCell: 0.03, mirror: 512 };
    case 'high':
      return { pixelRatio: Math.min(dpr, 2), shadowSize: 2048, msaa: 4, ambientOcclusion: true, bloom: true, furShells: 20, bodyCell: 0.02, mirror: 1024 };
    default:
      return { pixelRatio: Math.min(dpr, 1.25), shadowSize: 1024, msaa: 4, ambientOcclusion: true, bloom: true, furShells: 12, bodyCell: 0.024, mirror: 768 };
  }
}

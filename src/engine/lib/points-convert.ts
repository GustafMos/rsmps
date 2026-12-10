/** Runtime converters for the Points ways listed in lib/points-rules.ts, keyed by way id. Used by convert-run.ts. */
import type { ConvertRunner } from '../conversions';

export const POINTS_RUNNERS: Record<string, ConvertRunner> = {};

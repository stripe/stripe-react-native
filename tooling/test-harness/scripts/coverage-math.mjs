export const METRICS = ['statements', 'branches', 'functions', 'lines'];

// Istanbul floors a percentage to two decimals. Floors are those hundredths.
export function istanbulPercent(covered, total) {
  if (total > 0) {
    const tmp = (1000 * 100 * covered) / total;
    return Math.floor(tmp / 10) / 100;
  }
  return 100;
}

export const toBasisPoints = (pct) => Math.round(pct * 100);
export const fromBasisPoints = (bp) => bp / 100;

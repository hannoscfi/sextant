/**
 * Formats numbers and units for display.
 */

export function formatNumber(value, digits) {
  return value.toLocaleString("en-GB", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatDegrees(value) {
  return `${formatNumber(value, 1)}°`;
}

/** Signed angular error with a real minus sign. */
export function formatSigned(value) {
  const sign = value < 0 ? "−" : "+";
  return `${sign}${formatDegrees(Math.abs(value))}`;
}

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Compass direction with its abbreviation, e.g. "143° SE". */
export function formatDirection(value) {
  const point = POINTS[Math.round(value / 45) % POINTS.length];
  // Non-breaking space keeps number and abbreviation on one line.
  return `${formatNumber(value, 0)}° ${point}`;
}

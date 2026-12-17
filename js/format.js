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

/** Distance with two significant digits. More would pretend accuracy. */
export function formatDistance(kilometers) {
  const digits = Math.max(1, Math.ceil(Math.log10(Math.max(1, kilometers))));
  const step = 10 ** Math.max(0, digits - 2);
  const rounded = Math.round(kilometers / step) * step;
  return `${formatNumber(rounded, 0)}\u00a0km`;
}

/** Time of day on the phone's clock, e.g. "15:30". */
export function formatTime(date) {
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Coordinates as on a nautical chart, e.g. "49.0° N, 8.4° E". */
export function formatPlace({ latitude, longitude }) {
  const format = (value, [positive, negative]) =>
    `${formatDegrees(Math.abs(value))}\u00a0${value < 0 ? negative : positive}`;
  return `${format(latitude, "NS")}, ${format(longitude, "EW")}`;
}

/**
 * Zahlen und Einheiten für die deutsche Anzeige.
 */

import { KM_PER_DEGREE } from "./solar.js";

export function formatNumber(value, digits) {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatDegrees(value) {
  return `${formatNumber(value, 2)}°`;
}

/** Winkelfehler mit Vorzeichen und der Entfernung, der er entspricht. */
export function formatError(value) {
  const kilometers = formatNumber(Math.abs(value) * KM_PER_DEGREE, 0);
  // Geschütztes Leerzeichen, damit Zahl und Einheit in einer Zeile bleiben.
  return `${value > 0 ? "+" : ""}${formatDegrees(value)} (${kilometers}\u00a0km)`;
}

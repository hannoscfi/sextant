/**
 * Key figures for series of values (sensor windows, lists of errors).
 */

import { wrapDegrees, wrapDirection } from "./geo.js";

const DEG = Math.PI / 180;

/** Arithmetic mean. Returns NaN for an empty list. */
export function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Sample standard deviation. Returns 0 for fewer than two values. */
export function standardDeviation(values) {
  if (values.length < 2) {
    return 0;
  }
  const average = mean(values);
  const squares = values.map((value) => (value - average) ** 2);
  return Math.sqrt(
    squares.reduce((sum, value) => sum + value, 0) / (values.length - 1),
  );
}

/**
 * Mean of directions in degrees. The arithmetic mean fails around north: the
 * mean of 359 and 1 has to be 0, not 180. Adding unit vectors avoids this.
 */
export function circularMean(directions) {
  const x = mean(directions.map((direction) => Math.cos(direction * DEG)));
  const y = mean(directions.map((direction) => Math.sin(direction * DEG)));
  return wrapDirection(Math.atan2(y, x) / DEG);
}

/** Standard deviation of directions around their circular mean. */
export function circularDeviation(directions) {
  const center = circularMean(directions);
  return standardDeviation(
    directions.map((direction) => wrapDegrees(direction - center)),
  );
}

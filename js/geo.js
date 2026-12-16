/**
 * Angles and directions on the globe.
 */

const DEG = Math.PI / 180;

/** Wraps an angle into the range [-180, 180). */
export function wrapDegrees(degrees) {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/** Wraps a compass direction into the range [0, 360). */
export function wrapDirection(degrees) {
  return ((degrees % 360) + 360) % 360;
}

/**
 * Direction in which one place lies as seen from another, along the shortest
 * path. All values are in degrees.
 *
 * @returns {number} Direction clockwise from true north, from 0 to 360
 */
export function getBearing(
  fromLatitude,
  fromLongitude,
  toLatitude,
  toLongitude,
) {
  const from = fromLatitude * DEG;
  const to = toLatitude * DEG;
  const difference = (toLongitude - fromLongitude) * DEG;
  const east = Math.sin(difference) * Math.cos(to);
  const north =
    Math.cos(from) * Math.sin(to) -
    Math.sin(from) * Math.cos(to) * Math.cos(difference);
  return wrapDirection(Math.atan2(east, north) / DEG);
}

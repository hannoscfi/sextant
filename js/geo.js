/**
 * Angles and directions on the globe.
 */

const DEG = Math.PI / 180;

/** Length of one degree on the earth's surface in kilometres. */
export const KM_PER_DEGREE = 111.2;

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

/** Angle between two places, seen from the centre of the earth, in degrees. */
export function getAngularDistance(a, b) {
  const lat1 = a.latitude * DEG;
  const lat2 = b.latitude * DEG;
  const halfLat = (lat2 - lat1) / 2;
  const halfLon = ((b.longitude - a.longitude) * DEG) / 2;
  const h =
    Math.sin(halfLat) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(halfLon) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / DEG;
}

/** Distance along the surface of the earth in kilometres. */
export function getDistance(a, b) {
  return getAngularDistance(a, b) * KM_PER_DEGREE;
}

/**
 * Place that is reached from a start in a given direction.
 *
 * @param {{latitude: number, longitude: number}} start
 * @param {number} bearing Initial direction in degrees
 * @param {number} distance Angle on the sphere in degrees
 */
export function getDestination(start, bearing, distance) {
  const lat = start.latitude * DEG;
  const [b, d] = [bearing * DEG, distance * DEG];
  const sinLat =
    Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(b);
  const longitude =
    start.longitude +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat),
      Math.cos(d) - Math.sin(lat) * sinLat,
    ) /
      DEG;
  return {
    latitude: Math.asin(Math.max(-1, Math.min(1, sinLat))) / DEG,
    longitude: wrapDegrees(longitude),
  };
}

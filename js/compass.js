/**
 * Compass direction of the rear camera.
 *
 * A phone compass is most reliable when the phone lies flat, but to aim at the
 * sun it has to be held upright. The app therefore reads the compass while the
 * phone is flat and then follows the turn with the motion sensors, which do
 * not depend on the magnetic field.
 */

import { wrapDirection } from "./geo.js";
import { circularMean, circularDeviation } from "./statistics.js";

const DEG = Math.PI / 180;

/**
 * Above this error in degrees, as reported by iOS, the compass counts as
 * disturbed. Inside a building it was exceeded, but the value is provisional.
 */
export const MAX_COMPASS_ERROR = 25;

/**
 * Direction of the rear camera in the reference frame of the motion sensors.
 * Its zero direction is arbitrary on iOS, see getNorthOffset().
 *
 * This is the horizontal part of the negative z axis of the device after
 * rotating it by alpha, beta and gamma (order Z-X'-Y'' as in the W3C
 * specification). Near the zenith the horizontal part vanishes and the
 * direction becomes meaningless.
 *
 * @returns {number} Degrees clockwise, from 0 to 360
 */
export function getCameraDirection(alpha, beta, gamma) {
  const [a, b, c] = [alpha * DEG, beta * DEG, gamma * DEG];
  const east =
    -Math.cos(a) * Math.sin(c) - Math.sin(a) * Math.sin(b) * Math.cos(c);
  const north =
    -Math.sin(a) * Math.sin(c) + Math.cos(a) * Math.sin(b) * Math.cos(c);
  return wrapDirection(Math.atan2(east, north) / DEG);
}

/**
 * Determines by how much the frame of the motion sensors is turned away from
 * magnetic north. With the phone flat, its top edge points to -alpha in that
 * frame, while the compass reports the same direction relative to north.
 *
 * @param {{alpha: number, compass: ?number}[]} samples Taken while flat
 * @returns {?{offset: number, deviation: number}} null without compass values
 */
export function getNorthOffset(samples) {
  const offsets = samples
    .filter((sample) => sample.compass !== null)
    .map((sample) => sample.compass + sample.alpha);
  if (offsets.length === 0) {
    return null;
  }
  return {
    offset: circularMean(offsets),
    deviation: circularDeviation(offsets),
  };
}

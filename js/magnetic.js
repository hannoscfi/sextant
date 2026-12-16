/**
 * Magnetic declination: by how much does a compass deviate from true north?
 *
 * Evaluates the World Magnetic Model, a spherical harmonic series for the main
 * magnetic field of the earth. It is the model used in aviation and shipping.
 */

import { COEFFICIENTS, EPOCH } from "../data/wmm2025.js";

const DEG = Math.PI / 180;
const MAX_DEGREE = 12;
const MS_PER_YEAR = 365.25 * 86400000;

/** Radius the model refers to and the WGS84 ellipsoid, in km. */
const REFERENCE_RADIUS = 6371.2;
const SEMI_MAJOR_AXIS = 6378.137;
const ECCENTRICITY_SQUARED = 0.00669437999014;

/** Table index for degree n and order m. */
const at = (n, m) => (n * (n + 1)) / 2 + m;

/** Converts a date to a decimal year such as 2026.96. */
export function getDecimalYear(date) {
  return 2000 + (date.getTime() - Date.UTC(2000, 0, 1, 12)) / MS_PER_YEAR;
}

/** Constant factors of the recursion below, calculated only once. */
const RECURSION = [];
for (let n = 1; n <= MAX_DEGREE; n += 1) {
  for (let m = 0; m <= n; m += 1) {
    const scale = Math.sqrt(n * n - m * m);
    RECURSION.push({
      isDiagonal: n === m,
      last: n === m ? at(n - 1, n - 1) : at(n - 1, m),
      beforeLast: n - 2 >= m ? at(n - 2, m) : 0,
      // n === 1 is not normalised, all other diagonal terms are.
      first: n === m ? Math.sqrt((2 * n - 1) / (2 * n)) : (2 * n - 1) / scale,
      second: n - 2 >= m ? Math.sqrt((n - 1) ** 2 - m * m) / scale : 0,
    });
  }
}
RECURSION[1].first = 1;

/**
 * Associated Legendre functions in Schmidt normalisation and their derivatives
 * with respect to the colatitude, built up by recursion.
 */
function getLegendre(cosTheta, sinTheta) {
  const values = [1];
  const slopes = [0];
  for (const { isDiagonal, last, beforeLast, first, second } of RECURSION) {
    if (isDiagonal) {
      values.push(first * sinTheta * values[last]);
      slopes.push(
        first * (sinTheta * slopes[last] + cosTheta * values[last]),
      );
    } else {
      values.push(
        first * cosTheta * values[last] - second * values[beforeLast],
      );
      slopes.push(
        first * (cosTheta * slopes[last] - sinTheta * values[last]) -
          second * slopes[beforeLast],
      );
    }
  }
  return { values, slopes };
}

/**
 * @param {number} latitude Geographic latitude in degrees
 * @param {number} longitude Longitude in degrees
 * @param {number} year Decimal year, the model is valid from 2025 to 2030
 * @param {number} height Height above the ellipsoid in km
 * @returns {number} Declination in degrees, positive if the needle points east
 */
export function getDeclination(latitude, longitude, year, height = 0) {
  // Latitude refers to the ellipsoid, the series to the centre of the earth.
  const sinLat = Math.sin(latitude * DEG);
  const cosLat = Math.cos(latitude * DEG);
  const curvature =
    SEMI_MAJOR_AXIS / Math.sqrt(1 - ECCENTRICITY_SQUARED * sinLat ** 2);
  const axial = (curvature * (1 - ECCENTRICITY_SQUARED) + height) * sinLat;
  const radial = (curvature + height) * cosLat;
  const radius = Math.hypot(axial, radial);
  const cosTheta = axial / radius;
  // Directly at the poles there is no direction, so stay just beside them.
  const sinTheta = Math.max(1e-9, radial / radius);

  const { values, slopes } = getLegendre(cosTheta, sinTheta);
  // Calculated once per degree and order, because this runs very often while
  // the uncertainty area is being determined.
  const steps = Array.from({ length: MAX_DEGREE + 1 }, (_, index) => index);
  const cosines = steps.map((m) => Math.cos(m * longitude * DEG));
  const sines = steps.map((m) => Math.sin(m * longitude * DEG));
  const powers = steps.map((n) => (REFERENCE_RADIUS / radius) ** (n + 2));
  let north = 0;
  let east = 0;
  let down = 0;
  for (const [n, m, g0, h0, gRate, hRate] of COEFFICIENTS) {
    const g = g0 + gRate * (year - EPOCH);
    const h = h0 + hRate * (year - EPOCH);
    const index = at(n, m);
    const along = g * cosines[m] + h * sines[m];
    const across = g * sines[m] - h * cosines[m];
    north += powers[n] * along * slopes[index];
    east += (powers[n] * m * across * values[index]) / sinTheta;
    down -= powers[n] * (n + 1) * along * values[index];
  }

  // Rotate from the geocentric back to the local horizontal plane.
  const tilt = Math.atan2(cosTheta, sinTheta) - latitude * DEG;
  const horizontal = north * Math.cos(tilt) - down * Math.sin(tilt);
  return Math.atan2(east, horizontal) / DEG;
}

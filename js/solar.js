/**
 * Solar position: where is the sun at a given moment?
 *
 * Uses the approximation from Jean Meeus, "Astronomical Algorithms"
 * (chapter 25). Its error is about 0.01°, far below what a phone sensor can
 * resolve.
 *
 * All angles passed into or out of this module are in degrees.
 */

import { getBearing, wrapDegrees } from "./geo.js";

const DEG = Math.PI / 180;

const sin = (degrees) => Math.sin(degrees * DEG);
const cos = (degrees) => Math.cos(degrees * DEG);
const tan = (degrees) => Math.tan(degrees * DEG);

/**
 * Calculates the subsolar point, the place where the sun is directly overhead.
 * It is the centre of every circle of position.
 *
 * @param {Date} date Time of the measurement
 * @returns {{latitude: number, longitude: number}}
 */
export function getSubsolarPoint(date) {
  const julianDay = date.getTime() / 86400000 + 2440587.5;
  const daysSince2000 = julianDay - 2451545;
  const t = daysSince2000 / 36525;

  const meanLongitude = 280.46646 + t * (36000.76983 + 0.0003032 * t);
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);

  // The earth's orbit is an ellipse: correction relative to a circle.
  const equationOfCenter =
    sin(meanAnomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    sin(2 * meanAnomaly) * (0.019993 - 0.000101 * t) +
    sin(3 * meanAnomaly) * 0.000289;

  // Correction for nutation and aberration.
  const moonNode = 125.04 - 1934.136 * t;
  const eclipticLongitude =
    meanLongitude + equationOfCenter - 0.00569 - 0.00478 * sin(moonNode);
  const obliquity = 23.439291 - 0.0130042 * t + 0.00256 * cos(moonNode);

  const declination =
    Math.asin(sin(obliquity) * sin(eclipticLongitude)) / DEG;
  const rightAscension =
    Math.atan2(
      cos(obliquity) * sin(eclipticLongitude),
      cos(eclipticLongitude),
    ) / DEG;

  const siderealTime = 280.46061837 + 360.98564736629 * daysSince2000;

  return {
    latitude: declination,
    longitude: wrapDegrees(rightAscension - siderealTime),
  };
}

/**
 * Atmospheric refraction (Sæmundsson's formula). It makes the sun appear
 * higher than it is, by about half a degree at the horizon.
 *
 * @param {number} altitude Geometric altitude in degrees
 * @returns {number} Apparent lift in degrees
 */
export function getRefraction(altitude) {
  if (altitude < -1) {
    return 0;
  }
  return 1.02 / tan(altitude + 10.3 / (altitude + 5.11)) / 60;
}

/**
 * Calculates how high above the horizon the sun appears at a given place
 * (including refraction).
 *
 * @param {Date} date Point in time
 * @param {number} latitude Latitude, north is positive
 * @param {number} longitude Longitude, east is positive
 * @returns {number} Altitude in degrees, negative below the horizon
 */
export function getSunAltitude(date, latitude, longitude) {
  const subsolar = getSubsolarPoint(date);
  const sinAltitude =
    sin(latitude) * sin(subsolar.latitude) +
    cos(latitude) *
      cos(subsolar.latitude) *
      cos(longitude - subsolar.longitude);
  const altitude = Math.asin(Math.min(1, Math.max(-1, sinAltitude))) / DEG;

  return altitude + getRefraction(altitude);
}

/**
 * Calculates the compass direction in which the sun is seen. It equals the
 * direction towards the subsolar point, because the sun is right above it.
 *
 * @returns {number} Degrees clockwise from true north, from 0 to 360
 */
export function getSunDirection(date, latitude, longitude) {
  const subsolar = getSubsolarPoint(date);
  return getBearing(
    latitude,
    longitude,
    subsolar.latitude,
    subsolar.longitude,
  );
}

/** Reverses the refraction: geometric altitude of a sun seen at `apparent`. */
export function removeRefraction(apparent) {
  let altitude = apparent;
  // The correction is tiny and changes slowly, so this converges immediately.
  for (let i = 0; i < 5; i += 1) {
    altitude = apparent - getRefraction(altitude);
  }
  return altitude;
}

/**
 * Position from one look at the sun ("quick fix").
 *
 * The altitude of the sun says how far away the subsolar point is. All places
 * at this distance form the circle of position. The compass direction of the
 * sun says where on this circle the observer is.
 */

import {
  getAngularDistance,
  getBearing,
  getDestination,
  getDistance,
  KM_PER_DEGREE,
  wrapDegrees,
} from "./geo.js";
import { getDecimalYear, getDeclination } from "./magnetic.js";
import { getSubsolarPoint, removeRefraction } from "./solar.js";

/**
 * Two error sources with normal distribution stay within this multiple of
 * their standard deviations in 90 % of all cases (chi-squared, 2 degrees).
 */
const AREA_FACTOR = Math.sqrt(4.605);
/** The same for a single error source, which dominates the distance. */
const DISTANCE_FACTOR = 1.645;

/** Places beyond these latitudes are considered implausible. */
const POLAR_LATITUDE = 66.5;

/** Step size in degrees when searching the circle of position. */
const SEARCH_STEP = 2;
/** A sighting that misses every place by more than this is contradictory. */
const MAX_MISMATCH = 30;

/** Number of corners of circle and uncertainty area. */
const CIRCLE_POINTS = 180;
const AREA_POINTS = 72;
/** Longest edge of the area in degrees around the subsolar point. */
const MAX_EDGE = 2;

/**
 * @typedef {object} Place
 * @property {number} latitude
 * @property {number} longitude
 *
 * @typedef {object} Sighting One measurement of the sun
 * @property {Date} date
 * @property {number} altitude Apparent altitude in degrees
 * @property {?number} compass Direction relative to magnetic north
 */

const isPolar = ({ latitude }) => Math.abs(latitude) > POLAR_LATITUDE;

/**
 * Difference between the direction in which the sun is seen at a place and the
 * measured one. The compass value is corrected by the declination there.
 */
function getDirectionError({ compass, date }, subsolar, place) {
  const { latitude, longitude } = place;
  const expected = getBearing(
    latitude,
    longitude,
    subsolar.latitude,
    subsolar.longitude,
  );
  const declination = getDeclination(latitude, longitude, getDecimalYear(date));
  return wrapDegrees(expected - compass - declination);
}

/** Narrows down where a function changes its sign. */
function bisect(getValue, start, end) {
  const isPositive = getValue(start) > 0;
  let [low, high] = [start, end];
  for (let i = 0; i < 30; i += 1) {
    const middle = (low + high) / 2;
    if (getValue(middle) > 0 === isPositive) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

/** Finds the lowest point of a function that has a single dip. */
function findMinimum(getValue, start, end) {
  let [low, high] = [start, end];
  for (let i = 0; i < 40; i += 1) {
    const third = (high - low) / 3;
    if (getValue(low + third) < getValue(high - third)) {
      high -= third;
    } else {
      low += third;
    }
  }
  return (low + high) / 2;
}

/**
 * Finds the places that match a sighting.
 *
 * Walks once around the circle of position and looks for the points at which
 * the sun is seen in the measured direction. A formula exists as well, but it
 * cannot include the declination, which differs from place to place.
 *
 * @param {Sighting} sighting
 * @returns {Place[]} Usually one place, sometimes two or more, none if the
 *   sighting is contradictory. Polar regions only appear without alternative.
 */
export function findPlaces(sighting) {
  const subsolar = getSubsolarPoint(sighting.date);
  const radius = 90 - removeRefraction(sighting.altitude);
  const getPlace = (angle) => getDestination(subsolar, angle, radius);
  const getError = (angle) =>
    getDirectionError(sighting, subsolar, getPlace(angle));

  const errors = [];
  for (let angle = 0; angle < 360; angle += SEARCH_STEP) {
    errors.push(getError(angle));
  }

  const matches = [];
  const nearMisses = [];
  errors.forEach((error, index) => {
    const angle = index * SEARCH_STEP;
    const previous = errors.at(index - 1);
    const next = errors[(index + 1) % errors.length];
    // Jumps from -180 to 180 change the sign as well, but are no match.
    if (error > 0 !== next > 0 && Math.abs(error - next) < 180) {
      matches.push(bisect(getError, angle, angle + SEARCH_STEP));
    }
    // Between two steps the error may reach zero and turn back. Then there are
    // two matches close together, or the closest approach is a near miss.
    const sign = Math.sign(error);
    const isDip =
      previous * sign >= error * sign && next * sign > error * sign;
    if (isDip && previous * sign > 0 && next * sign > 0) {
      const [start, end] = [angle - SEARCH_STEP, angle + SEARCH_STEP];
      const lowest = findMinimum((x) => getError(x) * sign, start, end);
      const mismatch = getError(lowest) * sign;
      if (mismatch < 0) {
        matches.push(
          bisect(getError, start, lowest),
          bisect(getError, lowest, end),
        );
      } else if (mismatch < MAX_MISMATCH) {
        nearMisses.push({ angle: lowest, mismatch });
      }
    }
  });

  if (matches.length === 0 && nearMisses.length > 0) {
    nearMisses.sort((a, b) => a.mismatch - b.mismatch);
    matches.push(nearMisses[0].angle);
  }
  const places = matches.map(getPlace);
  const plausible = places.filter((place) => !isPolar(place));
  return plausible.length > 0 ? plausible : places;
}

/** All places that see the sun at the measured altitude, as a closed ring. */
export function getCircleOfPosition({ date, altitude }) {
  const subsolar = getSubsolarPoint(date);
  const radius = 90 - removeRefraction(altitude);
  return Array.from({ length: CIRCLE_POINTS + 1 }, (_, index) =>
    getDestination(subsolar, (index * 360) / CIRCLE_POINTS, radius),
  );
}

/**
 * Outline of all places whose expected sighting differs from the real one by
 * no more than `factor` standard deviations.
 *
 * The search runs outwards from the position, in coordinates around the
 * subsolar point (distance and angle). The long and curved area is almost an
 * ellipse there.
 *
 * @returns {{corners: number[][], getPlace: function(number, number): Place}}
 *   Corners in these coordinates and the function that turns them into places
 */
function getOutline(sighting, place, errors, factor) {
  const subsolar = getSubsolarPoint(sighting.date);
  const measured = 90 - removeRefraction(sighting.altitude);
  const distance = getAngularDistance(subsolar, place);
  const angle = getBearing(
    subsolar.latitude,
    subsolar.longitude,
    place.latitude,
    place.longitude,
  );
  const getPlace = (away, around) =>
    getDestination(subsolar, angle + around, distance + away);
  const getError = (away, around) =>
    getDirectionError(sighting, subsolar, getPlace(away, around));

  const isInside = (away, around) => {
    const isPossible =
      Math.abs(around) < 180 && distance + away > 0 && distance + away < 90;
    if (!isPossible || (isPolar(getPlace(away, around)) && !isPolar(place))) {
      return false;
    }
    const deviation = Math.hypot(
      (distance + away - measured) / errors.altitude,
      getError(away, around) / errors.compass,
    );
    return deviation <= factor;
  };

  // Step size along the circle that changes the direction by about one
  // standard deviation.
  const slope = Math.abs(wrapDegrees(getError(0, 1) - getError(0, 0)));
  const unit = errors.compass / Math.max(slope, 0.1);

  const corners = Array.from({ length: AREA_POINTS }, (_, index) => {
    const phi = (index * 2 * Math.PI) / AREA_POINTS;
    const away = -Math.sin(phi) * errors.altitude;
    const around = -Math.cos(phi) * unit;
    let inside = 0;
    let outside = factor / 2;
    while (isInside(away * outside, around * outside)) {
      inside = outside;
      outside *= 1.3;
    }
    for (let i = 0; i < 12; i += 1) {
      const middle = (inside + outside) / 2;
      if (isInside(away * middle, around * middle)) {
        inside = middle;
      } else {
        outside = middle;
      }
    }
    return [away * inside, around * inside];
  });
  return { corners, getPlace };
}

/**
 * Area that contains the true place with 90 % probability.
 *
 * @param {Sighting} sighting
 * @param {Place} place Calculated position
 * @param {{altitude: number, compass: number}} errors Standard deviations
 * @returns {Place[]} Outline of the area
 */
export function getUncertaintyArea(sighting, place, errors) {
  const { corners, getPlace } = getOutline(
    sighting,
    place,
    errors,
    AREA_FACTOR,
  );
  // At the ends of a long area the corners are far apart. Points in between
  // keep the outline on its curve instead of cutting straight across.
  return corners.flatMap(([away, around], index) => {
    const [nextAway, nextAround] = corners[(index + 1) % corners.length];
    const steps = Math.ceil(Math.abs(nextAround - around) / MAX_EDGE) || 1;
    return Array.from({ length: steps }, (_, step) =>
      getPlace(
        away + ((nextAway - away) * step) / steps,
        around + ((nextAround - around) * step) / steps,
      ),
    );
  });
}

/**
 * Distance within which the true place lies with 90 % probability, in km.
 *
 * The area reaches farther on one side than on the other. The average of both
 * sides describes the typical distance, the tests confirm this by simulation.
 */
export function getUncertainty(sighting, place, errors) {
  const { corners, getPlace } = getOutline(
    sighting,
    place,
    errors,
    DISTANCE_FACTOR,
  );
  const distances = corners.map((corner) =>
    getDistance(place, getPlace(...corner)),
  );
  const quarter = AREA_POINTS / 4;
  const oneSide = distances.filter(
    (_, index) => index < quarter || index > 3 * quarter,
  );
  const otherSide = distances.slice(quarter, 3 * quarter);
  return (Math.max(...oneSide) + Math.max(...otherSide)) / 2;
}

/** How far a place is from the circle of position, in km. */
export function getDistanceToCircle({ date, altitude }, place) {
  const radius = 90 - removeRefraction(altitude);
  const distance = getAngularDistance(getSubsolarPoint(date), place);
  return Math.abs(distance - radius) * KM_PER_DEGREE;
}

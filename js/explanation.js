/**
 * Breaks a sighting down into the steps of the calculation, for the guide.
 * The position itself comes from fix.js, nothing is calculated differently.
 */

import { findPlaces } from "./fix.js";
import { getDistance, KM_PER_DEGREE, wrapDirection } from "./geo.js";
import { getDecimalYear, getDeclination } from "./magnetic.js";
import {
  getSubsolarPoint,
  getSunAltitude,
  getSunDirection,
  removeRefraction,
} from "./solar.js";

/** Shown as long as there is no sighting of one's own. */
const EXAMPLE = {
  date: new Date("2027-02-15T11:00:00Z"),
  place: { latitude: 49.01, longitude: 8.4 },
};

/** One decimal, so that the numbers shown add up exactly. */
const round = (value) => Math.round(value * 10) / 10;

/** The sighting that somebody at a place would make with perfect sensors. */
export function createSighting(date, { latitude, longitude }) {
  const declination = getDeclination(latitude, longitude, getDecimalYear(date));
  return {
    date,
    altitude: getSunAltitude(date, latitude, longitude),
    compass: wrapDirection(
      getSunDirection(date, latitude, longitude) - declination,
    ),
  };
}

export function getExample() {
  const { date, place } = EXAMPLE;
  return { sighting: createSighting(date, place), place };
}

/** How far the position moves if the compass is off by one degree, in km. */
function getCompassEffect(sighting, place) {
  const distances = [-1, 1].map((error) => {
    const compass = wrapDirection(sighting.compass + error);
    const places = findPlaces({ ...sighting, compass });
    return Math.min(...places.map((other) => getDistance(place, other)));
  });
  return (distances[0] + distances[1]) / 2;
}

/**
 * @param {import("./fix.js").Sighting} sighting With a compass value
 * @param {import("./fix.js").Place} place Position calculated from it
 */
export function explainSighting(sighting, place) {
  const height = round(removeRefraction(sighting.altitude));
  const distance = round(90 - height);
  const compass = round(sighting.compass);
  const declination = round(
    getDeclination(
      place.latitude,
      place.longitude,
      getDecimalYear(sighting.date),
    ),
  );
  return {
    height,
    distance,
    kilometers: distance * KM_PER_DEGREE,
    subsolar: getSubsolarPoint(sighting.date),
    compass,
    declination,
    direction: wrapDirection(round(compass + declination)),
    compassEffect: getCompassEffect(sighting, place),
  };
}

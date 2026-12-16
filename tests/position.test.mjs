/**
 * Checks magnetic declination and position calculation.
 * Run in the project folder: node --test tests/
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  findPlaces,
  getCircleOfPosition,
  getDistanceToCircle,
  getUncertainty,
  getUncertaintyArea,
} from "../js/fix.js";
import {
  getAngularDistance,
  getBearing,
  getDestination,
  getDistance,
  wrapDegrees,
} from "../js/geo.js";
import { getDecimalYear, getDeclination } from "../js/magnetic.js";
import { getSunAltitude, getSunDirection } from "../js/solar.js";
import { WMM_TEST_VALUES } from "./wmm-values.mjs";

const PLACES = {
  Karlsruhe: { latitude: 49.01, longitude: 8.4 },
  Sydney: { latitude: -33.87, longitude: 151.21 },
  Quito: { latitude: -0.18, longitude: -78.47 },
  Suva: { latitude: -18.14, longitude: 178.44 },
  Reykjavik: { latitude: 64.15, longitude: -21.94 },
  Honolulu: { latitude: 21.31, longitude: -157.86 },
};

/** What a perfect phone would measure at a place. */
function observe(date, { latitude, longitude }) {
  return {
    date,
    altitude: getSunAltitude(date, latitude, longitude),
    compass:
      getSunDirection(date, latitude, longitude) -
      getDeclination(latitude, longitude, getDecimalYear(date)),
  };
}

test("Declination matches all official test values", () => {
  assert.equal(WMM_TEST_VALUES.length, 100);
  for (const [year, height, latitude, longitude, expected] of WMM_TEST_VALUES) {
    const actual = getDeclination(latitude, longitude, year, height);
    assert.ok(
      Math.abs(wrapDegrees(actual - expected)) <= 0.0051,
      `${latitude}/${longitude}: ${actual} instead of ${expected}`,
    );
  }
});

test("Destination is the reverse of distance and bearing", () => {
  const start = PLACES.Suva;
  const end = getDestination(start, 70, 25);
  assert.ok(Math.abs(getAngularDistance(start, end) - 25) < 1e-9);
  const bearing = getBearing(
    start.latitude,
    start.longitude,
    end.latitude,
    end.longitude,
  );
  assert.ok(Math.abs(bearing - 70) < 1e-9);
});

test("Perfect sightings lead to the true place within 1 km", () => {
  let checked = 0;
  for (const [name, place] of Object.entries(PLACES)) {
    for (const day of ["2027-01-19", "2027-04-10", "2027-06-21"]) {
      for (let hour = 0; hour < 24; hour += 1) {
        const date = new Date(Date.parse(`${day}T00:20:00Z`) + hour * 3600000);
        const sighting = observe(date, place);
        if (sighting.altitude < 5 || sighting.altitude > 85) {
          continue;
        }
        const errors = findPlaces(sighting).map((found) =>
          getDistance(found, place),
        );
        assert.ok(
          Math.min(...errors) < 1,
          `${name} ${date.toISOString()}: ${errors} km`,
        );
        checked += 1;
      }
    }
  }
  assert.ok(checked > 150);
});

test("In January Karlsruhe is found, but not its twin in Antarctica", () => {
  const sighting = observe(new Date("2027-01-19T09:00:00Z"), PLACES.Karlsruhe);
  const places = findPlaces(sighting);
  assert.equal(places.length, 1);
  assert.ok(getDistance(places[0], PLACES.Karlsruhe) < 1);
});

test("A sighting that fits two plausible places returns both", () => {
  const southernOcean = { latitude: -60, longitude: -60 };
  const sighting = observe(new Date("2027-01-19T00:00:00Z"), southernOcean);
  const places = findPlaces(sighting);
  assert.equal(places.length, 2);
  for (const { latitude, longitude } of places) {
    const { altitude, compass } = observe(sighting.date, {
      latitude,
      longitude,
    });
    assert.ok(Math.abs(altitude - sighting.altitude) < 0.01);
    assert.ok(Math.abs(wrapDegrees(compass - sighting.compass)) < 0.01);
  }
});

test("Every place on the circle of position sees the sun equally high", () => {
  const sighting = observe(new Date("2027-02-15T11:00:00Z"), PLACES.Karlsruhe);
  assert.ok(getDistanceToCircle(sighting, PLACES.Karlsruhe) < 0.1);
  for (const { latitude, longitude } of getCircleOfPosition(sighting)) {
    const altitude = getSunAltitude(sighting.date, latitude, longitude);
    assert.ok(Math.abs(altitude - sighting.altitude) < 0.001);
  }
});

/** Repeatable random numbers (mulberry32), so that the test never flickers. */
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ray casting on a plane around the polygon, precise enough for this size. */
function contains(area, place) {
  const points = area.map(({ latitude, longitude }) => [
    wrapDegrees(longitude - place.longitude),
    latitude - place.latitude,
  ]);
  let isInside = false;
  points.forEach(([x1, y1], index) => {
    const [x2, y2] = points.at(index - 1);
    if (y1 > 0 !== y2 > 0 && x1 - (y1 * (x2 - x1)) / (y2 - y1) > 0) {
      isInside = !isInside;
    }
  });
  return isInside;
}

test("Uncertainty area and distance hold in 85 to 95 % of cases", () => {
  const random = createRandom(1);
  const getNormal = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const cases = [
    ["2027-02-15T11:00:00Z", { altitude: 1, compass: 5 }],
    ["2027-02-15T11:00:00Z", { altitude: 1, compass: 10 }],
    ["2027-06-21T14:00:00Z", { altitude: 0.5, compass: 5 }],
  ];
  for (const [time, errors] of cases) {
    const truth = observe(new Date(time), PLACES.Karlsruhe);
    const runs = 350;
    let insideArea = 0;
    let withinDistance = 0;
    for (let run = 0; run < runs; run += 1) {
      const sighting = {
        date: truth.date,
        altitude: truth.altitude + getNormal() * errors.altitude,
        compass: truth.compass + getNormal() * errors.compass,
      };
      const [place] = findPlaces(sighting);
      const area = getUncertaintyArea(sighting, place, errors);
      const limit = getUncertainty(sighting, place, errors);
      insideArea += contains(area, PLACES.Karlsruhe) ? 1 : 0;
      withinDistance += getDistance(place, PLACES.Karlsruhe) <= limit ? 1 : 0;
    }
    for (const share of [insideArea / runs, withinDistance / runs]) {
      assert.ok(share >= 0.85 && share <= 0.95, `${time}: ${share}`);
    }
  }
});

/**
 * Checks the calculations against reference values.
 * Run in the project folder: node --test tests/
 */
import assert from "node:assert/strict";
import test from "node:test";

import { getCameraAltitude } from "../js/attitude.js";
import { getCameraDirection, getNorthOffset } from "../js/compass.js";
import { getBearing, wrapDegrees } from "../js/geo.js";
import {
  getRefraction,
  getSubsolarPoint,
  getSunAltitude,
  getSunDirection,
} from "../js/solar.js";
import {
  circularDeviation,
  circularMean,
  mean,
  standardDeviation,
} from "../js/statistics.js";

const near = (actual, expected, tolerance) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} differs from ${expected} by more than ${tolerance}`,
  );

test("Declination matches Meeus, example 25.a (13 Oct 1992)", () => {
  const point = getSubsolarPoint(new Date("1992-10-13T00:00:00Z"));
  near(point.latitude, -7.785, 0.01);
});

test("Subsolar longitude matches the equation of time (Meeus, example 28.a)", () => {
  // Equation of time +13 min 42.6 s: at 0h UT the sun is 3.427° further west.
  const point = getSubsolarPoint(new Date("1992-10-13T00:00:00Z"));
  near(point.longitude, 180 - 3.427, 0.02);
});

test("Highest sun altitude in Karlsruhe at the solstices", () => {
  const highest = (day) => {
    let best = -90;
    for (let minute = 0; minute < 1440; minute += 1) {
      const date = new Date(Date.parse(`${day}T00:00:00Z`) + minute * 60000);
      best = Math.max(best, getSunAltitude(date, 49.01, 8.4));
    }
    return best;
  };
  // Geometrically 90° - latitude ± 23.44°, plus refraction.
  near(highest("2026-12-21"), 17.55 + 0.05, 0.03);
  near(highest("2026-06-21"), 64.43 + 0.01, 0.03);
});

test("Refraction is about half a degree at the horizon", () => {
  near(getRefraction(0), 0.48, 0.02);
  near(getRefraction(90), 0, 0.001);
});

test("Camera altitude in known poses", () => {
  near(getCameraAltitude(90, 0), 0, 1e-9); // upright: looking at the horizon
  near(getCameraAltitude(120, 0), 30, 1e-9); // tilted back
  near(getCameraAltitude(60, 0), -30, 1e-9); // tilted forward
  near(getCameraAltitude(0, 0), -90, 1e-9); // flat on the table
  near(getCameraAltitude(180, 0), 90, 1e-9); // screen facing down
  near(getCameraAltitude(0, 90), 0, 1e-9); // landscape, upright
});

test("Mean and standard deviation", () => {
  near(mean([1, 2, 3]), 2, 1e-9);
  near(standardDeviation([1, 2, 3]), 1, 1e-9);
  assert.equal(standardDeviation([5]), 0);
});

test("Bearing matches Meeus, example 13.b (Venus from Washington)", () => {
  // Meeus counts from the south: 68.0337° there is 248.0337° from north. The
  // place below Venus is right ascension 347.3193° - sidereal time 128.7369°.
  near(
    getBearing(38.92139, -77.06556, -6.71989, 347.3193 - 128.7369),
    248.0337,
    0.001,
  );
});

test("Sun is in the east in the morning and in the south at noon", () => {
  const direction = (time) =>
    getSunDirection(new Date(`2027-03-20T${time}Z`), 49.01, 8.4);
  near(direction("05:35:00"), 90, 1); // sunrise at the equinox
  near(direction("11:33:50"), 180, 0.2); // solar noon in Karlsruhe
});

test("Camera direction in known poses", () => {
  const same = (actual, expected) =>
    near(wrapDegrees(actual - expected), 0, 1e-9);
  same(getCameraDirection(0, 90, 0), 0); // upright, facing north
  same(getCameraDirection(270, 90, 0), 90); // alpha counts counterclockwise
  same(getCameraDirection(270, 120, 0), 90); // tilting up keeps the direction
  same(getCameraDirection(0, 0, 90), 270); // landscape, left edge up
  same(getCameraDirection(0, 0, -90), 90); // landscape, right edge up
});

test("Reading the compass flat and raising the phone gives the direction", () => {
  // The frame of the motion sensors is turned by 77° against north.
  const frame = 77;
  const flat = [358, 0, 2].map((compass) => ({
    alpha: frame - compass,
    compass,
  }));
  const { offset, deviation } = getNorthOffset(flat);
  near(deviation, 0, 1e-9);
  // Raise the phone and turn it to 150°.
  const direction = getCameraDirection(frame - 150, 110, 0) + offset;
  near(wrapDegrees(direction - 150), 0, 1e-9);
  assert.equal(getNorthOffset([{ alpha: 1, compass: null }]), null);
});

test("Circular mean and deviation work around north", () => {
  near(wrapDegrees(circularMean([359, 1])), 0, 1e-9);
  near(circularDeviation([359, 0, 1]), 1, 1e-9);
});

/** The steps shown in the guide must lead to the position of the app. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { explainSighting, getExample } from "../js/explanation.js";
import { findPlaces } from "../js/fix.js";
import { getDistance } from "../js/geo.js";

const DEG = Math.PI / 180;
const { sighting, place } = getExample();
const steps = explainSighting(sighting, place);

test("The example sighting leads back to Karlsruhe", () => {
  assert.ok(getDistance(findPlaces(sighting)[0], place) < 1);
});

test("The numbers shown add up exactly", () => {
  const isEqual = (a, b) => assert.ok(Math.abs(a - b) < 1e-9);
  isEqual(steps.height + steps.distance, 90);
  isEqual(steps.compass + steps.declination, steps.direction);
});

test("The formula in the guide returns the direction of the sun", () => {
  const [h, phi, delta] = [
    steps.height,
    place.latitude,
    steps.subsolar.latitude,
  ].map((value) => value * DEG);
  const angle = Math.acos(
    (Math.sin(delta) - Math.sin(phi) * Math.sin(h)) /
      (Math.cos(phi) * Math.cos(h)),
  );
  // Before noon the sun is in the east, where the angle is the direction.
  assert.ok(Math.abs(angle / DEG - steps.direction) < 1);
});

test("One degree of compass error moves the example by 50 to 150 km", () => {
  assert.ok(steps.compassEffect > 50 && steps.compassEffect < 150);
});

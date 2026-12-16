/**
 * Checks the projection and the clipping of areas at the edge of the globe.
 * Run in the project folder: node --test tests/
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { getDestination } from "../js/geo.js";
import {
  clipAreas,
  createProjection,
  toVector,
  unproject,
} from "../js/globe.js";

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual}/${expected}`);

/** Ring around a place, counterclockwise as seen from outside. */
const createRing = (center, radius) =>
  Array.from({ length: 361 }, (_, index) =>
    getDestination(center, 360 - index, radius),
  );

const project = (ring, view) => {
  const projection = createProjection(view);
  return ring.map(({ latitude, longitude }) =>
    projection(toVector(latitude, longitude)),
  );
};

/** Area of clipped shapes in units of the radius squared (shoelace formula). */
function getArea(shapes) {
  let area = 0;
  for (const shape of shapes) {
    const outline = shape.flatMap(({ points, arc }) => {
      const steps = arc ? Math.ceil((arc.to - arc.from) * 200) : 0;
      const along = Array.from({ length: steps }, (_, index) => {
        const angle = arc.from + ((arc.to - arc.from) * index) / steps;
        return [Math.cos(angle), Math.sin(angle)];
      });
      return [...points, ...along];
    });
    outline.forEach(([x, y], index) => {
      const [x0, y0] = outline.at(index - 1);
      area += (x0 * y - x * y0) / 2;
    });
  }
  return area;
}

test("The centre of the view is projected to the centre of the globe", () => {
  const view = { latitude: 49, longitude: 8 };
  const projection = createProjection(view);
  const [x, y, depth] = projection(toVector(49, 8));
  near(x, 0);
  near(y, 0);
  near(depth, 1);
  // North is up, east is right.
  assert.ok(projection(toVector(60, 8))[1] > 0);
  assert.ok(projection(toVector(49, 20))[0] > 0);
});

test("Unprojecting reverses the projection", () => {
  const view = { latitude: -30, longitude: 170 };
  const [x, y] = createProjection(view)(toVector(-10, -175));
  const place = unproject(x, y, view);
  near(place.latitude, -10);
  near(place.longitude, 185);
  assert.equal(unproject(1, 1, view), null);
});

test("A hemisphere seen from the side fills half of the disc", () => {
  const ring = createRing({ latitude: 20, longitude: 90 }, 90);
  const shapes = clipAreas([project(ring, { latitude: 0, longitude: 0 })]);
  near(getArea(shapes), Math.PI / 2, 0.001);
});

test("An area with a hole that is cut as well", () => {
  const center = { latitude: 0, longitude: 80 };
  const outer = createRing(center, 40);
  const inner = createRing(center, 20);
  const view = { latitude: 0, longitude: 0 };
  const getSize = (...rings) =>
    getArea(clipAreas(rings.map((ring) => project(ring, view))));
  near(
    getSize(outer, inner.toReversed()),
    getSize(outer) - getSize(inner),
    0.001,
  );
});

test("Filled land matches the map data from every side", () => {
  const { land } = JSON.parse(
    readFileSync(new URL("../data/world.json", import.meta.url), "utf8"),
  );
  const rings = land.map((numbers) => {
    let [x, y] = [0, 0];
    const ring = [];
    for (let i = 0; i < numbers.length; i += 2) {
      x += numbers[i];
      y += numbers[i + 1];
      ring.push({ latitude: y / 100, longitude: x / 100 });
    }
    return ring;
  });
  /** Reference on the flat map: count crossings of a ray to the east. */
  const isLand = ({ latitude, longitude }) => {
    const x = ((longitude + 540) % 360) - 180;
    let result = false;
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i += 1) {
        const [a, b] = [ring[i - 1], ring[i]];
        if (a.latitude > latitude !== b.latitude > latitude) {
          const share =
            (latitude - a.latitude) / (b.latitude - a.latitude);
          if (a.longitude + share * (b.longitude - a.longitude) > x) {
            result = !result;
          }
        }
      }
    }
    return result;
  };

  // The views include both poles, the date line and the far side of Asia.
  const views = [
    [0, 0], [49, 8], [85, 0], [-85, 0], [0, 180], [-40, -100], [20, 100],
  ];
  for (const [latitude, longitude] of views) {
    const view = { latitude, longitude };
    const shapes = clipAreas(rings.map((ring) => project(ring, view)));
    const grid = [];
    for (let x = -0.975; x < 1; x += 0.05) {
      for (let y = -0.975; y < 1; y += 0.05) {
        const place = unproject(x, y, view);
        if (place) {
          grid.push(isLand(place) ? 1 : 0);
        }
      }
    }
    const expected = grid.reduce((sum, value) => sum + value, 0) / grid.length;
    near(getArea(shapes) / Math.PI, expected, 0.02);
  }
});

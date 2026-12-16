/**
 * Map data: coastlines, borders and cities (Natural Earth, public domain).
 */

import { getDistance } from "./geo.js";
import { toVector } from "./globe.js";

const DATA_URL = "data/world.json";
/** Coordinates are stored in hundredths of a degree. */
const UNITS_PER_DEGREE = 100;
/** Long edges are divided, because straight lines on a globe are curved. */
const MAX_EDGE = 2;

/** A mobile connection can hang without an error, so every try is limited. */
const TIMEOUT_MS = 8000;
const MAX_TRIES = 3;

/**
 * Loads JSON with a watchdog: cancels a request that takes too long and tries
 * again.
 */
async function fetchJson(url) {
  let lastError = null;
  for (let i = 0; i < MAX_TRIES; i += 1) {
    const controller = new AbortController();
    const watchdog = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`${url}: HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(watchdog);
    }
  }
  throw lastError;
}

/** Restores the coordinates from the differences between the points. */
function decode(numbers) {
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < numbers.length; i += 2) {
    x += numbers[i];
    y += numbers[i + 1];
    points.push([x / UNITS_PER_DEGREE, y / UNITS_PER_DEGREE]);
  }
  return points;
}

/** The source cuts the land at 180° and at the pole. This is not a coast. */
function isCut([x1, y1], [x2, y2]) {
  return (Math.abs(x1) >= 180 && x1 === x2) || (y1 <= -90 && y2 <= -90);
}

/**
 * Prepares a line for the globe.
 *
 * @param {number[][]} points Longitude and latitude
 * @returns {{vectors: number[][], hidden: boolean[]}} hidden[i] marks an edge
 *   from point i to the next one that must not be drawn as a line
 */
function toPath(points) {
  const vectors = [];
  const hidden = [];
  points.forEach((point, index) => {
    const next = points[index + 1] ?? point;
    const [dx, dy] = [next[0] - point[0], next[1] - point[1]];
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / MAX_EDGE);
    const cut = isCut(point, next);
    for (let i = 0; i < Math.max(1, steps); i += 1) {
      const share = steps > 0 ? i / steps : 0;
      vectors.push(toVector(point[1] + dy * share, point[0] + dx * share));
      hidden.push(cut);
    }
  });
  return { vectors, hidden };
}

/** Loads and decodes the world map. */
export async function loadWorld() {
  const { land, borders, places } = await fetchJson(DATA_URL);
  return {
    land: land.map((numbers) => toPath(decode(numbers))),
    borders: borders.map((numbers) => toPath(decode(numbers))),
    cities: places.map(([name, country, latitude, longitude, rank]) => ({
      name,
      country,
      latitude: latitude / UNITS_PER_DEGREE,
      longitude: longitude / UNITS_PER_DEGREE,
      rank,
    })),
  };
}

/** City closest to a place. */
export function findNearestCity(cities, place) {
  let nearest = null;
  let shortest = Infinity;
  for (const city of cities) {
    const distance = getDistance(city, place);
    if (distance < shortest) {
      nearest = city;
      shortest = distance;
    }
  }
  return nearest && { ...nearest, distance: shortest };
}

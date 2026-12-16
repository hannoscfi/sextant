/**
 * Globe geometry: orthographic projection, the view of the earth from far away.
 *
 * In contrast to a flat world map there is no date line at which lines have to
 * be cut, the poles are not distorted, and a circle of position really looks
 * like a circle.
 */

const DEG = Math.PI / 180;

/** Place on the unit sphere as a vector [x, y, z]. */
export function toVector(latitude, longitude) {
  const radius = Math.cos(latitude * DEG);
  return [
    radius * Math.cos(longitude * DEG),
    radius * Math.sin(longitude * DEG),
    Math.sin(latitude * DEG),
  ];
}

/**
 * Creates the projection for a view.
 *
 * Projected points are [x, y, depth] in units of the earth's radius, with x to
 * the right and y upwards. Points with a negative depth are on the far side.
 */
export function createProjection({ latitude, longitude }) {
  const [sinLat, cosLat] = [Math.sin(latitude * DEG), Math.cos(latitude * DEG)];
  const [sinLon, cosLon] = [
    Math.sin(longitude * DEG),
    Math.cos(longitude * DEG),
  ];
  return ([x, y, z]) => {
    const towards = x * cosLon + y * sinLon;
    return [
      y * cosLon - x * sinLon,
      z * cosLat - towards * sinLat,
      z * sinLat + towards * cosLat,
    ];
  };
}

/** Place at a projected position, null outside the globe. */
export function unproject(x, y, { latitude, longitude }) {
  const squared = x * x + y * y;
  if (squared > 1) {
    return null;
  }
  const depth = Math.sqrt(1 - squared);
  const [sinLat, cosLat] = [Math.sin(latitude * DEG), Math.cos(latitude * DEG)];
  const z = y * cosLat + depth * sinLat;
  const towards = depth * cosLat - y * sinLat;
  return {
    latitude: Math.asin(Math.max(-1, Math.min(1, z))) / DEG,
    longitude: longitude + Math.atan2(x, towards) / DEG,
  };
}

/** Point at which an edge crosses the edge of the visible half. */
function getCrossing(a, b) {
  const share = a[2] / (a[2] - b[2]);
  const x = a[0] + share * (b[0] - a[0]);
  const y = a[1] + share * (b[1] - a[1]);
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length, 0];
}

/**
 * Cuts a line into its visible sections.
 *
 * @param {number[][]} points Projected points
 * @returns {number[][][]}
 */
export function getVisibleSections(points) {
  const sections = [];
  let section = null;
  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (point[2] >= 0) {
      if (!section) {
        section = previous ? [getCrossing(previous, point)] : [];
        sections.push(section);
      }
      section.push(point);
    } else if (section) {
      section.push(getCrossing(previous, point));
      section = null;
    }
  });
  return sections;
}

const getAngle = ([x, y]) => Math.atan2(y, x);
const FULL_TURN = 2 * Math.PI;

/**
 * Cuts areas at the edge of the visible half, so that they can be filled.
 *
 * Every area lies to the left of its outline. Where an outline disappears
 * behind the globe, the visible area continues counterclockwise along the edge
 * until the next outline appears.
 *
 * @param {number[][][]} rings Closed outlines made of projected points
 * @returns {{points: number[][], arc: ?{from: number, to: number}}[][]}
 *   Closed shapes. Each consists of sections, followed by an arc along the edge
 *   of the globe or null.
 */
export function clipAreas(rings) {
  const shapes = [];
  const open = [];
  for (const ring of rings) {
    const start = ring.findIndex((point) => point[2] < 0);
    if (start === -1) {
      shapes.push([{ points: ring, arc: null }]);
      continue;
    }
    // Starting on the far side avoids cutting a visible section in two.
    const closed = [...ring.slice(start), ...ring.slice(1, start + 1)];
    for (const points of getVisibleSections(closed)) {
      open.push({
        points,
        enter: getAngle(points[0]),
        leave: getAngle(points.at(-1)),
        isUsed: false,
      });
    }
  }

  for (const first of open) {
    if (first.isUsed) {
      continue;
    }
    const shape = [];
    let current = first;
    do {
      current.isUsed = true;
      let next = null;
      let shortest = Infinity;
      for (const candidate of open) {
        if (candidate.isUsed && candidate !== first) {
          continue;
        }
        const turn =
          (candidate.enter - current.leave + 2 * FULL_TURN) % FULL_TURN;
        if (turn < shortest) {
          shortest = turn;
          next = candidate;
        }
      }
      const { leave } = current;
      shape.push({
        points: current.points,
        arc: { from: leave, to: leave + shortest },
      });
      current = next;
    } while (current !== first);
    shapes.push(shape);
  }
  return shapes;
}

/**
 * Puts an outline into counterclockwise order, as clipAreas() expects.
 *
 * @param {number[][]} vectors Closed ring smaller than a hemisphere
 */
export function orientOutline(vectors) {
  const center = [0, 0, 0];
  const normal = [0, 0, 0];
  vectors.forEach((a, index) => {
    const b = vectors.at(index - 1);
    for (let i = 0; i < 3; i += 1) {
      const [j, k] = [(i + 1) % 3, (i + 2) % 3];
      center[i] += a[i];
      normal[i] += b[j] * a[k] - b[k] * a[j];
    }
  });
  const side = center.reduce((sum, value, i) => sum + value * normal[i], 0);
  return side >= 0 ? vectors : vectors.toReversed();
}

/** Smallest circle around a path, roughly. Used to skip invisible paths. */
export function getBounds(vectors) {
  const sum = [0, 1, 2].map((i) =>
    vectors.reduce((total, vector) => total + vector[i], 0),
  );
  const length = Math.hypot(...sum) || 1;
  const center = sum.map((value) => value / length);
  let lowest = 1;
  for (const [x, y, z] of vectors) {
    lowest = Math.min(lowest, x * center[0] + y * center[1] + z * center[2]);
  }
  return { center, radius: Math.acos(Math.max(-1, lowest)) };
}

/**
 * Demo mode (open with ?demo): replaces orientation sensor, camera and location
 * with simulations, so the app can be tried on a laptop and at night.
 *
 * The simulated phone delivers the same raw angles as a real one. Everything
 * that is calculated from them therefore runs through the real code.
 *
 * It is always 15 February 2027 in the afternoon in Karlsruhe: the sun has to
 * be up, low enough to see the landscape below it, and the result should be a
 * place that people know.
 */

import { AttitudeSensor } from "./attitude.js";
import { wrapDirection } from "./geo.js";
import { getDecimalYear, getDeclination } from "./magnetic.js";
import { getSunAltitude, getSunDirection } from "./solar.js";

const SENSOR_INTERVAL_MS = 16;
const FRAME_INTERVAL_MS = 40;
/** How long the simulated user takes to raise or lower the phone. */
const POSE_CHANGE_MS = 900;

/** Constant altitude error of the simulated sensor in degrees. */
const ALTITUDE_ERROR = 0.3;
/** The compass error changes with every reading, up to this limit. */
const MAX_COMPASS_ERROR = 4;
const FIRST_COMPASS_ERROR = 3;
/** Additional error of the compass while the phone is held upright. */
const UPRIGHT_COMPASS_ERROR = 12;
/** Arbitrary zero direction of the motion sensors. */
const FRAME_OFFSET = 77;

const POSITION = { latitude: 49.01, longitude: 8.4 };
const START_DATE = Date.UTC(2027, 1, 15, 14, 30);
const DECLINATION = getDeclination(
  POSITION.latitude,
  POSITION.longitude,
  getDecimalYear(new Date(START_DATE)),
);
/** The map appears almost instantly, but a real GPS needs a moment. */
const LOCATION_DELAY_MS = 800;

/**
 * A wider view than a real camera: with the sun 18° high, the landscape stays
 * in the picture and shows where the phone is pointing.
 */
const VIEW = { width: 720, height: 960, pixelsPerDegree: 9 };
const DEG = Math.PI / 180;

/** Current movement between lying flat (0) and aiming at the sun (1). */
const pose = { from: 1, to: 1, since: 0 };
let compassError = FIRST_COMPASS_ERROR;

/** Simulated time. It starts at 15:30 and then runs at normal speed. */
const getNow = () => new Date(START_DATE + performance.now());

function getRaisedShare(time) {
  const progress = Math.min(1, (time - pose.since) / POSE_CHANGE_MS);
  const eased = progress * progress * (3 - 2 * progress);
  return pose.from + (pose.to - pose.from) * eased;
}

/** Slow sway of the hand in degrees, phase-shifted for two axes. */
function getHandSway(time, phase = 0) {
  const seconds = time / 1000;
  return (
    0.25 * Math.sin(seconds * 0.9 + phase) +
    0.1 * Math.sin(seconds * 2.7 + 2 * phase)
  );
}

/** Where the simulated camera is really pointing at the moment. */
function getCamera() {
  const { latitude, longitude } = POSITION;
  const time = performance.now();
  const now = getNow();
  const sunAltitude = getSunAltitude(now, latitude, longitude);
  const raised = getRaisedShare(time);
  return {
    raised,
    sunAltitude,
    altitude: -90 + (90 + sunAltitude) * raised + getHandSway(time),
    direction:
      getSunDirection(now, latitude, longitude) + getHandSway(time, 1.5),
    sideways: getHandSway(time, 1.5),
  };
}

/** Delivers the raw angles of the simulated phone, including their errors. */
class DemoAttitudeSensor extends AttitudeSensor {
  #timer = null;

  async start() {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      const { altitude, direction, raised } = getCamera();
      const noise = () => (Math.random() - 0.5) * 0.1;
      this.addReading({
        alpha: wrapDirection(FRAME_OFFSET - direction + noise()),
        beta: 90 + altitude + ALTITUDE_ERROR + noise(),
        gamma: noise(),
        compass: wrapDirection(
          direction -
            DECLINATION +
            compassError +
            UPRIGHT_COMPASS_ERROR * raised +
            noise(),
        ),
        compassAccuracy: 10,
      });
    }, SENSOR_INTERVAL_MS);
  }

  expectPose(name) {
    const now = performance.now();
    if (name === "flat" && pose.since > 0) {
      compassError = (2 * Math.random() - 1) * MAX_COMPASS_ERROR;
    }
    pose.from = getRaisedShare(now);
    pose.to = name === "flat" ? 0 : 1;
    pose.since = now;
  }
}

/**
 * Colours of the drawn landscape: the Rhine valley with the hills of the
 * Black Forest. Canvas cannot use CSS variables, so they are listed here.
 */
const LANDSCAPE = {
  skyHigh: "#2f6ea5",
  skyLow: "#b9d3e2",
  cloud: "rgb(255 255 255 / 70%)",
  farHills: "#8aa6b8",
  nearHills: "#6f8f5a",
  trees: "#3e5f34",
  meadowFar: "#9cb57a",
  meadowNear: "#4f7a37",
  meadowBelow: "#3b632b",
  path: "#c9b48a",
  pathEdge: "#a8916a",
  grass: "#2f5224",
  flowers: ["#fff8e6", "#f4d35e", "#e9a0b8"],
  stone: "#9a9a8e",
};
/** Height of the eyes above the ground in metres, for the perspective. */
const EYE_HEIGHT = 1.5;
/** A field path runs towards the sun, left of the user, edges in metres. */
const PATH = { left: -1.9, right: -0.9 };
/** Clouds: direction relative to the sun, altitude and width in degrees. */
const CLOUDS = [
  { direction: -26, altitude: 14, width: 9 },
  { direction: 17, altitude: 42, width: 12 },
  { direction: 34, altitude: 9, width: 7 },
];

/** Same pseudo-random numbers every time, so the meadow does not flicker. */
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * Flowers, stones and tufts of grass on the meadow. Directions are relative to
 * the sun, depressions are degrees below the horizon. Beyond 90 they lie
 * behind the feet, which the camera sees when the phone lies flat.
 */
const MEADOW = (() => {
  const random = createRandom(7);
  return Array.from({ length: 260 }, () => {
    const kind = random();
    return {
      direction: (random() - 0.5) * 140,
      depression: 0.6 + random() ** 0.7 * 125,
      kind: ["grass", "grass", "flower", "stone"][Math.floor(kind * 4)],
      color: LANDSCAPE.flowers[Math.floor(random() * 3)],
      tilt: (random() - 0.5) * 0.8,
    };
  });
})();

/** Hills on the horizon, in degrees above it. */
const getFarHill = (direction) =>
  1.6 +
  0.9 * Math.sin(direction * 0.06 + 0.4) +
  0.5 * Math.sin(direction * 0.17 + 2.1);
const getNearHill = (direction) =>
  0.5 +
  0.35 * Math.sin(direction * 0.11 + 1.3) +
  0.2 * Math.sin(direction * 0.31);

/**
 * Size of an object on the ground in degrees. Seen from above it is close,
 * near the horizon far away. Behind the feet it gets farther again.
 */
function getGroundScale(depression) {
  const angle = Math.min(depression, 180 - depression) * DEG;
  return 0.15 + 2.4 * Math.sin(Math.max(0, angle)) ** 2;
}

/**
 * Draws what the simulated camera sees. Positions are angles: the camera
 * looks at its altitude, towards the sun apart from the sway of the hand.
 */
function drawView(context) {
  const { width, height, pixelsPerDegree } = VIEW;
  const { altitude, sunAltitude, sideways } = getCamera();
  // When the camera tilts up, everything moves down in the image.
  const getY = (degrees) => height / 2 + (altitude - degrees) * pixelsPerDegree;
  const getX = (direction) =>
    width / 2 + (direction - sideways) * pixelsPerDegree;
  const view = { getX, getY, reach: width / 2 / pixelsPerDegree + 2 };
  const horizon = getY(0);

  const sky = context.createLinearGradient(0, getY(50), 0, horizon);
  sky.addColorStop(0, LANDSCAPE.skyHigh);
  sky.addColorStop(1, LANDSCAPE.skyLow);
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  for (const cloud of CLOUDS) {
    drawCloud(context, view, cloud);
  }

  const x = getX(0);
  const y = getY(sunAltitude);
  const glow = context.createRadialGradient(x, y, 0, x, y, 220);
  glow.addColorStop(0, "rgb(255 255 255 / 100%)");
  glow.addColorStop(0.06, "rgb(255 250 225 / 95%)");
  glow.addColorStop(0.2, "rgb(255 236 180 / 40%)");
  glow.addColorStop(1, "rgb(255 236 180 / 0%)");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  // The meadow gets darker towards the feet.
  const meadow = context.createLinearGradient(0, horizon, 0, getY(-60));
  meadow.addColorStop(0, LANDSCAPE.meadowFar);
  meadow.addColorStop(0.35, LANDSCAPE.meadowNear);
  meadow.addColorStop(1, LANDSCAPE.meadowBelow);
  context.fillStyle = meadow;
  context.fillRect(0, Math.max(0, horizon), width, height);

  drawRidge(context, view, getFarHill, LANDSCAPE.farHills);
  drawRidge(context, view, getNearHill, LANDSCAPE.nearHills);
  drawTrees(context, view);
  drawPath(context, view);
  for (const item of MEADOW) {
    const itemY = getY(-item.depression);
    if (itemY > horizon && itemY > -40 && itemY < height + 40) {
      const size = getGroundScale(item.depression) * pixelsPerDegree;
      drawMeadowItem(context, item, getX(item.direction), itemY, size);
    }
  }
}

/** A soft cloud of a few overlapping discs. */
function drawCloud(context, { getX, getY }, cloud) {
  const [x, y] = [getX(cloud.direction), getY(cloud.altitude)];
  const size = cloud.width * VIEW.pixelsPerDegree;
  context.fillStyle = LANDSCAPE.cloud;
  context.beginPath();
  for (const [dx, dy, radius] of [
    [-0.3, 0.05, 0.22],
    [0, -0.06, 0.3],
    [0.32, 0.04, 0.2],
    [0.05, 0.1, 0.24],
  ]) {
    const [cx, cy] = [x + dx * size, y + dy * size];
    context.moveTo(cx + radius * size, cy);
    context.arc(cx, cy, radius * size, 0, 2 * Math.PI);
  }
  context.fill();
}

/** A line of hills along the horizon, filled down to it. */
function drawRidge(context, { getX, getY, reach }, getHeight, color) {
  context.beginPath();
  context.moveTo(getX(-reach), getY(-0.2));
  for (let direction = -reach; direction <= reach; direction += 1) {
    context.lineTo(getX(direction), getY(getHeight(direction)));
  }
  context.lineTo(getX(reach), getY(-0.2));
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

/** Small groves on the near hills. */
function drawTrees(context, { getX, getY, reach }) {
  const scale = VIEW.pixelsPerDegree;
  context.fillStyle = LANDSCAPE.trees;
  context.beginPath();
  for (let direction = -reach; direction <= reach; direction += 2.3) {
    if (Math.sin(direction * 0.37) < 0.35) {
      continue;
    }
    const size = 0.5 + 0.25 * Math.sin(direction * 1.7);
    const [x, y] = [getX(direction), getY(getNearHill(direction) + size * 0.7)];
    context.moveTo(x + size * 0.55 * scale, y);
    context.ellipse(x, y, size * 0.55 * scale, size * scale, 0, 0, 2 * Math.PI);
  }
  context.fill();
}

/**
 * The path leads towards the sun. Its edges are fixed on the ground, so it
 * narrows towards the horizon like a real path.
 */
function drawPath(context, { getX, getY }) {
  const getDirection = (offset, depression) =>
    Math.atan((offset * Math.tan(depression * DEG)) / EYE_HEIGHT) / DEG;
  const depressions = [];
  for (let depression = 0.3; depression < 88; depression *= 1.15) {
    depressions.push(depression);
  }
  const edges = [
    ...depressions.map((depression) => [PATH.left, depression]),
    ...depressions.toReversed().map((depression) => [PATH.right, depression]),
  ];
  context.beginPath();
  for (const [offset, depression] of edges) {
    context.lineTo(getX(getDirection(offset, depression)), getY(-depression));
  }
  context.closePath();
  context.fillStyle = LANDSCAPE.path;
  context.strokeStyle = LANDSCAPE.pathEdge;
  context.lineWidth = 3;
  context.fill();
  context.stroke();
}

function drawMeadowItem(context, { kind, color, tilt }, x, y, size) {
  context.beginPath();
  if (kind === "grass") {
    for (const lean of [-0.35, 0, 0.3]) {
      context.moveTo(x + lean * size * 0.2, y);
      context.lineTo(x + (lean + tilt) * size * 0.5, y - size * 0.6);
    }
    context.strokeStyle = LANDSCAPE.grass;
    context.lineWidth = Math.max(1, size * 0.08);
    context.lineCap = "round";
    context.stroke();
  } else if (kind === "flower") {
    context.arc(x, y, Math.max(1.5, size * 0.12), 0, 2 * Math.PI);
    context.fillStyle = color;
    context.fill();
  } else {
    const width = Math.max(2, size * 0.22);
    const height = Math.max(1, size * 0.12);
    context.ellipse(x, y, width, height, tilt, 0, 2 * Math.PI);
    context.fillStyle = LANDSCAPE.stone;
    context.fill();
  }
}

/** Shows a drawn view instead of the camera image. */
async function startCamera(video) {
  const canvas = document.createElement("canvas");
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const context = canvas.getContext("2d");

  drawView(context);
  const stream = canvas.captureStream();
  const timer = setInterval(() => {
    // Stops together with the camera, see stopCamera().
    if (stream.active) {
      drawView(context);
    } else {
      clearInterval(timer);
    }
  }, FRAME_INTERVAL_MS);
  video.srcObject = stream;
  await video.play();
}

/** Same functions as createDevice() in device.js. */
export function createDemoDevice() {
  return {
    sensor: new DemoAttitudeSensor(),
    startCamera,
    locate: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve(POSITION), LOCATION_DELAY_MS);
      }),
    getNow,
  };
}

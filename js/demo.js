/**
 * Demo mode (open with ?demo): replaces orientation sensor, camera and location
 * with simulations, so the app can be tried on a laptop and at night.
 *
 * The simulated phone delivers the same raw angles as a real one. Everything
 * that is calculated from them therefore runs through the real code.
 *
 * It is always 15 February 2027 around noon in Karlsruhe, because the sun has
 * to be up and the result should be a place that people know.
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
const START_DATE = Date.UTC(2027, 1, 15, 11, 0);
const DECLINATION = getDeclination(
  POSITION.latitude,
  POSITION.longitude,
  getDecimalYear(new Date(START_DATE)),
);
/** The map appears almost instantly, but a real GPS needs a moment. */
const LOCATION_DELAY_MS = 800;

const VIEW = { width: 720, height: 960, pixelsPerDegree: 15 };

/** Current movement between lying flat (0) and aiming at the sun (1). */
const pose = { from: 1, to: 1, since: 0 };
let compassError = FIRST_COMPASS_ERROR;

/** Simulated time. It starts at noon and then runs at normal speed. */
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

function drawView(context) {
  const { width, height, pixelsPerDegree } = VIEW;
  const { altitude, sunAltitude, sideways } = getCamera();
  // When the camera tilts up, everything moves down in the image.
  const getY = (degrees) => height / 2 + (altitude - degrees) * pixelsPerDegree;

  const sky = context.createLinearGradient(0, getY(50), 0, getY(0));
  sky.addColorStop(0, "#2f6ea5");
  sky.addColorStop(1, "#b9d3e2");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  const x = width / 2 - sideways * pixelsPerDegree;
  const y = getY(sunAltitude);
  const glow = context.createRadialGradient(x, y, 0, x, y, 220);
  glow.addColorStop(0, "rgb(255 255 255 / 100%)");
  glow.addColorStop(0.06, "rgb(255 250 225 / 95%)");
  glow.addColorStop(0.2, "rgb(255 236 180 / 40%)");
  glow.addColorStop(1, "rgb(255 236 180 / 0%)");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  // Below the horizon lies the sea, darker the further down the camera looks.
  const sea = context.createLinearGradient(0, getY(0), 0, getY(-60));
  sea.addColorStop(0, "#5d8aa3");
  sea.addColorStop(1, "#1d3f57");
  context.fillStyle = sea;
  context.fillRect(0, Math.max(0, getY(0)), width, height);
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

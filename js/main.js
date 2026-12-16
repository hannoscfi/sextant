/**
 * Accuracy test: compares the measured altitude and direction of the sun with
 * the calculated ones. This shows how accurate the final sextant can be.
 *
 * One round: hold the phone flat (read the compass), raise it, measure.
 */

import { AttitudeSensor } from "./attitude.js";
import { startCamera } from "./camera.js";
import { getNorthOffset } from "./compass.js";
import { DemoAttitudeSensor, locateDemo, startDemoCamera } from "./demo.js";
import { wrapDegrees, wrapDirection } from "./geo.js";
import {
  createReport,
  getDirectError,
  showLatest,
  showSummary,
} from "./results.js";
import { AltitudeScale } from "./scale.js";
import { getSunAltitude, getSunDirection } from "./solar.js";
import { circularMean, mean, standardDeviation } from "./statistics.js";

/** Delay after the tap, so that its shake does not affect the measurement. */
const SETTLE_MS = 500;
/** Length of the time window that is averaged. */
const WINDOW_MS = 2000;
/** Smoothing of the display: hides jitter, but still feels direct. */
const SMOOTHING_MS = 150;
/** How long the sensor may take to deliver its first values. */
const SENSOR_TIMEOUT_MS = 1000;
/** Below this, the window has too many gaps (e.g. after switching apps). */
const MIN_SAMPLES = 20;
/** The phone counts as flat up to this tilt in degrees. */
const FLAT_TOLERANCE = 10;
/** How often the app checks whether the phone is still flat. */
const FLAT_CHECK_MS = 50;
/** Movement of the bubble in the level, in SVG units per degree. */
const BUBBLE_UNITS_PER_DEGREE = 2;
const BUBBLE_MAX_DISTANCE = 30;

const ui = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((node) => [node.id, node]),
);
const isDemo = new URLSearchParams(window.location.search).has("demo");
const sensor = isDemo ? new DemoAttitudeSensor() : new AttitudeSensor();
const measurements = [];
let position = null;
/** Result of the last flat compass reading, null if there is none. */
let north = null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location access."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (result) => resolve(result.coords),
      reject,
      { enableHighAccuracy: true, timeout: 20000 },
    );
  });
}

/** The bubble rises to the higher side of the phone, as in a spirit level. */
function moveBubble(beta, gamma) {
  const x = -gamma * BUBBLE_UNITS_PER_DEGREE;
  const y = -beta * BUBBLE_UNITS_PER_DEGREE;
  const limit = Math.min(1, BUBBLE_MAX_DISTANCE / (Math.hypot(x, y) || 1));
  ui.bubble.setAttribute("cx", x * limit);
  ui.bubble.setAttribute("cy", y * limit);
}

/** Moves brass scale and bubble to the current angles on every frame. */
function animateInstruments() {
  const scale = new AltitudeScale(ui.scale);
  const drawFrame = () => {
    const samples = sensor.getSamplesSince(performance.now() - SMOOTHING_MS);
    if (samples.length > 0) {
      const average = (key) => mean(samples.map((sample) => sample[key]));
      scale.draw(average("altitude"));
      moveBubble(average("beta"), average("gamma"));
    }
    requestAnimationFrame(drawFrame);
  };
  drawFrame();
}

/** Lets the ring around the crosshair fill up once, after a delay. */
function startRing(delay) {
  ui.crosshair.style.setProperty("--settle", `${delay}ms`);
  ui.crosshair.classList.add("is-measuring");
}

function stopRing() {
  ui.crosshair.classList.remove("is-measuring");
}

/** A camera that looks straight down belongs to a phone lying flat. */
function isFlat() {
  const sample = sensor.getSamplesSince(0).at(-1);
  return sample !== undefined && sample.altitude < -90 + FLAT_TOLERANCE;
}

const hasCompass = () =>
  sensor.getSamplesSince(0).some((sample) => sample.compass !== null);

/** Resolves once the phone has been flat for a whole time window. */
async function waitUntilFlat() {
  let flatSince = null;
  while (
    flatSince === null ||
    performance.now() - flatSince < SETTLE_MS + WINDOW_MS
  ) {
    await wait(FLAT_CHECK_MS);
    if (!isFlat()) {
      flatSince = null;
      stopRing();
    } else if (flatSince === null) {
      flatSince = performance.now();
      startRing(SETTLE_MS);
    }
  }
  stopRing();
}

/** Prepares the next measurement: reads the compass, then lets the user aim. */
async function prepare() {
  north = null;
  if (hasCompass()) {
    ui.measure.disabled = true;
    ui.status.textContent = "Hold the phone flat, top towards the sun.";
    ui.crosshair.classList.add("is-levelling");
    sensor.expectPose("flat");
    await waitUntilFlat();
    north = getNorthOffset(
      sensor.getSamplesSince(performance.now() - WINDOW_MS),
    );
    ui.crosshair.classList.remove("is-levelling");
  }
  sensor.expectPose("aim");
  ui.status.textContent = north
    ? "Now raise it and aim at the sun."
    : "No compass data. Aim at the sun.";
  ui.measure.disabled = false;
}

/** Rate actually delivered. It depends on the device and browser. */
function getSampleRate(samples) {
  const duration = samples.at(-1).time - samples[0].time;
  return ((samples.length - 1) / duration) * 1000;
}

/** Calculated position of the sun, null without location or at night. */
function getSun(date) {
  if (!position) {
    return null;
  }
  const { latitude, longitude } = position;
  const altitude = getSunAltitude(date, latitude, longitude);
  return altitude > 0
    ? { altitude, direction: getSunDirection(date, latitude, longitude) }
    : null;
}

/** Turns the samples of one time window into a measurement. */
function evaluate(samples, date) {
  const altitudes = samples.map((sample) => sample.altitude);
  const altitude = mean(altitudes);
  const direction = north
    ? wrapDirection(
        circularMean(samples.map((sample) => sample.direction)) + north.offset,
      )
    : null;
  const withCompass = samples.filter((sample) => sample.compass !== null);
  const sun = getSun(date);
  const direct =
    sun && withCompass.length > 0
      ? getDirectError(
          circularMean(withCompass.map((sample) => sample.compass)),
          sun.direction,
        )
      : null;

  return {
    altitude,
    jitter: standardDeviation(altitudes),
    altitudeError: sun ? altitude - sun.altitude : null,
    direction,
    flatError:
      sun && direction !== null ? wrapDegrees(direction - sun.direction) : null,
    flatJitter: north?.deviation ?? null,
    directError: direct?.error ?? null,
    isReversed: direct?.isReversed ?? false,
    compassAccuracy: withCompass.at(-1)?.compassAccuracy ?? null,
    rate: getSampleRate(samples),
  };
}

async function measure() {
  ui.measure.disabled = true;
  ui.result.hidden = true;
  ui.status.textContent = "Hold still …";
  startRing(SETTLE_MS);

  await wait(SETTLE_MS);
  const start = performance.now();
  const startDate = Date.now();
  await wait(WINDOW_MS);
  const samples = sensor.getSamplesSince(start);
  stopRing();

  if (samples.length < MIN_SAMPLES) {
    ui.status.textContent = "Not enough sensor data. Please measure again.";
    ui.measure.disabled = false;
    return;
  }

  const measurement = evaluate(samples, new Date(startDate + WINDOW_MS / 2));
  measurements.push(measurement);
  showLatest(ui, measurement);
  showSummary(ui, measurements);
  ui.openDetails.textContent = `List (${measurements.length})`;
  ui.openDetails.hidden = false;
  await prepare();
}

function openFinder() {
  ui.intro.hidden = true;
  ui.finder.hidden = false;
  // The ring fills exactly as long as the sensor values are averaged.
  ui.crosshair.style.setProperty("--window", `${WINDOW_MS}ms`);
  animateInstruments();
  prepare();
}

/** Explains why the page cannot compare, or returns null if it can. */
function getNotice(isCameraAvailable) {
  if (!position) {
    return "Location not available, so there is nothing to compare.";
  }
  if (!getSun(new Date())) {
    return "The sun is below the horizon, so there is nothing to compare.";
  }
  return isCameraAvailable ? null : "Camera not available.";
}

async function start() {
  ui.start.disabled = true;
  try {
    // Orientation sensor first: iOS only allows the request right after a tap.
    await sensor.start();
  } catch (error) {
    ui.introStatus.textContent = error.message;
    ui.start.disabled = false;
    return;
  }

  ui.introStatus.textContent = "Requesting camera and location …";
  const [camera, location] = await Promise.allSettled([
    isDemo ? startDemoCamera(ui.camera) : startCamera(ui.camera),
    isDemo ? locateDemo() : locate(),
  ]);
  if (location.status === "fulfilled") {
    position = location.value;
  }

  await wait(SENSOR_TIMEOUT_MS);
  if (sensor.getSamplesSince(0).length === 0) {
    ui.introStatus.textContent =
      "This device provides no orientation data. Open the page on a phone " +
      "or try the demo.";
    return;
  }
  const notice = getNotice(camera.status === "fulfilled");
  ui.notice.textContent = notice;
  ui.notice.hidden = notice === null;
  openFinder();
}

async function copyReport() {
  try {
    await navigator.clipboard.writeText(createReport(measurements));
    ui.copyStatus.textContent = "Results copied.";
  } catch {
    ui.copyStatus.textContent =
      "Copying failed. Please take a screenshot instead.";
  }
}

for (const node of document.querySelectorAll("[data-demo-only]")) {
  node.hidden = !isDemo;
}
ui.demoLink.hidden = isDemo;
ui.start.addEventListener("click", start);
ui.measure.addEventListener("click", measure);
ui.copy.addEventListener("click", copyReport);
ui.openDetails.addEventListener("click", () => {
  ui.copyStatus.textContent = "";
  ui.details.showModal();
});

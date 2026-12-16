/**
 * Entry point: connects start screen, viewfinder and chart.
 *
 * Address parameters: ?demo simulates the phone, ?test opens the accuracy test.
 * Both can be combined.
 */

import { AccuracyTest } from "./accuracy-test.js";
import { Chart } from "./chart.js";
import { createDemoDevice } from "./demo.js";
import { createDevice } from "./device.js";
import { Finder } from "./finder.js";
import { Guide } from "./guide.js";

/** Limits for usable sightings, in degrees (F-14 in docs/REQUIREMENTS.md). */
const MAX_JITTER = 0.5;
const MIN_ALTITUDE = 5;
const MAX_ALTITUDE = 85;

const ui = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((node) => [node.id, node]),
);
const parameters = new URLSearchParams(window.location.search);
const isDemo = parameters.has("demo");
const isTest = parameters.has("test");

const device = isDemo ? createDemoDevice() : createDevice();
const finder = new Finder(ui, device, handleReading);
const chart = new Chart(ui, device);
const guide = new Guide(ui, () => chart.result, device.getNow);
const accuracyTest = isTest ? new AccuracyTest(ui, device) : null;

/** Explains why a reading cannot be used, or returns null if it can. */
function getRejection({ altitude, jitter }) {
  if (jitter > MAX_JITTER) {
    return "That was too shaky. Hold the phone with both hands.";
  }
  if (altitude < MIN_ALTITUDE) {
    return "Too low. Is the sun really in the crosshair?";
  }
  return altitude > MAX_ALTITUDE
    ? "The sun is too high right now. Try again in an hour."
    : null;
}

function handleReading(reading) {
  if (accuracyTest) {
    accuracyTest.add(reading);
    finder.prepare();
    return;
  }
  const rejection = getRejection(reading);
  if (rejection) {
    finder.notify(rejection);
    finder.prepare();
    return;
  }
  finder.close();
  chart.open(reading);
}

async function start() {
  ui.start.disabled = true;
  try {
    // First of all, because iOS only allows this request right after a tap.
    await finder.requestSensor();
    ui.introStatus.textContent = "Starting the camera …";
    const notice = accuracyTest ? await accuracyTest.locate() : null;
    await finder.start();
    if (notice) {
      finder.notify(notice);
    }
  } catch (error) {
    ui.introStatus.textContent = error.message;
    ui.start.disabled = false;
    return;
  }
  if (!accuracyTest) {
    chart.preload();
  }
  ui.intro.hidden = true;
  finder.open();
}

async function aimAgain() {
  ui.aimAgain.disabled = true;
  try {
    await finder.start();
    chart.close();
    finder.open();
  } catch (error) {
    ui.chartHint.textContent = error.message;
  }
  ui.aimAgain.disabled = false;
}

for (const node of document.querySelectorAll("[data-demo-only]")) {
  node.hidden = !isDemo;
}
for (const node of document.querySelectorAll("[data-test-only]")) {
  node.hidden = !isTest;
}
for (const node of document.querySelectorAll("[data-app-only]")) {
  node.hidden = isTest;
}
for (const node of document.querySelectorAll("[data-open-guide]")) {
  node.addEventListener("click", () => guide.open());
}
ui.demoLink.hidden = isDemo;
ui.start.addEventListener("click", start);
ui.aimAgain.addEventListener("click", aimAgain);

/**
 * Messtest: vergleicht den gemessenen Höhenwinkel der Sonne mit dem
 * berechneten. Daraus folgt, wie genau der spätere Sextant sein kann.
 */

import { AttitudeSensor } from "./attitude.js";
import { startCamera } from "./camera.js";
import { DemoAttitudeSensor, locateDemo, startDemoCamera } from "./demo.js";
import { getSunAltitude, KM_PER_DEGREE } from "./solar.js";
import { mean, standardDeviation } from "./statistics.js";

/** Wartezeit nach dem Tap, damit dessen Wackler nicht in die Messung eingeht. */
const SETTLE_MS = 500;
/** Länge des Zeitfensters, über das gemittelt wird. */
const WINDOW_MS = 2000;
/** Zeitfenster und Takt der Live-Anzeige. */
const LIVE_WINDOW_MS = 1000;
const LIVE_INTERVAL_MS = 100;
/** Darunter ist das Zeitfenster zu lückenhaft (z. B. nach einem App-Wechsel). */
const MIN_SAMPLES = 20;

const ui = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((node) => [node.id, node]),
);
const isDemo = new URLSearchParams(window.location.search).has("demo");
const sensor = isDemo ? new DemoAttitudeSensor() : new AttitudeSensor();
const measurements = [];
let position = null;
let sensorRate = 0;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatNumber = (value, digits) =>
  value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const formatDegrees = (value) => `${formatNumber(value, 2)}°`;
const formatError = (value) =>
  `${value > 0 ? "+" : ""}${formatDegrees(value)} ` +
  `(${formatNumber(Math.abs(value) * KM_PER_DEGREE, 0)} km)`;

function showStatus(message) {
  ui.status.textContent = message;
}

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Kein Standortzugriff in diesem Browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (result) => resolve(result.coords),
      reject,
      { enableHighAccuracy: true, timeout: 20000 },
    );
  });
}

function updateLiveView() {
  const samples = sensor.getSamplesSince(performance.now() - LIVE_WINDOW_MS);
  if (samples.length > 1) {
    const duration = samples.at(-1).time - samples[0].time;
    sensorRate = ((samples.length - 1) / duration) * 1000;
    ui.altitude.textContent = formatDegrees(samples.at(-1).altitude);
    ui.rate.textContent = `${formatNumber(sensorRate, 0)} Hz`;
  }
  if (position) {
    const { latitude, longitude } = position;
    ui.sun.textContent = formatDegrees(
      getSunAltitude(new Date(), latitude, longitude),
    );
  }
}

function showMeasurements() {
  const errors = measurements
    .map((measurement) => measurement.error)
    .filter((error) => error !== null);

  if (errors.length > 0) {
    ui.bias.textContent = formatError(mean(errors));
  }
  if (errors.length > 1) {
    ui.spread.textContent = `± ${formatDegrees(standardDeviation(errors))}`;
  }

  const { altitude, noise, error } = measurements.at(-1);
  const item = document.createElement("li");
  item.textContent =
    `${formatDegrees(altitude)}, Zittern ± ${formatDegrees(noise)}` +
    (error === null ? "" : `, Abweichung ${formatError(error)}`);
  ui.list.append(item);
  ui.results.hidden = false;
}

async function measure() {
  ui.action.disabled = true;
  showStatus("Ruhig halten, Sonne im Fadenkreuz lassen …");

  await wait(SETTLE_MS);
  const start = performance.now();
  const startDate = Date.now();
  await wait(WINDOW_MS);
  const altitudes = sensor
    .getSamplesSince(start)
    .map((sample) => sample.altitude);

  ui.action.disabled = false;
  if (altitudes.length < MIN_SAMPLES) {
    showStatus("Zu wenige Sensorwerte empfangen. Bitte noch einmal messen.");
    return;
  }

  const altitude = mean(altitudes);
  const middle = new Date(startDate + WINDOW_MS / 2);
  const sunAltitude = position
    ? getSunAltitude(middle, position.latitude, position.longitude)
    : null;
  // Steht die Sonne unter dem Horizont, gibt es nichts zu vergleichen.
  const canCompare = sunAltitude !== null && sunAltitude > 0;

  measurements.push({
    altitude,
    noise: standardDeviation(altitudes),
    error: canCompare ? altitude - sunAltitude : null,
  });
  showMeasurements();

  if (canCompare) {
    showStatus("Gemessen. Nimm das Handy kurz herunter und peile neu an.");
  } else if (position) {
    showStatus("Gemessen, aber die Sonne steht gerade unter dem Horizont.");
  } else {
    showStatus("Gemessen, aber ohne Standort ist kein Vergleich möglich.");
  }
}

async function start() {
  ui.action.disabled = true;
  try {
    // Zuerst der Lagesensor: iOS verlangt dafür den direkten Bezug zum Tap.
    await sensor.start();
  } catch (error) {
    showStatus(error.message);
    ui.action.disabled = false;
    return;
  }

  showStatus("Kamera und Standort werden abgefragt …");
  const [camera, location] = await Promise.allSettled([
    isDemo ? startDemoCamera(ui.camera) : startCamera(ui.camera),
    isDemo ? locateDemo() : locate(),
  ]);
  if (location.status === "fulfilled") {
    position = location.value;
  }
  setInterval(updateLiveView, LIVE_INTERVAL_MS);
  await wait(LIVE_WINDOW_MS);

  if (sensor.getSamplesSince(0).length === 0) {
    showStatus(
      "Dieses Gerät liefert keine Lagedaten. Öffne die Seite auf dem Handy.",
    );
    return;
  }

  const problems = [
    camera.status === "rejected" && "Kamera nicht verfügbar.",
    !position && "Standort nicht verfügbar, daher kein Vergleich.",
  ].filter(Boolean);
  showStatus(
    [...problems, "Bringe die Sonne ins Fadenkreuz und tippe auf „Messen“."].join(
      " ",
    ),
  );
  ui.action.textContent = "Messen";
  ui.action.disabled = false;
  ui.action.removeEventListener("click", start);
  ui.action.addEventListener("click", measure);
}

/** Der Bericht enthält bewusst keinen Standort. */
function createReport() {
  const lines = measurements.map(
    ({ altitude, noise, error }, index) =>
      `${index + 1}. Höhe ${altitude.toFixed(2)}, Zittern ${noise.toFixed(3)}, ` +
      `Abweichung ${error === null ? "-" : error.toFixed(2)}`,
  );
  return [
    "Sextant-Messtest (Angaben in Grad)",
    `Sensorrate: ${sensorRate.toFixed(0)} Hz`,
    ...lines,
  ].join("\n");
}

async function copyReport() {
  try {
    await navigator.clipboard.writeText(createReport());
    showStatus("Ergebnisse kopiert.");
  } catch {
    showStatus("Kopieren nicht möglich. Mach stattdessen einen Screenshot.");
  }
}

ui.demo.hidden = !isDemo;
ui.action.addEventListener("click", start);
ui.copy.addEventListener("click", copyReport);

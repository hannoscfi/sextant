/**
 * Messtest: vergleicht den gemessenen Höhenwinkel der Sonne mit dem
 * berechneten. Daraus folgt, wie genau der spätere Sextant sein kann.
 */

import { AttitudeSensor } from "./attitude.js";
import { startCamera } from "./camera.js";
import { DemoAttitudeSensor, locateDemo, startDemoCamera } from "./demo.js";
import { formatDegrees, formatError, formatNumber } from "./format.js";
import { AltitudeScale } from "./scale.js";
import { getSunAltitude } from "./solar.js";
import { mean, standardDeviation } from "./statistics.js";

/** Wartezeit nach dem Tap, damit dessen Wackler nicht in die Messung eingeht. */
const SETTLE_MS = 500;
/** Länge des Zeitfensters, über das gemittelt wird. */
const WINDOW_MS = 2000;
/** Glättung der Skala: lang genug gegen Zittern, kurz genug gegen Trägheit. */
const SMOOTHING_MS = 150;
/** So lange darf der Sensor nach dem Start brauchen, bis Werte eintreffen. */
const SENSOR_TIMEOUT_MS = 1000;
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

/** Dreht die Messingskala in jedem Bild auf den aktuellen Winkel. */
function animateScale() {
  const scale = new AltitudeScale(ui.scale);
  const drawFrame = () => {
    const samples = sensor.getSamplesSince(performance.now() - SMOOTHING_MS);
    if (samples.length > 0) {
      scale.draw(mean(samples.map((sample) => sample.altitude)));
    }
    requestAnimationFrame(drawFrame);
  };
  drawFrame();
}

/** Tatsächlich gelieferte Rate. Sie hängt von Gerät und Browser ab. */
function getSampleRate(samples) {
  const duration = samples.at(-1).time - samples[0].time;
  return ((samples.length - 1) / duration) * 1000;
}

function showResult({ altitude, noise, error, sunAltitude }) {
  const deviation = error === null ? "" : `Abweichung ${formatError(error)}`;
  ui.resultAltitude.textContent = formatDegrees(altitude);
  ui.resultError.textContent = deviation;
  ui.result.hidden = false;

  const item = document.createElement("li");
  item.textContent = [
    formatDegrees(altitude),
    `Zittern ± ${formatDegrees(noise)}`,
    deviation,
  ]
    .filter(Boolean)
    .join(", ");
  ui.list.append(item);

  const errors = measurements
    .map((measurement) => measurement.error)
    .filter((value) => value !== null);
  if (errors.length > 0) {
    ui.bias.textContent = formatError(mean(errors));
  }
  if (errors.length > 1) {
    ui.spread.textContent = `± ${formatDegrees(standardDeviation(errors))}`;
  }
  if (sunAltitude !== null) {
    ui.sun.textContent = formatDegrees(sunAltitude);
  }
  ui.rate.textContent = `${formatNumber(sensorRate, 0)} Hz`;
  ui.openDetails.textContent = `Liste (${measurements.length})`;
  ui.openDetails.hidden = false;
}

function getNextHint({ error, sunAltitude }) {
  if (error !== null) {
    return "Handy kurz senken, dann neu anpeilen.";
  }
  return sunAltitude === null
    ? "Ohne Standort ist kein Vergleich möglich."
    : "Die Sonne steht unter dem Horizont, daher kein Vergleich.";
}

async function measure() {
  ui.measure.disabled = true;
  ui.result.hidden = true;
  ui.status.textContent = "Ruhig halten …";
  ui.crosshair.classList.add("is-measuring");

  await wait(SETTLE_MS);
  const start = performance.now();
  const startDate = Date.now();
  await wait(WINDOW_MS);
  const samples = sensor.getSamplesSince(start);

  ui.crosshair.classList.remove("is-measuring");
  ui.measure.disabled = false;
  if (samples.length < MIN_SAMPLES) {
    ui.status.textContent = "Zu wenige Sensorwerte. Bitte noch einmal messen.";
    return;
  }

  const altitudes = samples.map((sample) => sample.altitude);
  const altitude = mean(altitudes);
  const middle = new Date(startDate + WINDOW_MS / 2);
  const sunAltitude = position
    ? getSunAltitude(middle, position.latitude, position.longitude)
    : null;
  // Steht die Sonne unter dem Horizont, gibt es nichts zu vergleichen.
  const canCompare = sunAltitude !== null && sunAltitude > 0;

  const measurement = {
    altitude,
    noise: standardDeviation(altitudes),
    error: canCompare ? altitude - sunAltitude : null,
    sunAltitude,
  };
  sensorRate = getSampleRate(samples);
  measurements.push(measurement);
  showResult(measurement);
  ui.status.textContent = getNextHint(measurement);
}

function openFinder(cameraAvailable) {
  ui.intro.hidden = true;
  ui.finder.hidden = false;
  // Der Ring im Fadenkreuz läuft genau so lange wie die Messung.
  ui.crosshair.style.setProperty("--settle", `${SETTLE_MS}ms`);
  ui.crosshair.style.setProperty("--window", `${WINDOW_MS}ms`);
  animateScale();

  ui.status.textContent = [
    !cameraAvailable && "Kamera nicht verfügbar.",
    !position && "Standort nicht verfügbar, daher kein Vergleich.",
    "Bring die Sonne ins Fadenkreuz.",
  ]
    .filter(Boolean)
    .join(" ");
}

async function start() {
  ui.start.disabled = true;
  try {
    // Zuerst der Lagesensor: iOS verlangt dafür den direkten Bezug zum Tap.
    await sensor.start();
  } catch (error) {
    ui.introStatus.textContent = error.message;
    ui.start.disabled = false;
    return;
  }

  ui.introStatus.textContent = "Kamera und Standort werden abgefragt …";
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
      "Dieses Gerät liefert keine Lagedaten. Öffne die Seite auf dem Handy " +
      "oder sieh dir die Demo an.";
    return;
  }
  openFinder(camera.status === "fulfilled");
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
    ui.copyStatus.textContent = "Ergebnisse kopiert.";
  } catch {
    ui.copyStatus.textContent =
      "Kopieren nicht möglich. Mach stattdessen einen Screenshot.";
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

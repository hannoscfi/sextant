/**
 * Viewfinder: guides the user through one sighting of the sun.
 *
 * One round: hold the phone flat (read the compass), raise it, measure.
 */

import { stopCamera } from "./camera.js";
import { getNorthOffset } from "./compass.js";
import { wrapDirection } from "./geo.js";
import { AltitudeScale } from "./scale.js";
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

/**
 * Result of one sighting.
 * @typedef {object} Reading
 * @property {Date} date Middle of the time window
 * @property {number} altitude Mean altitude in degrees
 * @property {number} jitter Its standard deviation
 * @property {?number} compass Direction relative to magnetic north, based on
 *   the compass value read while the phone was flat
 * @property {?number} compassJitter Spread of this compass value
 * @property {?number} directCompass Compass value read while aiming
 * @property {?number} compassAccuracy Accuracy as reported by iOS
 * @property {number} rate Sensor rate in Hz
 */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Rate actually delivered. It depends on the device and browser. */
function getSampleRate(samples) {
  const duration = samples.at(-1).time - samples[0].time;
  return ((samples.length - 1) / duration) * 1000;
}

export class Finder {
  #ui;
  #device;
  #onReading;
  #scale;
  /** Result of the last flat compass reading, null if there is none. */
  #north = null;
  /** Changes with every opening and closing, which ends older loops. */
  #session = 0;

  /**
   * @param {Object<string, HTMLElement>} ui Elements by id
   * @param {object} device See device.js
   * @param {(reading: Reading) => void} onReading Called after each sighting
   */
  constructor(ui, device, onReading) {
    this.#ui = ui;
    this.#device = device;
    this.#onReading = onReading;
    ui.measure.addEventListener("click", () => this.#measure());
  }

  /**
   * Asks for the orientation sensor. Must be called directly from a tap,
   * because iOS rejects the request otherwise.
   */
  async requestSensor() {
    await this.#device.sensor.start();
  }

  /**
   * Starts the camera and checks whether the sensor really delivers values.
   * A missing camera is no reason to stop, the crosshair works without it.
   */
  async start() {
    const ui = this.#ui;
    try {
      await this.#device.startCamera(ui.camera);
      this.notify(null);
    } catch {
      this.notify("Camera not available. Aim with the back of the phone.");
    }
    await wait(SENSOR_TIMEOUT_MS);
    if (this.#device.sensor.getSamplesSince(0).length === 0) {
      throw new Error(
        "This device provides no orientation data. Open the page on a phone " +
          "or try the demo.",
      );
    }
  }

  /** Shows the viewfinder and begins with the first step. */
  open() {
    this.#session += 1;
    this.#ui.finder.hidden = false;
    // The ring fills exactly as long as the sensor values are averaged.
    this.#ui.crosshair.style.setProperty("--window", `${WINDOW_MS}ms`);
    this.#scale ??= new AltitudeScale(this.#ui.scale);
    this.#animate(this.#session);
    this.prepare();
  }

  /** Hides the viewfinder and switches the camera off. */
  close() {
    this.#session += 1;
    this.#ui.finder.hidden = true;
    stopCamera(this.#ui.camera);
  }

  /** Shows a message at the edge of the camera image, or removes it. */
  notify(message) {
    this.#ui.notice.textContent = message;
    this.#ui.notice.hidden = !message;
  }

  /** Prepares a sighting: reads the compass, then lets the user aim. */
  async prepare() {
    const ui = this.#ui;
    const { sensor } = this.#device;
    const session = this.#session;
    this.#north = null;
    if (sensor.getSamplesSince(0).some(({ compass }) => compass !== null)) {
      ui.measure.disabled = true;
      ui.status.textContent = "Hold the phone flat, top towards the sun.";
      ui.crosshair.classList.add("is-levelling");
      sensor.expectPose("flat");
      await this.#waitUntilFlat(session);
      ui.crosshair.classList.remove("is-levelling");
      if (session !== this.#session) {
        return;
      }
      this.#north = getNorthOffset(
        sensor.getSamplesSince(performance.now() - WINDOW_MS),
      );
    }
    sensor.expectPose("aim");
    ui.status.textContent = this.#north
      ? "Now raise it and aim at the sun."
      : "No compass data. Aim at the sun.";
    ui.measure.disabled = false;
  }

  /** Resolves once the phone has been flat for a whole time window. */
  async #waitUntilFlat(session) {
    let flatSince = null;
    while (
      session === this.#session &&
      (flatSince === null ||
        performance.now() - flatSince < SETTLE_MS + WINDOW_MS)
    ) {
      await wait(FLAT_CHECK_MS);
      if (!this.#isFlat()) {
        flatSince = null;
        this.#stopRing();
      } else if (flatSince === null) {
        flatSince = performance.now();
        this.#startRing();
      }
    }
    this.#stopRing();
  }

  /** A camera that looks straight down belongs to a phone lying flat. */
  #isFlat() {
    const sample = this.#device.sensor.getSamplesSince(0).at(-1);
    return sample !== undefined && sample.altitude < -90 + FLAT_TOLERANCE;
  }

  /** Lets the ring around the crosshair fill up once, after a short delay. */
  #startRing() {
    this.#ui.crosshair.style.setProperty("--settle", `${SETTLE_MS}ms`);
    this.#ui.crosshair.classList.add("is-measuring");
  }

  #stopRing() {
    this.#ui.crosshair.classList.remove("is-measuring");
  }

  async #measure() {
    const ui = this.#ui;
    ui.measure.disabled = true;
    ui.result.hidden = true;
    this.notify(null);
    ui.status.textContent = "Hold still …";
    this.#startRing();

    await wait(SETTLE_MS);
    const start = performance.now();
    const startDate = this.#device.getNow().getTime();
    await wait(WINDOW_MS);
    const samples = this.#device.sensor.getSamplesSince(start);
    this.#stopRing();

    if (samples.length < MIN_SAMPLES) {
      ui.status.textContent = "Not enough sensor data. Please measure again.";
      ui.measure.disabled = false;
      return;
    }
    this.#onReading(
      this.#evaluate(samples, new Date(startDate + WINDOW_MS / 2)),
    );
  }

  /**
   * Turns the samples of one time window into a reading.
   * @returns {Reading}
   */
  #evaluate(samples, date) {
    const altitudes = samples.map((sample) => sample.altitude);
    const directions = samples.map((sample) => sample.direction);
    const withCompass = samples.filter((sample) => sample.compass !== null);
    const north = this.#north;
    return {
      date,
      altitude: mean(altitudes),
      jitter: standardDeviation(altitudes),
      compass: north && wrapDirection(circularMean(directions) + north.offset),
      compassJitter: north && north.deviation,
      directCompass:
        withCompass.length > 0
          ? circularMean(withCompass.map((sample) => sample.compass))
          : null,
      compassAccuracy: withCompass.at(-1)?.compassAccuracy ?? null,
      rate: getSampleRate(samples),
    };
  }

  /** Moves brass scale and bubble to the current angles on every frame. */
  #animate(session) {
    if (session !== this.#session) {
      return;
    }
    const samples = this.#device.sensor.getSamplesSince(
      performance.now() - SMOOTHING_MS,
    );
    if (samples.length > 0) {
      const average = (key) => mean(samples.map((sample) => sample[key]));
      this.#scale.draw(average("altitude"));
      this.#moveBubble(average("beta"), average("gamma"));
    }
    requestAnimationFrame(() => this.#animate(session));
  }

  /** The bubble rises to the higher side of the phone, as in a spirit level. */
  #moveBubble(beta, gamma) {
    const x = -gamma * BUBBLE_UNITS_PER_DEGREE;
    const y = -beta * BUBBLE_UNITS_PER_DEGREE;
    const limit = Math.min(1, BUBBLE_MAX_DISTANCE / (Math.hypot(x, y) || 1));
    this.#ui.bubble.setAttribute("cx", x * limit);
    this.#ui.bubble.setAttribute("cy", y * limit);
  }
}

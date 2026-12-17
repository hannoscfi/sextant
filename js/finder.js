/**
 * Viewfinder: guides the user through one sighting of the sun.
 *
 * One round: hold the phone flat (read the compass), raise it, measure.
 */

import { stopCamera } from "./camera.js";
import { NO_SENSOR_ERROR } from "./attitude.js";
import { getNorthOffset, MAX_COMPASS_ERROR } from "./compass.js";
import { wrapDirection } from "./geo.js";
import { AltitudeScale } from "./scale.js";
import { circularMean, mean, standardDeviation } from "./statistics.js";
import { changeStep } from "./transition.js";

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
/** How often the app checks how the phone is held. */
const POSE_CHECK_MS = 50;
/** Explains the first step. Without it, it looks like scanning the floor. */
const FLAT_REASON = "The app now reads the compass, not the camera.";
/**
 * Shown while aiming, the moment it matters. The start screen stays free of
 * text, so this is the only place for it.
 */
const SUN_WARNING = "Never look at the sun itself, only at the screen.";
/** Without a camera image, people would look into the sun to aim. */
const CAMERA_ERROR =
  "Sextant needs the camera, so you never look into the sun. Allow it for " +
  "this website and try again. If nothing changes, reload the page.";
/** So long the app waits for a better compass before it goes on regardless. */
const COMPASS_PATIENCE_MS = 15000;
/** After this time without success, the app explains the spirit level. */
const FLAT_HELP_MS = 6000;
/**
 * Movement of the bubble in the level, in SVG units per degree. With these
 * values the bubble leaves the ring exactly at FLAT_TOLERANCE.
 */
const BUBBLE_UNITS_PER_DEGREE = 3.1;
const BUBBLE_MAX_DISTANCE = 62;
/** The phone counts as raised above this altitude of the camera ... */
const RAISED_ALTITUDE = 0;
/** ... until it is lowered again by this many degrees. */
const RAISED_TOLERANCE = 10;
/** For this long a compass reading can be used for another attempt. */
const NORTH_MAX_AGE_MS = 60000;

/**
 * Result of one sighting.
 * @typedef {object} Reading
 * @property {Date} date Middle of the time window
 * @property {number} altitude Mean altitude in degrees
 * @property {number} jitter Its standard deviation
 * @property {?number} compass Direction relative to magnetic north, based on
 *   the compass value read while the phone was flat
 * @property {?number} compassJitter Spread of this compass value
 * @property {?number} compassError Error of this compass value as reported by
 *   iOS, null if unknown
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
  #northTime = 0;
  #northError = null;
  /** Lasting problems, shown whenever there is nothing more urgent. */
  #warnings = { compass: null, test: null };
  /** Changes with every opening and closing, which ends older loops. */
  #session = 0;
  /** Changes with every step of a sighting, which ends the previous step. */
  #step = 0;
  /** Number of the step the user sees (1 or 2), null right after opening. */
  #shownStep = null;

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
   * Checks whether the sensor really delivers values and starts the camera.
   * Without a camera it stops: nobody should look past the phone into the sun.
   */
  async start() {
    const { sensor } = this.#device;
    const begin = performance.now();
    // The compass may need a moment longer than the motion sensors.
    while (
      !sensor.getSamplesSince(0).some(({ compass }) => compass !== null) &&
      performance.now() - begin < SENSOR_TIMEOUT_MS
    ) {
      await wait(POSE_CHECK_MS);
    }
    if (sensor.getSamplesSince(0).length === 0) {
      throw new Error(NO_SENSOR_ERROR);
    }
    try {
      await this.#device.startCamera(this.#ui.camera);
    } catch {
      throw Object.assign(new Error(CAMERA_ERROR), { name: "CameraError" });
    }
    this.notify(null);
  }

  /** Shows the viewfinder and begins with the first step. */
  open() {
    this.#session += 1;
    this.#ui.finder.hidden = false;
    // The ring fills exactly as long as the sensor values are averaged.
    this.#ui.crosshair.style.setProperty("--window", `${WINDOW_MS}ms`);
    this.#scale ??= new AltitudeScale(this.#ui.scale);
    this.#animate(this.#session);
    // The first step comes in together with the screen.
    this.#shownStep = null;
    this.prepare();
  }

  /** Hides the viewfinder and switches the camera off. */
  close() {
    this.#session += 1;
    this.#step += 1;
    this.#stopRing();
    this.#ui.finder.hidden = true;
    stopCamera(this.#ui.camera);
  }

  /** Shows a message at the edge of the camera image, or a lasting warning. */
  notify(message) {
    const { compass, test } = this.#warnings;
    this.#ui.notice.textContent = message ?? compass ?? test ?? "";
  }

  /** The accuracy test has its own lasting problem: nothing to compare. */
  warn(message) {
    this.#warnings.test = message;
    this.notify(null);
  }

  /**
   * Shows the next instruction and optionally what it is good for.
   * Screen readers read it aloud, so it only changes if necessary.
   */
  #setStatus(text, detail = "") {
    const { status, statusDetail, result } = this.#ui;
    if (status.textContent !== text) {
      status.textContent = text;
    }
    // The results of the accuracy test leave no room for a second text.
    statusDetail.textContent = result.hidden ? detail : "";
  }

  /**
   * Shows a step with its first instruction. Within the open viewfinder the
   * texts slide, so moving on (or back) is noticed without reading.
   */
  #showStep(number, text, detail = "") {
    const shown = this.#shownStep;
    this.#shownStep = number;
    const update = () => {
      this.#ui.stepLabel.textContent = `Step ${number} of 3`;
      this.#setStatus(text, detail);
    };
    if (shown === null || shown === number) {
      update();
    } else {
      changeStep(this.#ui.finderMessage, update, number < shown);
    }
  }

  /**
   * Next round of the accuracy test. Step 1 appears without sliding, so the
   * values just measured stay readable.
   */
  next() {
    this.#shownStep = null;
    this.prepare();
  }

  /** Prepares a sighting: reads the compass, then lets the user aim. */
  async prepare() {
    const ui = this.#ui;
    const { sensor } = this.#device;
    this.#step += 1;
    const step = this.#step;
    this.#north = null;
    ui.measure.disabled = true;
    const hasCompass = sensor
      .getSamplesSince(0)
      .some(({ compass }) => compass !== null);
    this.#warnings.compass = hasCompass
      ? null
      : "No compass found. You will get a circle, not a point.";
    if (hasCompass) {
      ui.crosshair.classList.add("is-levelling");
      sensor.expectPose("flat");
      this.#showStep(
        1,
        this.#isFlat()
          ? "Finding north. Keep it flat."
          : "Finding north. Hold it flat, facing the sun.",
        FLAT_REASON,
      );
      if (step !== this.#step) {
        return;
      }
      await this.#waitUntilFlat(step);
      if (step !== this.#step) {
        return;
      }
      ui.crosshair.classList.remove("is-levelling");
      this.#northTime = performance.now();
      this.#north = getNorthOffset(
        sensor.getSamplesSince(this.#northTime - WINDOW_MS),
      );
      const error = this.#compassError;
      this.#northError = error || null;
      if (error > MAX_COMPASS_ERROR) {
        this.#warnings.compass =
          `Compass off by up to ${error}°. Expect a wrong position.`;
      }
    }
    this.notify(null);
    this.#aim();
  }

  /**
   * Another attempt after an unusable measurement. The compass reading before
   * was fine, so the phone does not have to lie flat again.
   * @param {string} reason Shown until the next measurement
   */
  retry(reason) {
    const age = performance.now() - this.#northTime;
    if (this.#north && age < NORTH_MAX_AGE_MS) {
      this.#aim();
    } else {
      this.prepare();
    }
    this.notify(reason);
  }

  /** Guides the phone up and only then offers the measurement. */
  async #aim() {
    const ui = this.#ui;
    this.#step += 1;
    const step = this.#step;
    ui.crosshair.classList.remove("is-levelling");
    this.#device.sensor.expectPose("aim");
    let isRaised = false;
    let isFirst = true;
    while (step === this.#step) {
      const { altitude } = this.#device.sensor.getSamplesSince(0).at(-1);
      const limit = RAISED_ALTITUDE - (isRaised ? RAISED_TOLERANCE : 0);
      isRaised = altitude > limit;
      ui.measure.disabled = !isRaised;
      const text = isRaised
        ? "Sun inside the ring? Tap Measure."
        : `${this.#north ? "North found. " : ""}Raise it and aim at the sun.`;
      if (isFirst) {
        isFirst = false;
        this.#showStep(2, text, SUN_WARNING);
      } else {
        this.#setStatus(text, SUN_WARNING);
      }
      await wait(POSE_CHECK_MS);
    }
  }

  /** Resolves once the phone has been flat for a whole time window. */
  async #waitUntilFlat(step) {
    const begin = performance.now();
    let flatSince = null;
    while (
      step === this.#step &&
      (flatSince === null ||
        performance.now() - flatSince < SETTLE_MS + WINDOW_MS)
    ) {
      await wait(POSE_CHECK_MS);
      const elapsed = performance.now() - begin;
      const error = this.#compassError;
      if (error > MAX_COMPASS_ERROR && elapsed < COMPASS_PATIENCE_MS) {
        flatSince = null;
        this.#stopRing();
        // This movement lets iOS calibrate the compass.
        this.#setStatus(
          "Compass disturbed. Move the phone in a figure 8.",
          `It may be off by ${error}°. Move away from metal and magnets.`,
        );
      } else if (!this.#isFlat()) {
        flatSince = null;
        this.#stopRing();
        this.#setStatus(
          elapsed > FLAT_HELP_MS
            ? "Tilt it until the bubble is inside the ring."
            : "Finding north. Hold it flat, facing the sun.",
          FLAT_REASON,
        );
      } else if (flatSince === null) {
        flatSince = performance.now();
        this.#setStatus("Finding north. Keep it flat.", FLAT_REASON);
        this.#startRing();
      }
    }
    this.#stopRing();
  }

  /** Error of the compass in degrees as estimated by iOS, otherwise 0. */
  get #compassError() {
    const sample = this.#device.sensor.getSamplesSince(0).at(-1);
    return Math.round(sample?.compassAccuracy ?? 0);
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
    this.#step += 1;
    const step = this.#step;
    // The button is about to be disabled and would lose the focus.
    ui.status.focus({ preventScroll: true });
    ui.measure.disabled = true;
    ui.result.hidden = true;
    this.notify(null);
    this.#setStatus("Hold still …");
    this.#startRing();

    await wait(SETTLE_MS);
    const start = performance.now();
    const startDate = this.#device.getNow().getTime();
    await wait(WINDOW_MS);
    // The user has left the viewfinder in the meantime.
    if (step !== this.#step) {
      return;
    }
    const samples = this.#device.sensor.getSamplesSince(start);
    this.#stopRing();

    if (samples.length < MIN_SAMPLES) {
      this.retry("Too few sensor values. Please measure again.");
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
      compassError: north && this.#northError,
      directCompass:
        withCompass.length > 0
          ? circularMean(withCompass.map((sample) => sample.compass))
          : null,
      compassAccuracy: withCompass.at(-1)?.compassAccuracy ?? null,
      rate: getSampleRate(samples),
    };
  }

  /** Moves degree scale and bubble to the current angles on every frame. */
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
      this.#turnRose(samples);
    }
    requestAnimationFrame(() => this.#animate(session));
  }

  /** North on the rose stays in the north, however the phone is turned. */
  #turnRose(samples) {
    const headings = samples
      .map(({ compass }) => compass)
      .filter((compass) => compass !== null);
    if (headings.length > 0) {
      const heading = circularMean(headings);
      this.#ui.rose.setAttribute("transform", `rotate(${-heading})`);
      // The letters stay upright, so they can be read from every side.
      for (const letter of this.#ui.rose.querySelectorAll("text")) {
        const [x, y] = [letter.getAttribute("x"), letter.getAttribute("y")];
        const pivot = `${x ?? 0} ${y ?? 0}`;
        letter.setAttribute("transform", `rotate(${heading} ${pivot})`);
      }
    }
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

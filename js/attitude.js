/**
 * Orientation sensor: how far above the horizon and in which direction does
 * the rear camera point?
 */

import { getCameraDirection } from "./compass.js";
import { wrapDirection } from "./geo.js";

const DEG = Math.PI / 180;

/** How far back the sample buffer reaches. */
const BUFFER_MS = 5000;

/**
 * Altitude of the rear camera, from the angles of a deviceorientation event.
 *
 * The camera looks along the negative z axis of the device. Rotating this axis
 * into world coordinates by beta and gamma gives it the vertical component
 * -cos(beta) * cos(gamma). The compass angle alpha cancels out, so magnetic
 * interference does not affect the measurement.
 *
 * @param {number} beta Front-to-back tilt in degrees
 * @param {number} gamma Left-to-right tilt in degrees
 * @returns {number} Degrees above (positive) or below (negative) the horizon
 */
export function getCameraAltitude(beta, gamma) {
  const vertical = -Math.cos(beta * DEG) * Math.cos(gamma * DEG);
  return Math.asin(Math.min(1, Math.max(-1, vertical))) / DEG;
}

/**
 * One reading of the orientation sensor.
 * @typedef {object} Sample
 * @property {number} time Time in ms (performance.now())
 * @property {number} altitude Angle of the camera above the horizon
 * @property {number} direction Direction of the camera, zero is arbitrary
 * @property {number} alpha Rotation around the vertical, zero is arbitrary
 * @property {number} beta Front-to-back tilt
 * @property {number} gamma Left-to-right tilt
 * @property {?number} compass Compass value (magnetic north), null if invalid
 * @property {?number} compassAccuracy Accuracy in degrees as reported by iOS
 */

/** Collects sensor readings in a sliding time window. */
/** Shown on laptops. The demo button sits right below the message. */
export const NO_SENSOR_ERROR =
  "This device has no motion sensors. The demo below simulates them.";

export class AttitudeSensor {
  #samples = [];
  /** Latest compass value on Android, see #recordNorth. */
  #androidCompass = null;

  /**
   * Asks for permission if required and starts recording.
   * Must be called directly from a tap, otherwise iOS rejects the request.
   */
  async start() {
    // Without a touch screen it is a laptop or desktop. Safari on a Mac would
    // report a refusal, which sends people looking for a setting.
    if (navigator.maxTouchPoints === 0) {
      throw new Error(NO_SENSOR_ERROR);
    }
    if (!("DeviceOrientationEvent" in window)) {
      throw new Error("This browser does not support the orientation sensor.");
    }
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const answer = await DeviceOrientationEvent.requestPermission();
      if (answer !== "granted") {
        // iOS remembers the refusal and only asks again after a restart.
        throw new Error(
          "Motion access was denied. " +
            "Quit the browser completely and open the page again.",
        );
      }
    }
    window.addEventListener("deviceorientationabsolute", this.#recordNorth);
    window.addEventListener("deviceorientation", this.#record);
  }

  /**
   * Chrome on Android has no webkitCompassHeading. Its absolute event counts
   * alpha from magnetic north instead, but counterclockwise.
   */
  #recordNorth = ({ alpha }) => {
    this.#androidCompass = alpha === null ? null : wrapDirection(-alpha);
  };

  #record = (event) => {
    // Devices without the sensor (e.g. laptops) send an event with null values.
    if (event.beta === null || event.gamma === null) {
      return;
    }
    // Only WebKit (all browsers on iOS) provides these two values. A negative
    // accuracy marks the compass value as invalid.
    const { webkitCompassHeading: heading, webkitCompassAccuracy: accuracy } =
      event;
    const isValid = Number.isFinite(heading) && !(accuracy < 0);
    this.addReading({
      alpha: event.alpha ?? 0,
      beta: event.beta,
      gamma: event.gamma,
      compass: isValid ? heading : this.#androidCompass,
      compassAccuracy: isValid ? (accuracy ?? null) : null,
    });
  };

  /** Stores a reading and drops samples that are older than the buffer. */
  addReading({ alpha, beta, gamma, compass, compassAccuracy }) {
    const time = performance.now();
    this.#samples.push({
      time,
      altitude: getCameraAltitude(beta, gamma),
      direction: getCameraDirection(alpha, beta, gamma),
      alpha,
      beta,
      gamma,
      compass,
      compassAccuracy,
    });
    while (this.#samples[0].time < time - BUFFER_MS) {
      this.#samples.shift();
    }
  }

  /**
   * Tells the sensor which pose the app is asking for. A real phone is moved
   * by the user, only the simulated sensor reacts to this.
   *
   * @param {"flat" | "aim"} _pose
   */
  expectPose(_pose) {}

  /** All samples recorded since the time `since` (from performance.now()). */
  getSamplesSince(since) {
    return this.#samples.filter((sample) => sample.time >= since);
  }
}

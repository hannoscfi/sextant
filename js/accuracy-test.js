/**
 * Accuracy test (open with ?test): compares the measured altitude and direction
 * of the sun with the calculated ones. It shows how accurate the phone is.
 */

import { wrapDegrees } from "./geo.js";
import {
  createReport,
  getDirectError,
  showLatest,
  showSummary,
} from "./results.js";
import { getSunAltitude, getSunDirection } from "./solar.js";

export class AccuracyTest {
  #ui;
  #device;
  #position = null;
  #measurements = [];

  constructor(ui, device) {
    this.#ui = ui;
    this.#device = device;
    ui.copy.addEventListener("click", () => this.#copyReport());
    ui.openDetails.addEventListener("click", () => {
      ui.copyStatus.textContent = "";
      ui.details.showModal();
    });
  }

  /**
   * Asks for the real location, which the test needs for comparison.
   * @returns {Promise<?string>} Reason if nothing can be compared
   */
  async locate() {
    try {
      this.#position = await this.#device.locate();
    } catch {
      return "Location not available, so there is nothing to compare.";
    }
    return this.#getSun(this.#device.getNow())
      ? null
      : "The sun is below the horizon, so there is nothing to compare.";
  }

  /** Calculated position of the sun, null without location or at night. */
  #getSun(date) {
    if (!this.#position) {
      return null;
    }
    const { latitude, longitude } = this.#position;
    const altitude = getSunAltitude(date, latitude, longitude);
    return altitude > 0
      ? { altitude, direction: getSunDirection(date, latitude, longitude) }
      : null;
  }

  /** @param {import("./finder.js").Reading} reading */
  add(reading) {
    const { compass, directCompass } = reading;
    const sun = this.#getSun(reading.date);
    const direct =
      sun && directCompass !== null
        ? getDirectError(directCompass, sun.direction)
        : null;
    const measurement = {
      altitude: reading.altitude,
      jitter: reading.jitter,
      altitudeError: sun && reading.altitude - sun.altitude,
      direction: compass,
      flatError:
        sun && compass !== null ? wrapDegrees(compass - sun.direction) : null,
      flatJitter: reading.compassJitter,
      directError: direct?.error ?? null,
      isReversed: direct?.isReversed ?? false,
      compassAccuracy: reading.compassAccuracy,
      rate: reading.rate,
    };
    this.#measurements.push(measurement);
    showLatest(this.#ui, measurement);
    showSummary(this.#ui, this.#measurements);
    this.#ui.openDetails.textContent = `List (${this.#measurements.length})`;
    this.#ui.openDetails.hidden = false;
  }

  async #copyReport() {
    try {
      await navigator.clipboard.writeText(createReport(this.#measurements));
      this.#ui.copyStatus.textContent = "Results copied.";
    } catch {
      this.#ui.copyStatus.textContent =
        "Copying failed. Please take a screenshot instead.";
    }
  }
}

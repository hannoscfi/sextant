/**
 * Chart screen: shows the calculated position on the globe and compares it
 * with the real location on request.
 */

import {
  findPlaces,
  getCircleOfPosition,
  getDistanceToCircle,
  getUncertainty,
  getUncertaintyArea,
} from "./fix.js";
import {
  formatDegrees,
  formatDirection,
  formatDistance,
  formatPlace,
} from "./format.js";
import { getBearing, getDistance } from "./geo.js";
import { GlobeMap } from "./map.js";
import { getSubsolarPoint } from "./solar.js";
import { findNearestCity, loadWorld } from "./world.js";

/**
 * Standard deviations in degrees (A1 and A2 in docs/REQUIREMENTS.md).
 *
 * A first field test on an iPhone 16 showed only 0.2 and 1.0 degrees. The
 * values here are larger on purpose: the test took place at a single spot, but
 * the compass error differs from place to place.
 */
const MEASUREMENT_ERRORS = { altitude: 0.5, compass: 3 };

/** Names of the pins on the map. */
const PIN_LABELS = { fix: "Calculated", gps: "Real (GPS)" };

/** Reasons why the browser did not deliver a location, by error code. */
const LOCATION_ERRORS = {
  1: "Location is blocked. Allow it for this website in the settings.",
  3: "No GPS signal yet. Please try again.",
};

/** How long the whole globe is shown before flying to the position. */
const OVERVIEW_MS = 2200;

export class Chart {
  #ui;
  #device;
  #map = null;
  #cities = [];
  #sighting = null;
  #places = [];
  #gps = null;
  /** Changes with every opening and closing, which cancels delayed steps. */
  #session = 0;

  /**
   * @param {Object<string, HTMLElement>} ui Elements by id
   * @param {object} device See device.js
   */
  constructor(ui, device) {
    this.#ui = ui;
    this.#device = device;
    ui.zoomIn.addEventListener("click", () => this.#map.zoomIn());
    ui.zoomOut.addEventListener("click", () => this.#map.zoomOut());
    ui.fitView.addEventListener("click", () => {
      this.#fitView();
      // The button disappears and would lose the focus.
      ui.map.focus({ preventScroll: true });
    });
    ui.reveal.addEventListener("click", () => this.#reveal());
    ui.otherPlace.addEventListener("click", () => this.#switchPlace());
  }

  /** Loads the map in the background, while the user is still aiming. */
  async preload() {
    if (this.#cities.length > 0) {
      return;
    }
    // The way back is only offered once the user has left the result.
    this.#map ??= new GlobeMap(this.#ui.map, () => {
      this.#ui.fitView.hidden = false;
    });
    try {
      const world = await loadWorld();
      this.#cities = world.cities;
      this.#map.setWorld(world);
      this.notify("");
      this.#update();
    } catch {
      // The globe still works, it only lacks land and cities.
      this.notify("The map could not be loaded. Check your connection.");
    }
  }

  /**
   * Calculates the position and shows it.
   * @param {import("./finder.js").Reading} reading
   */
  open(reading) {
    this.#session += 1;
    const session = this.#session;
    this.#sighting = reading;
    this.#places = reading.compass === null ? [] : findPlaces(reading);
    this.#gps = null;
    this.show();
    this.#ui.fitView.hidden = true;
    this.notify("");
    this.preload();
    this.#update();

    const sun = getSubsolarPoint(reading.date);
    this.#map.showGlobe(this.#places[0] ?? sun);
    setTimeout(() => {
      // Whoever has moved the globe in the meantime keeps control of it.
      const isUntouched = this.#ui.fitView.hidden;
      if (session === this.#session && isUntouched && this.#places.length > 0) {
        this.#fitView();
      }
    }, OVERVIEW_MS);
  }

  get hasSighting() {
    return this.#sighting !== null;
  }

  /** Shows the screen again, with the result it had before. */
  show() {
    this.#ui.chart.hidden = false;
    this.#ui.chartTitle.focus({ preventScroll: true });
  }

  hide() {
    this.#ui.chart.hidden = true;
  }

  /** Shows a message at the edge of the map, an empty text removes it. */
  notify(message) {
    this.#ui.mapNotice.textContent = message;
  }

  /** Last calculated position and its sighting, null if there is none. */
  get result() {
    const [place] = this.#places;
    return place ? { sighting: this.#sighting, place } : null;
  }

  get #area() {
    const [place] = this.#places;
    return (
      place && getUncertaintyArea(this.#sighting, place, MEASUREMENT_ERRORS)
    );
  }

  /** Shows the area first. After the reveal, only the two places matter. */
  #fitView() {
    this.#ui.fitView.hidden = true;
    const [place] = this.#places;
    const gps = this.#gps ? [this.#gps] : [];
    if (place) {
      this.#map.showPlaces(place, this.#gps ? gps : this.#area);
    } else {
      const sun = getSubsolarPoint(this.#sighting.date);
      this.#map.showPlaces(sun, [
        ...getCircleOfPosition(this.#sighting),
        ...gps,
      ]);
    }
  }

  /** A sighting can match several places. The user decides between them. */
  #switchPlace() {
    this.#places.push(this.#places.shift());
    this.#update();
    this.#fitView();
  }

  async #reveal() {
    const { reveal, chartTitle } = this.#ui;
    const session = this.#session;
    reveal.disabled = true;
    this.notify("Requesting your real location …");
    try {
      const gps = await this.#device.locate();
      if (session !== this.#session) {
        return;
      }
      this.#gps = gps;
      this.notify("");
      this.#update();
      this.#fitView();
      chartTitle.focus({ preventScroll: true });
    } catch (error) {
      this.notify(
        LOCATION_ERRORS[error.code] ?? "Your location is not available.",
      );
    } finally {
      reveal.disabled = false;
    }
  }

  /** Brings map and texts in line with the current state. */
  #update() {
    if (!this.#sighting) {
      return;
    }
    const [place] = this.#places;
    this.#map.setContent({
      sun: getSubsolarPoint(this.#sighting.date),
      circle: getCircleOfPosition(this.#sighting),
      fix: place ?? null,
      area: this.#area ?? null,
      gps: this.#gps,
      labels: PIN_LABELS,
    });

    const ui = this.#ui;
    const [label, title, hint] = this.#gps
      ? this.#describeComparison(place)
      : this.#describePosition(place);
    ui.chartLabel.textContent = label;
    ui.chartTitle.textContent = title;
    ui.chartHint.textContent = hint;
    ui.legendArea.hidden = !place;
    ui.reveal.hidden = this.#gps !== null;
    ui.revealNote.hidden = this.#gps !== null;
    ui.otherPlace.hidden = this.#places.length < 2 || this.#gps !== null;
  }

  #getUncertainty(place) {
    return getUncertainty(this.#sighting, place, MEASUREMENT_ERRORS);
  }

  /** Texts as label, title and hint. Line breaks in the hint are shown. */
  #describePosition(place) {
    if (!place) {
      return [
        "No exact position",
        "On this circle",
        this.#sighting.compass === null
          ? "Without a compass, the sun only gives the circle."
          : "Height and direction of the sun do not match. Please aim again.",
      ];
    }
    const count = this.#places.length;
    const city = findNearestCity(this.#cities, place);
    const position = formatPlace(place);
    const margin = `±\u00a0${formatDistance(this.#getUncertainty(place))}`;
    const details = [city?.country, city && position, margin];
    return [
      count > 1
        ? `One of ${count} matching places`
        : "Your calculated position",
      city ? `Near ${city.name}` : position,
      `${details.filter(Boolean).join(" · ")}\n${this.#describeSun(place)}`,
    ];
  }

  /** The measured values, so the result does not appear out of thin air. */
  #describeSun({ latitude, longitude }) {
    const sun = getSubsolarPoint(this.#sighting.date);
    const direction = getBearing(
      latitude,
      longitude,
      sun.latitude,
      sun.longitude,
    );
    const height = formatDegrees(this.#sighting.altitude);
    return `Sun ${height} high, direction ${formatDirection(direction)}`;
  }

  #describeComparison(place) {
    if (!place) {
      const distance = getDistanceToCircle(this.#sighting, this.#gps);
      return [
        "Calculated circle and real position",
        `${formatDistance(distance)} off the circle`,
        "That is how far you are from the calculated circle.",
      ];
    }
    const distance = getDistance(place, this.#gps);
    const city = findNearestCity(this.#cities, this.#gps);
    const verdict =
      distance <= this.#getUncertainty(place)
        ? "As close as expected without GPS."
        : "Farther than expected. Magnets or metal nearby?";
    return [
      "Calculated and real position",
      `${formatDistance(distance)} apart`,
      (city ? `You are near ${city.name}.\n` : "") + verdict,
    ];
  }
}

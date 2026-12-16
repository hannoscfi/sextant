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
import { MAX_COMPASS_ERROR } from "./compass.js";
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
  3: "No GPS signal yet. Try again, ideally outside.",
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

  /** iOS reported a disturbed compass when it was read. */
  get #isRough() {
    return (this.#sighting.compassError ?? 0) > MAX_COMPASS_ERROR;
  }

  /**
   * A disturbed compass makes its error larger than usual. iOS reports the
   * largest likely error, which is taken as two standard deviations.
   */
  get #errors() {
    const compass = this.#isRough
      ? this.#sighting.compassError / 2
      : MEASUREMENT_ERRORS.compass;
    return { ...MEASUREMENT_ERRORS, compass };
  }

  get #area() {
    const [place] = this.#places;
    return place && getUncertaintyArea(this.#sighting, place, this.#errors);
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
    reveal.setAttribute("aria-busy", "true");
    this.notify("Asking for your location …");
    try {
      const gps = await this.#device.locate();
      if (session !== this.#session) {
        return;
      }
      this.#gps = gps;
      // Of several matching places, the real location tells the right one.
      this.#places.sort(
        (a, b) => getDistance(a, gps) - getDistance(b, gps),
      );
      this.notify("");
      this.#update();
      this.#fitView();
      chartTitle.focus({ preventScroll: true });
    } catch (error) {
      this.notify(
        LOCATION_ERRORS[error.code] ??
          "Your location is not available. Try again outside.",
      );
    } finally {
      reveal.disabled = false;
      reveal.setAttribute("aria-busy", "false");
    }
  }

  /** Brings map and texts in line with the current state. */
  #update() {
    if (!this.#sighting) {
      return;
    }
    const [place, ...others] = this.#places;
    const gps = this.#gps;
    this.#map.setContent({
      sun: getSubsolarPoint(this.#sighting.date),
      circle: getCircleOfPosition(this.#sighting),
      fix: place ?? null,
      // Before the reveal, the other matching places are shown as well.
      others: gps ? [] : others,
      area: this.#area ?? null,
      gps,
      labels: PIN_LABELS,
      // The cities named in the texts are always shown on the map.
      cities: [place, gps]
        .filter(Boolean)
        .map((spot) => findNearestCity(this.#cities, spot))
        .filter(Boolean),
    });

    const ui = this.#ui;
    const [label, title, hint] = this.#gps
      ? this.#describeComparison(place)
      : this.#describePosition(place);
    ui.chartLabel.textContent = label;
    ui.chartTitle.textContent = title;
    ui.chartHint.textContent = hint;
    ui.legendArea.hidden = !place;
    ui.reveal.hidden = gps !== null;
    ui.revealNote.hidden = gps !== null;
    ui.otherPlace.hidden = others.length === 0 || gps !== null;

    // Aiming again is the main action once GPS has nothing more to add.
    const isContradictory = !place && this.#sighting.compass !== null;
    const isAimMain = gps !== null || this.#isRough || isContradictory;
    ui.chartButtons.classList.toggle("is-aim-first", isAimMain);
    ui.reveal.classList.toggle("button--quiet", isAimMain);
    ui.aimAgain.classList.toggle("button--quiet", !isAimMain);
  }

  #getUncertainty(place) {
    return getUncertainty(this.#sighting, place, this.#errors);
  }

  /** Texts as label, title and hint. Line breaks in the hint are shown. */
  #describePosition(place) {
    if (!place) {
      return [
        "No exact position",
        "On this circle",
        this.#sighting.compass === null
          ? "Without a compass, the sun only gives this circle."
          : "Height and direction of the sun do not fit. Please aim again.",
      ];
    }
    const count = this.#places.length;
    const city = findNearestCity(this.#cities, place);
    const position = formatPlace(place);
    const margin = `±\u00a0${formatDistance(this.#getUncertainty(place))}`;
    const details = [city?.country, city && position, margin];
    const rough = "The compass was disturbed. Aim again outside.";
    let label = "Your calculated position";
    if (this.#isRough) {
      label = "Rough position";
    } else if (count > 1) {
      label = `1 of ${count} matching places`;
    }
    return [
      label,
      city ? `Near ${city.name}` : position,
      `${details.filter(Boolean).join(" · ")}\n` +
        (this.#isRough ? rough : this.#describeSun(place)),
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
        : "Farther than expected. Was there metal nearby?";
    return [
      "Calculated and real position",
      `${formatDistance(distance)} apart`,
      (city ? `You are near ${city.name}.\n` : "") + verdict,
    ];
  }
}

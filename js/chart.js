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
  formatTime,
} from "./format.js";
import { MAX_COMPASS_ERROR } from "./compass.js";
import { getBearing, getDistance } from "./geo.js";
import { GlobeMap } from "./map.js";
import { getSubsolarPoint } from "./solar.js";
import { changeStep } from "./transition.js";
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

/**
 * The globe starts centred on the position and zooms in at once. The short
 * wait only lets the screen fade in, so the flight is seen from its start.
 */
const FLIGHT_DELAY_MS = 300;

export class Chart {
  #ui;
  #device;
  #map = null;
  #cities = [];
  #sighting = null;
  #places = [];
  #gps = null;
  /** Which of several matching places is shown, counted from 1. */
  #placeNumber = 1;
  /** The details card has a history entry that is still there. */
  #hasFactsEntry = false;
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
    ui.openFacts.addEventListener("click", () => this.#openFacts());
    // A tap next to the card closes it, as on most phones.
    ui.facts.addEventListener("click", (event) => {
      const box = ui.facts.getBoundingClientRect();
      const isOutside =
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom;
      if (isOutside) {
        ui.facts.close();
      }
    });
    // Like the guide, the card has its own history entry: swiping back closes
    // it instead of leaving the result. Every other way out removes the entry,
    // but only once, even if the browser reports the closing late.
    ui.facts.addEventListener("close", () => {
      if (this.#hasFactsEntry) {
        this.#hasFactsEntry = false;
        window.history.back();
      }
    });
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
    this.#placeNumber = 1;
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
    }, FLIGHT_DELAY_MS);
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
    this.closeFacts();
  }

  /** Closes the details card after its history entry is already gone. */
  closeFacts() {
    this.#hasFactsEntry = false;
    this.#ui.facts.close();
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
    const session = this.#session;
    changeStep(this.#ui.chartMessage, () => {
      if (session === this.#session) {
        this.#places.push(this.#places.shift());
        this.#placeNumber = (this.#placeNumber % this.#places.length) + 1;
        this.#update();
        this.#fitView();
      }
    });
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
      this.notify("");
      // The comparison is the next step, so the texts change like the steps.
      changeStep(this.#ui.chartMessage, () => {
        if (session !== this.#session) {
          return;
        }
        this.#gps = gps;
        // Of several matching places, the real location tells the right one.
        this.#places.sort(
          (a, b) => getDistance(a, gps) - getDistance(b, gps),
        );
        this.#update();
        this.#fitView();
      });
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

  /**
   * Texts as label, title and hint. Only what the user needs at a glance:
   * where, and how sure. The measured values are in the details.
   */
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
    let label = "Your calculated position";
    if (this.#isRough) {
      // How rough matters most here, so the margin stays on screen.
      const margin = formatDistance(this.#getUncertainty(place));
      label = `Rough position, ±\u00a0${margin}`;
    } else if (count > 1) {
      label = `${this.#placeNumber} of ${count} matching places`;
    }
    let hint = city ? position : "";
    if (this.#isRough) {
      hint = "Compass disturbed. Aim again outside.";
    }
    const title = city ? `Near ${city.name}, ${city.country}` : position;
    return [label, title, hint];
  }

  /** Direction from the place to the sun, or the compass without a place. */
  #getSunDirection(place) {
    if (!place) {
      return this.#sighting.compass;
    }
    const sun = getSubsolarPoint(this.#sighting.date);
    return getBearing(
      place.latitude,
      place.longitude,
      sun.latitude,
      sun.longitude,
    );
  }

  /** Everything measured and calculated, as term and value. */
  #getFacts() {
    const [place] = this.#places;
    const gps = this.#gps;
    const facts = [];
    // Coordinates first, each in its own row. They are only repeated where
    // the result does not show them.
    if (place && (gps || this.#isRough)) {
      facts.push(["Calculated position", formatPlace(place)]);
    }
    if (gps) {
      facts.push(["Real position (GPS)", formatPlace(gps)]);
    }
    if (place) {
      const margin = formatDistance(this.#getUncertainty(place));
      facts.push(["Margin of error", `±\u00a0${margin}`]);
    }
    facts.push(["Sun height", formatDegrees(this.#sighting.altitude)]);
    const direction = this.#getSunDirection(place);
    if (direction !== null) {
      // Without a place, only the compass is left, which points to magnetic
      // north, not to true north like the calculated direction.
      const term = place ? "Sun direction" : "Compass reading";
      facts.push([term, formatDirection(direction)]);
    }
    facts.push(["Measured at", formatTime(this.#sighting.date)]);
    return facts;
  }

  /** Shows the details as a card above the result. */
  #openFacts() {
    const items = this.#getFacts().map(([term, value]) => {
      const item = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = term;
      dd.textContent = value;
      item.append(dt, dd);
      item.classList.toggle("facts__wide", term.includes("position"));
      return item;
    });
    this.#ui.factsList.replaceChildren(...items);
    this.#ui.facts.showModal();
    window.history.pushState({ ...window.history.state, facts: true }, "");
    this.#hasFactsEntry = true;
  }

  #describeComparison(place) {
    if (!place) {
      const distance = getDistanceToCircle(this.#sighting, this.#gps);
      return [
        "Circle and real position",
        `${formatDistance(distance)} off the circle`,
        "",
      ];
    }
    const distance = getDistance(place, this.#gps);
    const verdict =
      distance <= this.#getUncertainty(place)
        ? "As close as expected without GPS."
        : "Farther than expected. Metal nearby?";
    return [
      "Calculated and real position",
      `${formatDistance(distance)} apart`,
      verdict,
    ];
  }
}

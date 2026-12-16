/**
 * Guide: explains the principle, the mathematics and the history.
 *
 * Two drawings can be changed with sliders. They start with the values of the
 * last sighting, so the user recognises the own measurement.
 */

import { explainSighting, getExample } from "./explanation.js";
import { getCircleOfPosition } from "./fix.js";
import {
  formatDegrees,
  formatDirection,
  formatDistance,
  formatPlace,
} from "./format.js";
import {
  getBearing,
  getDestination,
  KM_PER_DEGREE,
  wrapDegrees,
} from "./geo.js";
import { GlobeMap } from "./map.js";
import { getSubsolarPoint } from "./solar.js";
import { loadWorld } from "./world.js";

const DEG = Math.PI / 180;

/** Earth in the side view, in SVG units (see #sideView in index.html). */
const EARTH = { x: 105, y: 110, radius: 78 };
/** Radius of the arc that marks the height of the sun. */
const ANGLE_RADIUS = 40;

/** Point on the earth, seen from the side. The sun is on the right. */
function getSidePoint(angle, radius = EARTH.radius) {
  const x = EARTH.x + radius * Math.cos(angle * DEG);
  const y = EARTH.y - radius * Math.sin(angle * DEG);
  return `${x.toFixed(1)} ${y.toFixed(1)}`;
}

export class Guide {
  #ui;
  #getResult;
  #getNow;
  #globe = null;
  #subsolar = null;
  #date = null;

  /**
   * @param {Object<string, HTMLElement>} ui Elements by id
   * @param {() => ?{sighting: object, place: object}} getResult Last position
   * @param {() => Date} getNow
   */
  constructor(ui, getResult, getNow) {
    this.#ui = ui;
    this.#getResult = getResult;
    this.#getNow = getNow;
    ui.heightSlider.addEventListener("input", () => this.#update());
    ui.circleSlider.addEventListener("input", () => this.#update());
  }

  open() {
    const ui = this.#ui;
    const result = this.#getResult();
    const { sighting, place } = result ?? getExample();
    const steps = explainSighting(sighting, place);

    // The slider follows the own sighting, otherwise the sun of this moment.
    this.#date = result ? sighting.date : this.#getNow();
    this.#subsolar = getSubsolarPoint(this.#date);
    const { latitude, longitude } = steps.subsolar;
    ui.heightSlider.value = Math.round(steps.height);
    ui.circleSlider.value = Math.round(
      wrapDegrees(
        getBearing(latitude, longitude, place.latitude, place.longitude),
      ),
    );

    this.#describe(steps, sighting.date, place);
    ui.calculationTitle.textContent = result
      ? "Your last measurement"
      : "Example: Karlsruhe, 15 February, noon";
    ui.guide.showModal();
    ui.guide.scrollTop = 0;
    this.#prepareGlobe();
    this.#update();
  }

  /** The globe is only created when needed, because it loads the map. */
  async #prepareGlobe() {
    if (!this.#globe) {
      this.#globe = new GlobeMap(this.#ui.circleView);
      try {
        this.#globe.setWorld(await loadWorld());
      } catch {
        // Without land the circle is still visible. Next time it tries again.
        this.#globe = null;
      }
    }
  }

  /** Fills the numbers of one sighting into the steps of the calculation. */
  #describe(steps, date, place) {
    const ui = this.#ui;
    const height = formatDegrees(steps.height);
    const distance = formatDegrees(steps.distance);
    const time = date.toLocaleString("en-GB", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
    ui.stepDistance.textContent =
      `90° − ${height} = ${distance} ≈ ${formatDistance(steps.kilometers)}`;
    ui.stepCentre.textContent = `${time} UTC → ${formatPlace(steps.subsolar)}`;
    const sign = steps.declination < 0 ? "−" : "+";
    const declination = formatDegrees(Math.abs(steps.declination));
    ui.stepDirection.textContent =
      `${formatDegrees(steps.compass)} ${sign} ${declination}` +
      ` = ${formatDegrees(steps.direction)}`;
    ui.stepPlace.textContent = formatPlace(place);
    ui.heightEffect.textContent = formatDistance(KM_PER_DEGREE);
    ui.compassEffect.textContent = formatDistance(steps.compassEffect);
  }

  /** Brings both drawings and their texts in line with the sliders. */
  #update() {
    const ui = this.#ui;
    const height = Number(ui.heightSlider.value);
    const distance = 90 - height;
    ui.heightValue.textContent = `${height}°`;
    ui.heightSlider.ariaValueText = ui.heightValue.textContent;
    ui.distanceText.textContent = formatDistance(distance * KM_PER_DEGREE);
    this.#drawSideView(height);

    const bearing = Number(ui.circleSlider.value);
    const observer = getDestination(this.#subsolar, bearing, distance);
    const direction = getBearing(
      observer.latitude,
      observer.longitude,
      this.#subsolar.latitude,
      this.#subsolar.longitude,
    );
    ui.directionValue.textContent = `Sun: ${formatDirection(direction)}`;
    // Without this, screen readers would read the bearing of the slider.
    ui.circleSlider.ariaValueText = ui.directionValue.textContent;
    this.#globe?.showGlobe(this.#subsolar);
    this.#globe?.setContent({
      sun: this.#subsolar,
      circle: getCircleOfPosition({ date: this.#date, altitude: height }),
      fix: observer,
      area: null,
      gps: null,
      labels: { fix: "You" },
    });
  }

  /**
   * Moves the observer over the earth. Its own axes are turned with it, so
   * the horizon is always the local x axis and the sun stands above it.
   */
  #drawSideView(height) {
    const ui = this.#ui;
    const distance = 90 - height;
    const { radius } = EARTH;
    const [x, y] = [Math.cos(height * DEG), -Math.sin(height * DEG)].map(
      (value) => (value * ANGLE_RADIUS).toFixed(1),
    );
    ui.sideObserver.setAttribute(
      "transform",
      `translate(${getSidePoint(distance)}) rotate(${height})`,
    );
    ui.sideAngle.setAttribute(
      "d",
      `M0 0H${ANGLE_RADIUS}A${ANGLE_RADIUS} ${ANGLE_RADIUS} 0 0 0 ${x} ${y}Z`,
    );
    ui.sideDistance.setAttribute(
      "d",
      `M${getSidePoint(0)}A${radius} ${radius} 0 0 0 ${getSidePoint(distance)}`,
    );
    ui.sideCircle.setAttribute(
      "d",
      `M${getSidePoint(distance)}L${getSidePoint(-distance)}`,
    );
    ui.sideRay.setAttribute("d", `M${getSidePoint(distance)}H300`);
  }
}

/**
 * Degree scale: a wheel at the right edge that turns as the phone tilts.
 * As on a real sextant, the angle is read at a fixed index mark. It looks
 * like the zoom dial of the iOS camera: a dark translucent band with white
 * marks and a yellow index.
 */

import { readColors } from "./colors.js";

/** Distance between two degree marks along the wheel in CSS pixels. */
const PIXELS_PER_DEGREE = 11;
const BAND_WIDTH = 52;
/** Space to the left of the wheel for the index mark. */
const MARKER_WIDTH = 16;

/** Colour roles of the instrument, --color-... in css/style.css. */
const COLOR_ROLES = ["instrument", "pointer", "outline", "dim"];
/** Opacity of the thin white edges of the band. */
const EDGE_ALPHA = 0.35;

export class AltitudeScale {
  #canvas;
  #context;
  #colors;
  #width = 0;
  #height = 0;

  /** @param {HTMLCanvasElement} canvas Its size is set in CSS */
  constructor(canvas) {
    this.#canvas = canvas;
    this.#context = canvas.getContext("2d");
    // Instrument colours are the same in light and dark mode, because the
    // camera image behind them does not change either.
    this.#colors = readColors(canvas, "color", COLOR_ROLES);
    new ResizeObserver(() => this.#resize()).observe(canvas);
    this.#resize();
  }

  /** Matches the pixel density of the screen, otherwise it looks blurred. */
  #resize() {
    const ratio = window.devicePixelRatio || 1;
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** @param {number} altitude Angle in degrees shown at the index mark */
  draw(altitude) {
    if (this.#height === 0) {
      return;
    }
    const context = this.#context;
    const radius = this.#height * 0.75;

    context.clearRect(0, 0, this.#width, this.#height);
    context.save();
    // Move the origin to the wheel centre, which lies beyond the right edge.
    context.translate(MARKER_WIDTH + radius, this.#height / 2);
    this.#drawBand(radius);
    this.#drawDegrees(radius, altitude);
    this.#drawMarker(radius);
    context.restore();
  }

  /** Dark enough for white marks on a bright sky, the image shows through. */
  #drawBand(radius) {
    const context = this.#context;
    const inner = radius - BAND_WIDTH;
    context.beginPath();
    context.arc(0, 0, radius, 0, 2 * Math.PI);
    context.arc(0, 0, inner, 0, 2 * Math.PI, true);
    context.fillStyle = this.#colors.dim;
    context.fill();
    context.globalAlpha = EDGE_ALPHA;
    context.strokeStyle = this.#colors.instrument;
    context.lineWidth = 1;
    context.stroke();
    context.globalAlpha = 1;
  }

  #drawDegrees(radius, altitude) {
    const context = this.#context;
    const visible = Math.ceil(this.#height / PIXELS_PER_DEGREE);
    const first = Math.max(-90, Math.floor(altitude - visible / 2));
    const last = Math.min(90, Math.ceil(altitude + visible / 2));

    context.strokeStyle = this.#colors.instrument;
    context.fillStyle = this.#colors.instrument;
    context.font = "600 14px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";

    for (let degree = first; degree <= last; degree += 1) {
      const isMajor = degree % 5 === 0;
      context.save();
      // After this rotation the negative x axis points at the degree mark.
      context.rotate(((degree - altitude) * PIXELS_PER_DEGREE) / radius);
      context.beginPath();
      context.moveTo(-radius + 2, 0);
      context.lineTo(-radius + (isMajor ? 18 : 10), 0);
      context.lineWidth = isMajor ? 2 : 1;
      context.stroke();
      if (isMajor) {
        context.fillText(`${degree}°`, -radius + 34, 0);
      }
      context.restore();
    }
  }

  #drawMarker(radius) {
    const context = this.#context;
    context.beginPath();
    context.moveTo(-radius, 0);
    context.lineTo(-radius + 18, 0);
    context.strokeStyle = this.#colors.pointer;
    context.lineWidth = 2.5;
    context.stroke();

    context.beginPath();
    context.moveTo(-radius + 2, 0);
    context.lineTo(-radius - 13, -8);
    context.lineTo(-radius - 13, 8);
    context.closePath();
    context.fillStyle = this.#colors.pointer;
    context.fill();
    context.strokeStyle = this.#colors.outline;
    context.lineWidth = 1.5;
    context.stroke();
  }
}

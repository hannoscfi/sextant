/**
 * Messingskala: ein Rad am rechten Rand, das sich mit der Neigung dreht.
 * Wie beim echten Sextanten liest man den Winkel an einer festen Marke ab.
 */

/** Abstand zweier Gradstriche entlang des Rads in CSS-Pixeln. */
const PIXELS_PER_DEGREE = 11;
const BAND_WIDTH = 52;
/** Platz links vom Rad für die Ablesemarke. */
const MARKER_WIDTH = 16;

const COLORS = {
  brassDark: "#8a6224",
  brass: "#c89a48",
  brassLight: "#f0d28e",
  engraving: "#2a1b05",
  marker: "#fff8e6",
  index: "#9c1f14",
};

export class AltitudeScale {
  #canvas;
  #context;
  #width = 0;
  #height = 0;

  /** @param {HTMLCanvasElement} canvas Größe wird per CSS festgelegt */
  constructor(canvas) {
    this.#canvas = canvas;
    this.#context = canvas.getContext("2d");
    new ResizeObserver(() => this.#resize()).observe(canvas);
    this.#resize();
  }

  /** Passt die Auflösung an die Pixeldichte an, sonst wirkt die Skala unscharf. */
  #resize() {
    const ratio = window.devicePixelRatio || 1;
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** @param {number} altitude Höhenwinkel in Grad, der an der Marke steht */
  draw(altitude) {
    if (this.#height === 0) {
      return;
    }
    const context = this.#context;
    const radius = this.#height * 0.75;

    context.clearRect(0, 0, this.#width, this.#height);
    context.save();
    // Nullpunkt in die Radmitte legen, die rechts außerhalb des Bilds liegt.
    context.translate(MARKER_WIDTH + radius, this.#height / 2);
    this.#drawBand(radius);
    this.#drawDegrees(radius, altitude);
    this.#drawMarker(radius);
    context.restore();
  }

  #drawBand(radius) {
    const context = this.#context;
    const inner = radius - BAND_WIDTH;
    const brass = context.createRadialGradient(0, 0, inner, 0, 0, radius);
    brass.addColorStop(0, COLORS.brassDark);
    brass.addColorStop(0.12, COLORS.brass);
    brass.addColorStop(0.55, COLORS.brassLight);
    brass.addColorStop(0.92, COLORS.brass);
    brass.addColorStop(1, COLORS.brassDark);

    context.beginPath();
    context.arc(0, 0, radius, 0, 2 * Math.PI);
    context.arc(0, 0, inner, 0, 2 * Math.PI, true);
    context.fillStyle = brass;
    context.fill();
    context.strokeStyle = COLORS.engraving;
    context.lineWidth = 1.5;
    context.stroke();
  }

  #drawDegrees(radius, altitude) {
    const context = this.#context;
    const visible = Math.ceil(this.#height / PIXELS_PER_DEGREE);
    const first = Math.max(-90, Math.floor(altitude - visible / 2));
    const last = Math.min(90, Math.ceil(altitude + visible / 2));

    context.strokeStyle = COLORS.engraving;
    context.fillStyle = COLORS.engraving;
    context.font = "bold 14px Georgia, serif";
    context.textAlign = "center";
    context.textBaseline = "middle";

    for (let degree = first; degree <= last; degree += 1) {
      const isMajor = degree % 5 === 0;
      context.save();
      // Nach dieser Drehung zeigt die negative x-Achse auf den Gradstrich.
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
    context.strokeStyle = COLORS.index;
    context.lineWidth = 2.5;
    context.stroke();

    context.beginPath();
    context.moveTo(-radius + 2, 0);
    context.lineTo(-radius - 13, -8);
    context.lineTo(-radius - 13, 8);
    context.closePath();
    context.fillStyle = COLORS.marker;
    context.fill();
    context.strokeStyle = COLORS.engraving;
    context.lineWidth = 1.5;
    context.stroke();
  }
}

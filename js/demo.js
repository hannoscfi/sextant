/**
 * Demo-Modus (Aufruf mit ?demo): ersetzt Lagesensor, Kamera und Standort durch
 * Simulationen. So lässt sich die Oberfläche am Laptop und bei Nacht testen.
 */

import { AttitudeSensor } from "./attitude.js";
import { getSubsolarPoint, getSunAltitude } from "./solar.js";

const SENSOR_INTERVAL_MS = 16;
const FRAME_INTERVAL_MS = 40;

/** Konstanter Fehler des simulierten Sensors in Grad. */
const SENSOR_OFFSET = 0.3;

const VIEW = { width: 720, height: 960, pixelsPerDegree: 15 };

/**
 * Ein Ort auf der Breite von Karlsruhe, an dem gerade später Vormittag ist.
 * Dort steht die Sonne zu jeder Tageszeit des Betrachters am Himmel.
 */
function getDemoPosition() {
  return {
    latitude: 49.01,
    longitude: getSubsolarPoint(new Date()).longitude - 10,
  };
}

/** Langsames Schwanken der Hand in Grad, für zwei Achsen phasenversetzt. */
function getHandSway(time, phase = 0) {
  const seconds = time / 1000;
  return (
    0.25 * Math.sin(seconds * 0.9 + phase) +
    0.1 * Math.sin(seconds * 2.7 + 2 * phase)
  );
}

/** Liefert den Sonnenstand plus Sensorfehler, Schwanken und Rauschen. */
export class DemoAttitudeSensor extends AttitudeSensor {
  async start() {
    setInterval(() => {
      const { latitude, longitude } = getDemoPosition();
      const noise = (Math.random() - 0.5) * 0.1;
      this.addSample(
        getSunAltitude(new Date(), latitude, longitude) +
          SENSOR_OFFSET +
          getHandSway(performance.now()) +
          noise,
      );
    }, SENSOR_INTERVAL_MS);
  }
}

function drawSky(context) {
  const { width, height, pixelsPerDegree } = VIEW;
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#2f6ea5");
  sky.addColorStop(1, "#b9d3e2");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  // Schwenkt die Kamera nach oben, wandert die Sonne im Bild nach unten.
  const now = performance.now();
  const x = width / 2 + getHandSway(now, 1.5) * pixelsPerDegree;
  const y = height / 2 + getHandSway(now) * pixelsPerDegree;

  const glow = context.createRadialGradient(x, y, 0, x, y, 220);
  glow.addColorStop(0, "rgb(255 255 255 / 100%)");
  glow.addColorStop(0.06, "rgb(255 250 225 / 95%)");
  glow.addColorStop(0.2, "rgb(255 236 180 / 40%)");
  glow.addColorStop(1, "rgb(255 236 180 / 0%)");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

/** Zeigt einen gezeichneten Himmel statt des Kamerabilds. */
export async function startDemoCamera(video) {
  const canvas = document.createElement("canvas");
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  const context = canvas.getContext("2d");

  drawSky(context);
  setInterval(() => drawSky(context), FRAME_INTERVAL_MS);
  video.srcObject = canvas.captureStream();
  await video.play();
}

export async function locateDemo() {
  return getDemoPosition();
}

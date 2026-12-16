/**
 * Lagesensor: In welchem Winkel über dem Horizont blickt die Rückkamera?
 */

const DEG = Math.PI / 180;

/** So weit reicht der Puffer zurück, aus dem gemessen wird. */
const BUFFER_MS = 5000;

/**
 * Höhenwinkel der Rückkamera aus den Winkeln eines deviceorientation-Events.
 *
 * Die Kamera blickt entlang der negativen z-Achse des Geräts. Dreht man diese
 * Achse mit beta und gamma ins Weltkoordinatensystem, hat sie die senkrechte
 * Komponente -cos(beta) * cos(gamma). Der Kompasswinkel alpha fällt dabei weg,
 * die Messung ist also unabhängig von Magnetfeldstörungen.
 *
 * @param {number} beta Neigung vor/zurück in Grad
 * @param {number} gamma Neigung links/rechts in Grad
 * @returns {number} Grad über (positiv) oder unter (negativ) dem Horizont
 */
export function getCameraAltitude(beta, gamma) {
  const vertical = -Math.cos(beta * DEG) * Math.cos(gamma * DEG);
  return Math.asin(Math.min(1, Math.max(-1, vertical))) / DEG;
}

/** Sammelt Höhenwinkel in einem gleitenden Zeitfenster. */
export class AttitudeSensor {
  #samples = [];

  /**
   * Fragt bei Bedarf die Berechtigung an und startet die Aufzeichnung.
   * Muss direkt aus einem Tap aufgerufen werden, sonst lehnt iOS ab.
   */
  async start() {
    if (!("DeviceOrientationEvent" in window)) {
      throw new Error("Dieser Browser unterstützt keinen Lagesensor.");
    }
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const answer = await DeviceOrientationEvent.requestPermission();
      if (answer !== "granted") {
        // iOS merkt sich die Ablehnung und fragt erst nach einem Neustart erneut.
        throw new Error(
          "Der Zugriff auf den Lagesensor wurde abgelehnt. " +
            "Beende den Browser ganz und öffne die Seite neu.",
        );
      }
    }
    window.addEventListener("deviceorientation", this.#record);
  }

  #record = (event) => {
    // Geräte ohne Sensor (z. B. Laptops) liefern ein Event mit null-Werten.
    if (event.beta === null || event.gamma === null) {
      return;
    }
    this.addSample(getCameraAltitude(event.beta, event.gamma));
  };

  /** Nimmt einen Höhenwinkel auf und verwirft Werte außerhalb des Puffers. */
  addSample(altitude) {
    const time = performance.now();
    this.#samples.push({ time, altitude });
    while (this.#samples[0].time < time - BUFFER_MS) {
      this.#samples.shift();
    }
  }

  /** Alle Messwerte seit dem Zeitpunkt `since` (aus performance.now()). */
  getSamplesSince(since) {
    return this.#samples.filter((sample) => sample.time >= since);
  }
}

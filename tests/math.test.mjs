/**
 * Prüft die Berechnungen gegen Referenzwerte.
 * Start im Projektordner: node --test tests/
 */
import assert from "node:assert/strict";
import test from "node:test";

import { getCameraAltitude } from "../js/attitude.js";
import { getRefraction, getSubsolarPoint, getSunAltitude } from "../js/solar.js";
import { mean, standardDeviation } from "../js/statistics.js";

const near = (actual, expected, tolerance) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} weicht um mehr als ${tolerance} von ${expected} ab`,
  );

test("Deklination entspricht Meeus, Beispiel 25.a (13.10.1992)", () => {
  const point = getSubsolarPoint(new Date("1992-10-13T00:00:00Z"));
  near(point.latitude, -7.785, 0.01);
});

test("Subsolare Länge entspricht der Zeitgleichung (Meeus, Beispiel 28.a)", () => {
  // Zeitgleichung +13 min 42,6 s: Die Sonne ist um 0 Uhr UT 3,427° weiter westlich.
  const point = getSubsolarPoint(new Date("1992-10-13T00:00:00Z"));
  near(point.longitude, 180 - 3.427, 0.02);
});

test("Höchststand in Karlsruhe an den Sonnenwenden", () => {
  const highest = (day) => {
    let best = -90;
    for (let minute = 0; minute < 1440; minute += 1) {
      const date = new Date(Date.parse(`${day}T00:00:00Z`) + minute * 60000);
      best = Math.max(best, getSunAltitude(date, 49.01, 8.4));
    }
    return best;
  };
  // Geometrisch 90° - Breite ± 23,44°, dazu die Lichtbrechung.
  near(highest("2026-12-21"), 17.55 + 0.05, 0.03);
  near(highest("2026-06-21"), 64.43 + 0.01, 0.03);
});

test("Lichtbrechung beträgt am Horizont etwa ein halbes Grad", () => {
  near(getRefraction(0), 0.48, 0.02);
  near(getRefraction(90), 0, 0.001);
});

test("Höhenwinkel der Kamera in bekannten Haltungen", () => {
  near(getCameraAltitude(90, 0), 0, 1e-9); // aufrecht: Blick zum Horizont
  near(getCameraAltitude(120, 0), 30, 1e-9); // nach hinten gekippt
  near(getCameraAltitude(60, 0), -30, 1e-9); // nach vorn gekippt
  near(getCameraAltitude(0, 0), -90, 1e-9); // flach auf dem Tisch
  near(getCameraAltitude(180, 0), 90, 1e-9); // Display nach unten
  near(getCameraAltitude(0, 90), 0, 1e-9); // Querformat, aufrecht
});

test("Mittelwert und Standardabweichung", () => {
  near(mean([1, 2, 3]), 2, 1e-9);
  near(standardDeviation([1, 2, 3]), 1, 1e-9);
  assert.equal(standardDeviation([5]), 0);
});

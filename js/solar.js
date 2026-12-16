/**
 * Sonnenstand: Wo steht die Sonne zu einem bestimmten Zeitpunkt?
 *
 * Verwendet die Näherungsformeln aus Jean Meeus, "Astronomical Algorithms"
 * (Kapitel 25). Ihr Fehler liegt bei etwa 0,01° und damit weit unter dem,
 * was ein Handysensor auflösen kann.
 *
 * Alle Winkel an den Modulgrenzen sind in Grad angegeben.
 */

const DEG = Math.PI / 180;

/** Bogenlänge eines Grads auf der Erdoberfläche in Kilometern. */
export const KM_PER_DEGREE = 111.2;

const sin = (degrees) => Math.sin(degrees * DEG);
const cos = (degrees) => Math.cos(degrees * DEG);
const tan = (degrees) => Math.tan(degrees * DEG);

/** Bringt einen Winkel in den Bereich [-180, 180). */
function wrapLongitude(degrees) {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/**
 * Berechnet den Subsolarpunkt, also den Ort, an dem die Sonne gerade
 * senkrecht am Himmel steht. Er ist der Mittelpunkt aller Standlinien.
 *
 * @param {Date} date Zeitpunkt der Messung
 * @returns {{latitude: number, longitude: number}}
 */
export function getSubsolarPoint(date) {
  const julianDay = date.getTime() / 86400000 + 2440587.5;
  const daysSince2000 = julianDay - 2451545;
  const t = daysSince2000 / 36525;

  const meanLongitude = 280.46646 + t * (36000.76983 + 0.0003032 * t);
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);

  // Die Erdbahn ist eine Ellipse: Korrektur gegenüber einer Kreisbahn.
  const equationOfCenter =
    sin(meanAnomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    sin(2 * meanAnomaly) * (0.019993 - 0.000101 * t) +
    sin(3 * meanAnomaly) * 0.000289;

  // Korrektur für Nutation und Aberration.
  const moonNode = 125.04 - 1934.136 * t;
  const eclipticLongitude =
    meanLongitude + equationOfCenter - 0.00569 - 0.00478 * sin(moonNode);
  const obliquity = 23.439291 - 0.0130042 * t + 0.00256 * cos(moonNode);

  const declination =
    Math.asin(sin(obliquity) * sin(eclipticLongitude)) / DEG;
  const rightAscension =
    Math.atan2(
      cos(obliquity) * sin(eclipticLongitude),
      cos(eclipticLongitude),
    ) / DEG;

  const siderealTime = 280.46061837 + 360.98564736629 * daysSince2000;

  return {
    latitude: declination,
    longitude: wrapLongitude(rightAscension - siderealTime),
  };
}

/**
 * Lichtbrechung in der Atmosphäre (Formel von Sæmundsson). Sie hebt die Sonne
 * scheinbar an, am Horizont um etwa ein halbes Grad.
 *
 * @param {number} altitude Geometrische Höhe in Grad
 * @returns {number} Anhebung in Grad
 */
export function getRefraction(altitude) {
  if (altitude < -1) {
    return 0;
  }
  return 1.02 / tan(altitude + 10.3 / (altitude + 5.11)) / 60;
}

/**
 * Berechnet, in welcher Höhe über dem Horizont die Sonne an einem Ort
 * zu sehen ist (einschließlich Lichtbrechung).
 *
 * @param {Date} date Zeitpunkt
 * @param {number} latitude Geografische Breite, Norden positiv
 * @param {number} longitude Geografische Länge, Osten positiv
 * @returns {number} Höhenwinkel in Grad, negativ unter dem Horizont
 */
export function getSunAltitude(date, latitude, longitude) {
  const subsolar = getSubsolarPoint(date);
  const sinAltitude =
    sin(latitude) * sin(subsolar.latitude) +
    cos(latitude) *
      cos(subsolar.latitude) *
      cos(longitude - subsolar.longitude);
  const altitude = Math.asin(Math.min(1, Math.max(-1, sinAltitude))) / DEG;

  return altitude + getRefraction(altitude);
}

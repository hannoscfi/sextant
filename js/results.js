/**
 * Evaluation of the accuracy test: errors of altitude and direction, summary
 * and report.
 */

import {
  formatDegrees,
  formatDirection,
  formatNumber,
  formatSigned,
} from "./format.js";
import { wrapDegrees } from "./geo.js";
import { mean, standardDeviation } from "./statistics.js";

/**
 * One measurement. Errors are null if there is nothing to compare with.
 * @typedef {object} Measurement
 * @property {number} altitude Measured altitude
 * @property {number} jitter Standard deviation of the altitude
 * @property {?number} altitudeError
 * @property {?number} direction Direction from the flat compass reading
 * @property {?number} flatError Its error against the sun
 * @property {?number} flatJitter Spread of the flat compass reading
 * @property {?number} directError Error of the compass read while aiming
 * @property {boolean} isReversed Compass pointed backwards while aiming
 * @property {?number} compassAccuracy Accuracy as reported by iOS
 * @property {number} rate Sensor rate in Hz
 */

/**
 * Error of a compass value read while aiming. The compass refers to the top
 * edge of the phone, which tilts backwards when the camera looks up. The value
 * may therefore be off by 180°, which is easy to correct and not an error.
 */
export function getDirectError(compass, sunDirection) {
  const error = wrapDegrees(compass - sunDirection);
  const isReversed = Math.abs(error) > 90;
  return { error: isReversed ? wrapDegrees(error + 180) : error, isReversed };
}

/** "Mean ± spread" of one kind of error, over all measurements with a value. */
function summarize(measurements, key) {
  const errors = measurements
    .map((measurement) => measurement[key])
    .filter((error) => error !== null);
  if (errors.length === 0) {
    return "–";
  }
  const spread = standardDeviation(errors);
  return errors.length === 1
    ? formatSigned(errors[0])
    : `${formatSigned(mean(errors))} ± ${formatDegrees(spread)}`;
}

/** Shows the latest measurement below the viewfinder. */
export function showLatest(ui, measurement) {
  const { altitude, altitudeError, direction, flatError } = measurement;
  ui.altitude.textContent = formatDegrees(altitude);
  ui.altitudeError.textContent =
    altitudeError === null
      ? "altitude"
      : `error ${formatSigned(altitudeError)}`;
  ui.directionResult.hidden = direction === null;
  if (direction !== null) {
    ui.direction.textContent = formatDirection(direction);
    ui.directionError.textContent =
      flatError === null ? "direction" : `error ${formatSigned(flatError)}`;
  }
  ui.result.hidden = false;
}

/** Fills the dialog with the summary and the list of all measurements. */
export function showSummary(ui, measurements) {
  ui.altitudeSummary.textContent = summarize(measurements, "altitudeError");
  ui.flatSummary.textContent = summarize(measurements, "flatError");
  ui.directSummary.textContent = summarize(measurements, "directError");
  ui.rate.textContent = `${formatNumber(measurements.at(-1).rate, 0)} Hz`;

  const items = measurements.map((measurement) => {
    const item = document.createElement("li");
    item.textContent = [
      ["altitude", measurement.altitudeError],
      ["flat first", measurement.flatError],
      ["while aiming", measurement.directError],
    ]
      .filter(([, error]) => error !== null)
      .map(([label, error]) => `${label} ${formatSigned(error)}`)
      .join(", ");
    item.textContent ||= `${formatDegrees(measurement.altitude)}, not compared`;
    return item;
  });
  ui.list.replaceChildren(...items);
}

/**
 * Plain text for sharing. It leaves out time, location and the measured
 * direction, because together with the altitude they reveal the location.
 */
export function createReport(measurements) {
  const format = (value) => (value === null ? "-" : value.toFixed(2));
  const lines = measurements.map((measurement, index) =>
    [
      `${index + 1}. altitude ${format(measurement.altitude)}`,
      `error ${format(measurement.altitudeError)}`,
      `jitter ${format(measurement.jitter)}`,
      `| flat first: error ${format(measurement.flatError)}`,
      `jitter ${format(measurement.flatJitter)}`,
      `| while aiming: error ${format(measurement.directError)}` +
        (measurement.isReversed ? " (reversed)" : ""),
      `| iOS accuracy ${format(measurement.compassAccuracy)}`,
    ].join(", ").replaceAll(", |", " |"),
  );
  return [
    "Sextant accuracy test (degrees, direction errors against true north)",
    `Sensor rate: ${measurements.at(-1).rate.toFixed(0)} Hz`,
    ...lines,
  ].join("\n");
}

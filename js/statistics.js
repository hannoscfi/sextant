/**
 * Kennzahlen für Messreihen (Zeitfenster von Sensorwerten, Fehlerlisten).
 */

/** Arithmetisches Mittel. Liefert NaN für eine leere Liste. */
export function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Standardabweichung der Stichprobe. Bei weniger als zwei Werten 0. */
export function standardDeviation(values) {
  if (values.length < 2) {
    return 0;
  }
  const average = mean(values);
  const squares = values.map((value) => (value - average) ** 2);
  return Math.sqrt(
    squares.reduce((sum, value) => sum + value, 0) / (values.length - 1),
  );
}

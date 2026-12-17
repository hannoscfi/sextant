/**
 * Colour roles for canvas drawings.
 *
 * Canvas cannot use CSS variables, so drawings read the roles defined in
 * css/style.css. The roles use light-dark(), which only CSS resolves:
 * reading the variable itself would return the text "light-dark(...)". So
 * each role is set as the colour of the element and read back as computed
 * value, a plain rgb() for the mode the element is shown in.
 */

/**
 * @param {HTMLElement} element Element whose light or dark mode counts
 * @param {string} prefix Group of the roles, e.g. "map" for --map-sea
 * @param {string[]} names Roles without prefix
 * @returns {Object<string, string>} Colour by role
 */
export function readColors(element, prefix, names) {
  const colors = {};
  for (const name of names) {
    element.style.color = `var(--${prefix}-${name})`;
    colors[name] = getComputedStyle(element).color;
  }
  element.style.removeProperty("color");
  return colors;
}

/** Calls back when the system switches between light and dark mode. */
export function onColorSchemeChange(callback) {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", callback);
}

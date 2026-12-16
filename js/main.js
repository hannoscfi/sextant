/**
 * Entry point: connects start screen, viewfinder and chart.
 *
 * Address parameters: ?demo simulates the phone (?demo=start begins at once),
 * ?test opens the accuracy test. Both can be combined.
 *
 * Every screen has its own history entry, so the back button and the swipe
 * from the edge of the phone lead to the previous screen, not out of the app.
 */

import { AccuracyTest } from "./accuracy-test.js";
import { Chart } from "./chart.js";
import { createDemoDevice } from "./demo.js";
import { createDevice } from "./device.js";
import { Finder } from "./finder.js";
import { Guide } from "./guide.js";

/** Limits for usable sightings, in degrees (F-14 in docs/REQUIREMENTS.md). */
const MAX_JITTER = 0.5;
const MIN_ALTITUDE = 5;
const MAX_ALTITUDE = 85;

const ui = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((node) => [node.id, node]),
);
const parameters = new URLSearchParams(window.location.search);
const isDemo = parameters.has("demo");
const isTest = parameters.has("test");

/** Laptops have no motion sensors, but a mouse as main input. */
const isLaptop = window.matchMedia(
  "(hover: hover) and (pointer: fine)",
).matches;

const device = isDemo ? createDemoDevice() : createDevice();
const finder = new Finder(ui, device, handleReading);
const chart = new Chart(ui, device);
const guide = new Guide(ui, () => chart.result, device.getNow);
const accuracyTest = isTest ? new AccuracyTest(ui, device) : null;

/** Screen that is visible: "intro", "finder" or "chart". */
let current = "intro";

/** Explains why a reading cannot be used, or returns null if it can. */
function getRejection({ altitude, jitter }) {
  if (jitter > MAX_JITTER) {
    return "Too shaky. Use both hands and try again.";
  }
  if (altitude < MIN_ALTITUDE) {
    return "Below 5°. Aim at the sun, or wait until it is higher.";
  }
  return altitude > MAX_ALTITUDE
    ? "The sun is too high right now. Try again in an hour."
    : null;
}

/** Shows a screen. The viewfinder needs finder.start() first. */
function show(screen) {
  const previous = current;
  current = screen;
  ui.intro.hidden = screen !== "intro";
  if (screen === "finder") {
    finder.open();
    ui.status.focus({ preventScroll: true });
  } else if (previous === "finder") {
    finder.close();
  }
  if (screen === "chart") {
    chart.show();
  } else {
    chart.hide();
  }
}

function handleReading(reading) {
  if (accuracyTest) {
    accuracyTest.add(reading);
    finder.prepare();
    return;
  }
  const rejection = getRejection(reading);
  if (rejection) {
    finder.retry(rejection);
    return;
  }
  // The viewfinder leaves no history entry behind: going back from the result
  // should not start the camera again.
  const isAnotherAttempt = chart.hasSighting;
  chart.open(reading);
  show("chart");
  if (isAnotherAttempt && window.history.state?.from === "chart") {
    window.history.back();
  } else {
    window.history.replaceState({ screen: "chart" }, "");
  }
}

/** Makes the demo the main action where the sensors cannot work. */
function preferDemo() {
  if (!isDemo) {
    ui.start.before(ui.demoLink);
    ui.demoLink.className = "button";
    ui.demoLink.textContent = "Start the demo";
    ui.start.className = "link";
    ui.start.textContent = "Try it on this device";
  }
}

async function start() {
  ui.start.disabled = true;
  ui.introStatus.classList.remove("is-error");
  try {
    // First of all, because iOS only allows this request right after a tap.
    await finder.requestSensor();
    ui.introStatus.textContent = "Starting the camera …";
    const notice = accuracyTest ? await accuracyTest.locate() : null;
    await finder.start();
    window.history.pushState({ screen: "finder", from: "intro" }, "");
    show("finder");
    finder.warn(notice);
    if (!accuracyTest) {
      chart.preload();
    }
    ui.introStatus.textContent = introText;
  } catch (error) {
    finder.close();
    ui.introStatus.textContent = error.message;
    ui.introStatus.classList.add("is-error");
    preferDemo();
  }
  ui.start.disabled = false;
}

async function aimAgain() {
  ui.aimAgain.disabled = true;
  try {
    await finder.start();
    window.history.pushState({ screen: "finder", from: "chart" }, "");
    show("finder");
  } catch (error) {
    chart.notify(error.message);
  }
  ui.aimAgain.disabled = false;
}

/** The address bar, a swipe or a back button has changed the history entry. */
async function handleHistory({ state }) {
  if (!state?.guide) {
    ui.guide.close();
  } else if (!ui.guide.open) {
    guide.open();
  }
  let screen = state?.screen ?? "intro";
  if (screen === "chart" && !chart.hasSighting) {
    screen = "intro";
  }
  if (screen === current) {
    return;
  }
  if (screen === "finder") {
    try {
      await finder.start();
    } catch {
      window.history.back();
      return;
    }
    // Starting the camera takes a moment, the user may have moved on.
    if (window.history.state?.screen !== screen) {
      finder.close();
      return;
    }
  }
  show(screen);
}

for (const node of document.querySelectorAll("[data-demo-only]")) {
  node.hidden = !isDemo;
}
for (const node of document.querySelectorAll("[data-test-only]")) {
  node.hidden = !isTest;
}
for (const node of document.querySelectorAll("[data-app-only]")) {
  node.hidden = isTest;
}
for (const node of document.querySelectorAll("[data-open-guide]")) {
  node.addEventListener("click", () => {
    window.history.pushState({ ...window.history.state, guide: true }, "");
    guide.open();
  });
}
// Close button and Escape only go back. handleHistory() then closes the guide,
// so history and screen cannot get out of step.
ui.closeGuide.addEventListener("click", () => window.history.back());
ui.guide.addEventListener("cancel", (event) => {
  event.preventDefault();
  window.history.back();
});
ui.demoLink.hidden = isDemo;
ui.start.addEventListener("click", start);
ui.aimAgain.addEventListener("click", aimAgain);
ui.leave.addEventListener("click", () => window.history.back());
window.addEventListener("popstate", handleHistory);

if (isDemo) {
  ui.introStatus.textContent =
    "The phone is simulated. It lies flat and raises itself.";
  ui.start.textContent = "Start the demo";
} else if (isLaptop && !isTest) {
  ui.introStatus.textContent =
    "This needs a phone with motion sensors. The demo simulates one.";
  preferDemo();
}
const introText = ui.introStatus.textContent;

// After a reload the old entry would not match the start screen any more.
window.history.replaceState(null, "");
if (parameters.get("demo") === "start") {
  start();
}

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
import { enterStep } from "./transition.js";

/** Longest exit animation of the guide, in case it never reports its end. */
const GUIDE_EXIT_MS = 400;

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

const device = isDemo ? createDemoDevice() : createDevice();
const finder = new Finder(ui, device, handleReading);
const chart = new Chart(ui, device);
const guide = new Guide(ui, () => chart.result, device.getNow);
const accuracyTest = isTest ? new AccuracyTest(ui, device) : null;

/** Screen that is visible: "intro", "finder" or "chart". */
let current = "intro";

/** Order of the screens, which tells forward from back. */
const SCREENS = ["intro", "finder", "chart"];

/** Explains why a reading cannot be used, or returns null if it can. */
function getRejection({ altitude, jitter }) {
  if (jitter > MAX_JITTER) {
    return "Too shaky. Hold it with both hands and try again.";
  }
  if (altitude < MIN_ALTITUDE) {
    return "Too low. Aim at the sun itself, it must be 5° high or more.";
  }
  return altitude > MAX_ALTITUDE
    ? "The sun is almost overhead. Try again in an hour."
    : null;
}

/**
 * Shows a screen. The viewfinder needs finder.start() first.
 * @param {boolean} isAnimated False after the swipe back on iOS, which has
 *   already moved the page. A second animation would feel doubled.
 * @param {boolean} isBack The texts come in from the left instead
 */
function show(screen, isAnimated = true, isBack = false) {
  const previous = current;
  const from = ui[previous].querySelector(".controls__message");
  current = screen;
  ui[screen].classList.toggle("is-entering", isAnimated);
  ui.intro.hidden = screen !== "intro";
  ui.lastResult.hidden = !chart.hasSighting;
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
  // The panel at the bottom stays, only its text moves on to the next step.
  const message = ui[screen].querySelector(".controls__message");
  if (message) {
    enterStep(message, { from, isBack, isAnimated });
  }
}

function handleReading(reading) {
  if (accuracyTest) {
    accuracyTest.add(reading);
    finder.next();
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

/** Marks a button whose action takes a while. CSS lets it breathe. */
function setBusy(button, isBusy) {
  button.disabled = isBusy;
  button.setAttribute("aria-busy", String(isBusy));
}

async function start() {
  setBusy(ui.start, true);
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
    ui.introStatus.textContent = "";
    ui.start.textContent = startText;
  } catch (error) {
    finder.close();
    ui.introStatus.textContent = error.message;
    ui.introStatus.classList.add("is-error");
    // Without a camera the phone still works, once it is allowed. Without
    // sensors the error points to the demo, the button right below.
    if (error.name === "CameraError") {
      ui.start.textContent = "Try Again";
    }
  }
  setBusy(ui.start, false);
}

async function aimAgain() {
  setBusy(ui.aimAgain, true);
  try {
    await finder.start();
    window.history.pushState({ screen: "finder", from: "chart" }, "");
    // Back to the first step, so the texts come from the left.
    show("finder", true, true);
  } catch (error) {
    chart.notify(error.message);
  }
  setBusy(ui.aimAgain, false);
}

/** The result is kept until the page is reloaded. */
function showLastResult() {
  window.history.pushState({ screen: "chart" }, "");
  show("chart");
}

/**
 * Loads the app without the simulated phone, keeping other parameters such
 * as ?test. Replaces the entry, so back does not return into the demo.
 */
function leaveDemo() {
  const address = new URLSearchParams(parameters);
  address.delete("demo");
  const query = address.toString();
  window.location.replace(query ? `./?${query}` : "./");
}

function openGuide() {
  window.history.pushState({ ...window.history.state, guide: true }, "");
  ui.guide.classList.remove("is-closing");
  ui.guide.classList.add("is-opening");
  guide.open();
}

/**
 * Lets the guide sink away and only then goes back. handleHistory() then
 * closes it at once, so a swipe back never runs the animation twice.
 */
async function closeGuide() {
  const { guide: dialog } = ui;
  if (dialog.classList.contains("is-closing")) {
    return;
  }
  dialog.classList.remove("is-opening");
  dialog.classList.add("is-closing");
  const animations = dialog.getAnimations({ subtree: true });
  // Pages in the background do not animate, so the wait has an end.
  await Promise.race([
    Promise.allSettled(animations.map((animation) => animation.finished)),
    new Promise((resolve) => setTimeout(resolve, GUIDE_EXIT_MS)),
  ]);
  // A swipe back may have closed it in the meantime.
  if (dialog.open) {
    window.history.back();
  }
}

/** The address bar, a swipe or a back button has changed the history entry. */
async function handleHistory({ state, hasUAVisualTransition }) {
  if (!state?.facts) {
    chart.closeFacts();
  }
  if (!state?.guide) {
    ui.guide.close();
    ui.guide.classList.remove("is-opening", "is-closing");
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
  // The demo has no start screen of its own: back leads to the real one.
  // Closing the guide on a start screen opened with ?demo stays there.
  if (screen === "intro" && isDemo) {
    leaveDemo();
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
  const isBack = SCREENS.indexOf(screen) < SCREENS.indexOf(current);
  show(screen, hasUAVisualTransition !== true, isBack);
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
  node.addEventListener("click", openGuide);
}
// Close button and Escape only go back. handleHistory() then closes the guide,
// so history and screen cannot get out of step.
ui.closeGuide.addEventListener("click", closeGuide);
ui.guide.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeGuide();
});
ui.demoLink.hidden = isDemo;
ui.start.addEventListener("click", start);
ui.aimAgain.addEventListener("click", aimAgain);
ui.lastResult.addEventListener("click", showLastResult);
ui.leave.addEventListener("click", () => window.history.back());
ui.leaveChart.addEventListener("click", () => window.history.back());
// Safari only shows :active, the pressed state, if touches are listened to.
document.body.addEventListener("touchstart", () => {}, { passive: true });
window.addEventListener("popstate", handleHistory);
// On a laptop, Escape leaves viewfinder and result like the back button. An
// open dialog handles Escape itself and closes first.
document.addEventListener("keydown", (event) => {
  const hasDialog = document.querySelector("dialog[open]") !== null;
  if (event.key === "Escape" && current !== "intro" && !hasDialog) {
    window.history.back();
  }
});

// The same two buttons everywhere, also on laptops: Start runs the app (in
// the demo the simulated phone), the plain button below switches to the demo.
const startText = ui.start.textContent;

// After a reload the old entry would not match the start screen any more.
window.history.replaceState(null, "");
if (parameters.get("demo") === "start") {
  start();
}

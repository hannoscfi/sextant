/**
 * Step transitions. The three steps (find north, aim, see the result) read as
 * one movement: the old text leaves to the left, the new one comes in from
 * the right. Going back runs the other way round.
 *
 * The movement itself is a CSS keyframe animation (css/style.css), which the
 * browser runs off the main thread. JS only switches classes and waits.
 */

/** Longest exit animation, in case it never reports its end. */
const EXIT_MS = 300;

/** Lets the content leave. Resolves once it is out of sight. */
export async function slideOut(element, isBack = false) {
  element.classList.remove("is-arriving");
  element.classList.toggle("is-back", isBack);
  element.classList.add("is-leaving");
  const animations = element.getAnimations();
  // Pages in the background do not animate, so the wait has an end.
  await Promise.race([
    Promise.allSettled(animations.map((animation) => animation.finished)),
    new Promise((resolve) => setTimeout(resolve, EXIT_MS)),
  ]);
}

/**
 * Lets the content come in. Without animation it only becomes visible again,
 * e.g. after the swipe back on iOS, which has already moved the page.
 */
export function slideIn(element, isBack = false, isAnimated = true) {
  element.classList.remove("is-leaving", "is-arriving");
  element.classList.toggle("is-back", isBack);
  if (isAnimated) {
    // Reading the width makes the browser apply the removal first, so the
    // animation starts again even if it ran a moment ago.
    void element.offsetWidth;
    element.classList.add("is-arriving");
  }
}

/** Replaces the content of a step: out, update, in. */
export async function changeStep(element, update, isBack = false) {
  await slideOut(element, isBack);
  update();
  slideIn(element, isBack);
}

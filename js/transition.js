/**
 * Step transitions. The three steps (find north, aim, see the result) read as
 * one movement, like pages: the old text and the new one move together along
 * one axis, the old out to the left, the new in from the right. Going back
 * runs the other way round. This is the "shared axis" pattern of Material
 * Design and the push of iOS navigation.
 *
 * Both texts are visible at the same time, so a copy of the old one (the
 * "ghost") stays in the same grid cell until it has left. The movement itself
 * is a CSS keyframe animation (css/style.css), JS only switches classes.
 */

/** Longest step animation including the stagger, then the ghost goes. */
const STEP_MS = 700;

/** Copy of the old text: not readable, not focusable, no duplicate ids. */
function makeGhost(source, isBack) {
  const ghost = source.cloneNode(true);
  for (const node of [ghost, ...ghost.querySelectorAll("[id]")]) {
    node.removeAttribute("id");
  }
  ghost.removeAttribute("role");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.classList.remove("is-arriving");
  ghost.classList.toggle("is-back", isBack);
  ghost.classList.add("is-leaving");
  return ghost;
}

/** Starts the arrival again, even if it ran a moment ago. */
function arrive(element, isBack) {
  element.classList.remove("is-arriving");
  element.classList.toggle("is-back", isBack);
  // Reading the width makes the browser apply the removal first.
  void element.offsetWidth;
  element.classList.add("is-arriving");
}

/** Lets the old text leave as a ghost next to the element. */
function leave(element, source, isBack) {
  // A ghost of an earlier change is still moving: it would only clutter.
  for (const old of element.parentElement.querySelectorAll(".is-leaving")) {
    old.remove();
  }
  const ghost = makeGhost(source, isBack);
  element.after(ghost);
  setTimeout(() => ghost.remove(), STEP_MS);
}

/** Replaces the content of a step: the old text leaves, the new arrives. */
export function changeStep(element, update, isBack = false) {
  leave(element, element, isBack);
  update();
  arrive(element, isBack);
}

/**
 * The text of a step on a screen that has just been opened. The text of the
 * previous screen, if there was one, leaves at the same time.
 * @param {HTMLElement | null} from Text of the previous screen
 * @param {boolean} isAnimated False after the swipe back on iOS, which has
 *   already moved the page
 */
export function enterStep(element, { from, isBack, isAnimated }) {
  if (!isAnimated) {
    element.classList.remove("is-arriving");
    return;
  }
  if (from) {
    leave(element, from, isBack);
  }
  arrive(element, isBack);
}

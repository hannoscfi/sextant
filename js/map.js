/**
 * Map on a globe: draws map and measurement and handles input.
 */

import { onColorSchemeChange, readColors } from "./colors.js";
import { getAngularDistance, getDestination, wrapDegrees } from "./geo.js";
import {
  clipAreas,
  createProjection,
  getBounds,
  getVisibleSections,
  orientOutline,
  toVector,
} from "./globe.js";

const DEG = Math.PI / 180;

/** Zoom 1 fits the globe exactly into the shorter side. */
const ZOOM = { min: 0.9, globe: 0.9, max: 60, step: 1.6 };
/** Share of the view that is filled by the places to be shown. */
const FILL_SHARE = 0.7;
const FLIGHT_MS = 1800;
const ZOOM_MS = 250;
/** Closer than this radius in degrees there are hardly any cities in view. */
const MIN_RADIUS = 1.2;
/** The grid gets finer: steps in degrees and the zoom they start at. */
const GRID_STEPS = [
  { step: 2, zoom: 14 },
  { step: 5, zoom: 5 },
  { step: 10, zoom: 0 },
];
/** On a small globe, islands below this radius (radians) are skipped. */
const SMALL_ISLAND = 0.004;
/** Pixels that an arrow key moves the map. */
const KEY_STEP = 60;

/** The real location drops in from this height in pixels, for so long. */
const ARRIVAL = { lift: 16, ms: 280 };
/** Other matching places are drawn this faint. */
const OTHER_ALPHA = 0.5;

/** Pin, in pixels relative to its tip. */
const PIN = { head: -24, radius: 12, top: -36 };
const LABEL = {
  font: "600 13px system-ui, sans-serif",
  height: 22,
  padding: 9,
  gap: 5,
};
/** The uncertainty area is drawn in layers, which makes it fade outwards. */
const AREA_LAYERS = Array.from({ length: 12 }, (_, index) => 1 - index / 12);
/** The glow around the globe reaches this far, in globe radii. */
const GLOW = 1.08;
/** Stars repeat in tiles of this size in CSS pixels. Resizing the screen
 * reveals more of them, but never moves one. */
const STAR_TILE = 480;
const STARS = createStars(110);
/** Colour roles of the map, --map-... in css/style.css. */
const COLOR_ROLES = [
  "star",
  "sea",
  "sea-deep",
  "grid",
  "grid-land",
  "rim",
  "glow",
  "land",
  "coast",
  "border",
  "night",
  "label",
  "halo",
  "line",
  "line-halo",
  "sun",
  "sun-edge",
  "area",
  "fix",
  "gps",
  "on-pin",
];

/**
 * Places stars at random in one tile. The seed is fixed (Park-Miller
 * generator), so the sky is the same on every visit and never flickers.
 */
function createStars(count) {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: count }, () => ({
    x: random() * STAR_TILE,
    y: random() * STAR_TILE,
    radius: 0.5 + random() * 0.8,
    alpha: 0.45 + random() * 0.55,
  }));
}

/** Boxes are given as left, top, right, bottom. */
const isOverlapping = (a, b) =>
  a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Shrinks an outline on the globe towards a point inside. */
function shrink(outline, center, share) {
  return outline.map((vector) => {
    const mixed = vector.map(
      (value, axis) => center[axis] + (value - center[axis]) * share,
    );
    const length = Math.hypot(...mixed);
    return mixed.map((value) => value / length);
  });
}

const toPoints = (places) =>
  places.map(({ latitude, longitude }) => toVector(latitude, longitude));

/** Meridians and parallels. */
function createGrid(step) {
  const lines = [];
  const range = (from, to, gap) =>
    Array.from({ length: (to - from) / gap + 1 }, (_, i) => from + i * gap);
  for (const longitude of range(-180, 180 - step, step)) {
    lines.push(range(-80, 80, 2).map((lat) => toVector(lat, longitude)));
  }
  for (const latitude of range(-80, 80, step)) {
    lines.push(range(-180, 180, 2).map((lon) => toVector(latitude, lon)));
  }
  return lines;
}

export class GlobeMap {
  #canvas;
  #context;
  #colors = {};
  #width = 0;
  #height = 0;
  #view = { latitude: 30, longitude: 10, zoom: ZOOM.globe };
  /** Grids by step, created when they are needed for the first time. */
  #grids = new Map();
  #world = { land: [], borders: [], cities: [] };
  #content = null;
  #pointers = new Map();
  #isDrawingPlanned = false;
  #flight = 0;
  /** When the real location appeared, for its short arrival. */
  #gpsTime = 0;
  #calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  #onMove;

  /**
   * @param {HTMLCanvasElement} canvas Its size is set in CSS
   * @param {?() => void} onMove Called when the user moves or zooms the map.
   *   Without it the map is a still picture.
   */
  constructor(canvas, onMove = null) {
    this.#canvas = canvas;
    this.#onMove = onMove;
    this.#context = canvas.getContext("2d");
    this.#readColors();
    // Light and dark mode have their own map colours.
    onColorSchemeChange(() => {
      this.#readColors();
      this.#draw();
    });
    if (onMove) {
      this.#addControls();
    }
    new ResizeObserver(() => this.#resize()).observe(canvas);
  }

  #readColors() {
    this.#colors = readColors(this.#canvas, "map", COLOR_ROLES);
  }

  #resize() {
    const ratio = window.devicePixelRatio || 1;
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Resizing has cleared the canvas. Waiting for the next frame would
    // leave it empty for one frame, which looks like a blink.
    this.#draw();
  }

  /** @param {object} world Result of loadWorld() */
  setWorld({ land, borders, cities }) {
    const addBounds = (path) => ({ ...path, bounds: getBounds(path.vectors) });
    this.#world = {
      land: land.map(addBounds),
      borders: borders.map(addBounds),
      cities: cities.map((city) => ({ ...city, vector: toPoints([city])[0] })),
    };
    this.#planDrawing();
  }

  /**
   * Sets what is drawn on top of the map.
   *
   * @param {object} content
   * @param {Place} content.sun Subsolar point
   * @param {Place[]} content.circle Circle of position
   * @param {?Place} content.fix Calculated position
   * @param {Place[]} [content.others] Other places that match as well
   * @param {?Place[]} content.area Uncertainty area
   * @param {?Place} content.gps Real location
   * @param {{fix: string, gps: string}} content.labels Names of the pins
   * @param {{name: string}[]} [content.cities] Places named in the texts.
   *   They are always labelled, even close to a pin.
   */
  setContent(content) {
    const { sun, circle, fix, area, gps, labels } = content;
    const { others = [], cities = [] } = content;
    if (gps && !this.#content?.gps) {
      this.#gpsTime = performance.now();
    }
    const nightCenter = getDestination(sun, 0, 180);
    const night = Array.from({ length: 181 }, (_, index) =>
      getDestination(nightCenter, 360 - index * 2, 90),
    );
    const center = fix && toPoints([fix])[0];
    const outline = area && orientOutline(toPoints([...area, area[0]]));
    this.#content = {
      labels,
      sun: toPoints([sun])[0],
      night: toPoints(night),
      circle: toPoints(circle),
      fix: center,
      area:
        outline &&
        AREA_LAYERS.map((share) => shrink(outline, center, share)),
      others: toPoints(others),
      gps: gps && toPoints([gps])[0],
      cities: cities.map((city) => ({ ...city, vector: toPoints([city])[0] })),
    };
    this.#planDrawing();
  }

  /** Jumps to a view of the whole globe. */
  showGlobe({ latitude, longitude }) {
    this.#flight += 1;
    this.#view = { latitude, longitude, zoom: ZOOM.globe };
    this.#planDrawing();
  }

  /** Flies to a view that shows all given places around a centre. */
  showPlaces(center, places) {
    const angle = Math.max(
      ...places.map((place) => getAngularDistance(center, place)),
    );
    const radius = Math.min(80, Math.max(MIN_RADIUS, angle));
    const zoom = FILL_SHARE / Math.sin(radius * DEG);
    this.#fly({ ...center, zoom: this.#limitZoom(zoom) });
  }

  zoomIn() {
    this.#zoomTo(this.#view.zoom * ZOOM.step);
  }

  zoomOut() {
    this.#zoomTo(this.#view.zoom / ZOOM.step);
  }

  #zoomTo(zoom) {
    this.#onMove();
    this.#fly({ ...this.#view, zoom: this.#limitZoom(zoom) }, ZOOM_MS);
  }

  #limitZoom(zoom) {
    return Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));
  }

  /** Radius of the globe in CSS pixels. */
  get #radius() {
    return (Math.min(this.#width, this.#height) / 2) * this.#view.zoom;
  }

  #fly(target, duration = FLIGHT_MS) {
    this.#flight += 1;
    const flight = this.#flight;
    const start = { ...this.#view };
    const turn = wrapDegrees(target.longitude - start.longitude);
    const startTime = performance.now();
    const prefersCalm = this.#calm.matches;

    const step = () => {
      // Another flight or the user has taken over.
      if (flight !== this.#flight) {
        return;
      }
      const elapsed = performance.now() - startTime;
      const progress = prefersCalm ? 1 : Math.min(1, elapsed / duration);
      const eased = progress * progress * (3 - 2 * progress);
      this.#view = {
        latitude:
          start.latitude + (target.latitude - start.latitude) * eased,
        longitude: start.longitude + turn * eased,
        zoom: start.zoom * (target.zoom / start.zoom) ** eased,
      };
      this.#draw();
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };
    step();
  }

  #addControls() {
    const canvas = this.#canvas;
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      this.#pointers.set(event.pointerId, [event.clientX, event.clientY]);
    });
    canvas.addEventListener("pointermove", (event) => this.#drag(event));
    for (const type of ["pointerup", "pointercancel"]) {
      canvas.addEventListener(type, (event) => {
        this.#pointers.delete(event.pointerId);
      });
    }
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.#zoomBy(Math.exp(-event.deltaY * 0.002));
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (event) => {
      const actions = {
        ArrowLeft: () => this.#moveBy(KEY_STEP, 0),
        ArrowRight: () => this.#moveBy(-KEY_STEP, 0),
        ArrowUp: () => this.#moveBy(0, KEY_STEP),
        ArrowDown: () => this.#moveBy(0, -KEY_STEP),
        "+": () => this.zoomIn(),
        "-": () => this.zoomOut(),
      };
      if (actions[event.key]) {
        event.preventDefault();
        actions[event.key]();
      }
    });
  }

  /** One finger turns the globe, two fingers zoom as well. */
  #drag(event) {
    const before = this.#pointers.get(event.pointerId);
    if (!before) {
      return;
    }
    const after = [event.clientX, event.clientY];
    const others = [...this.#pointers.entries()]
      .filter(([id]) => id !== event.pointerId)
      .map(([, position]) => position);
    this.#pointers.set(event.pointerId, after);

    if (others.length > 0) {
      const getGap = ([x, y]) => Math.hypot(x - others[0][0], y - others[0][1]);
      this.#zoomBy(getGap(after) / Math.max(1, getGap(before)));
    }
    const share = 1 / (others.length + 1);
    this.#moveBy(
      (after[0] - before[0]) * share,
      (after[1] - before[1]) * share,
    );
  }

  /** Moving the map ends a flight. A tap alone does not interrupt it. */
  #takeOver() {
    this.#flight += 1;
    this.#onMove();
  }

  #zoomBy(factor) {
    this.#takeOver();
    this.#view.zoom = this.#limitZoom(this.#view.zoom * factor);
    this.#planDrawing();
  }

  /** Turns the globe so that the point in the centre moves by some pixels. */
  #moveBy(x, y) {
    this.#takeOver();
    const view = this.#view;
    const degrees = 1 / (this.#radius * DEG);
    // Towards the poles the meridians get closer, up to a sensible limit.
    const width = Math.max(0.2, Math.cos(view.latitude * DEG));
    view.longitude = wrapDegrees(view.longitude - (x * degrees) / width);
    view.latitude = Math.min(90, Math.max(-90, view.latitude + y * degrees));
    this.#planDrawing();
  }

  /** Several changes within one frame are drawn only once. */
  #planDrawing() {
    if (!this.#isDrawingPlanned) {
      this.#isDrawingPlanned = true;
      requestAnimationFrame(() => {
        this.#isDrawingPlanned = false;
        this.#draw();
      });
    }
  }

  #draw() {
    if (this.#width === 0 || this.#height === 0) {
      return;
    }
    const context = this.#context;
    const project = createProjection(this.#view);
    const projectAll = (vectors) => vectors.map(project);
    const colors = this.#colors;

    context.clearRect(0, 0, this.#width, this.#height);
    this.#drawStars();
    context.save();
    // From here on the centre of the globe is the origin.
    context.translate(this.#width / 2, this.#height / 2);
    context.lineJoin = "round";

    this.#drawSea();
    const grid = this.#getGrid().map(projectAll);
    for (const line of grid) {
      this.#drawLine(line, colors.grid, 1);
    }
    this.#drawLand(projectAll);
    // On land the light lines are invisible, so a dark grid lies on top.
    for (const line of grid) {
      this.#drawLine(line, colors["grid-land"], 1);
    }
    if (this.#content) {
      const { sun, night, circle, fix, others, area, gps, labels, cities } =
        this.#content;
      const arrival = this.#getArrival();
      this.#fillAreas([projectAll(night)], colors.night);
      if (area) {
        for (const layer of area) {
          this.#fillAreas([projectAll(layer)], colors.area);
        }
      }
      // A halo below makes the line stand out on land and on the sea. It
      // stays faint, the line must not outweigh the pins.
      const line = projectAll(circle);
      this.#drawLine(line, colors["line-halo"], 4);
      this.#drawLine(line, colors.line, 2.5, [10, 7]);
      const pins = [
        ...others.map((place) => ({
          place,
          color: colors.fix,
          alpha: OTHER_ALPHA,
        })),
        { place: fix, label: labels.fix, color: colors.fix },
        {
          place: gps,
          label: labels.gps,
          color: colors.gps,
          alpha: arrival,
          isArriving: true,
        },
      ]
        .filter(({ place }) => place)
        .map((pin) => ({ ...pin, point: project(pin.place) }));
      const pinLabels = this.#placeLabels(pins);
      this.#drawCities(
        project,
        [
          ...pins.map(({ point }) => this.#getMarkerBox(point)),
          this.#getMarkerBox(project(sun)),
        ],
        pinLabels.map(({ box }) => box),
        cities,
      );
      if (fix && gps) {
        const distance = [project(fix), project(gps)];
        context.globalAlpha = arrival;
        this.#drawLine(distance, colors.halo, 5);
        this.#drawLine(distance, colors.gps, 3, [6, 5]);
        context.globalAlpha = 1;
      }
      this.#drawSun(project(sun));
      for (const { point, color, alpha = 1, isArriving } of pins) {
        const lift = isArriving ? ARRIVAL.lift * (1 - arrival) ** 2 : 0;
        this.#drawPin(point, color, alpha, lift);
      }
      this.#drawLabels(pinLabels);
      if (arrival < 1) {
        this.#planDrawing();
      }
    } else {
      this.#drawCities(project, [], [], []);
    }
    context.restore();
  }

  /**
   * Small white stars, fixed on the screen while the globe turns, as in a
   * photo. They lie behind the globe, which covers them.
   */
  #drawStars() {
    const context = this.#context;
    // Zoomed in, the globe covers every corner.
    if (this.#radius >= Math.hypot(this.#width, this.#height) / 2) {
      return;
    }
    context.fillStyle = this.#colors.star;
    for (let left = 0; left < this.#width; left += STAR_TILE) {
      for (let top = 0; top < this.#height; top += STAR_TILE) {
        for (const { x, y, radius, alpha } of STARS) {
          context.globalAlpha = alpha;
          context.beginPath();
          context.arc(left + x, top + y, radius, 0, 2 * Math.PI);
          context.fill();
        }
      }
    }
    context.globalAlpha = 1;
  }

  /** Share from 0 to 1 of the short arrival of the real location. */
  #getArrival() {
    if (this.#calm.matches) {
      return 1;
    }
    return Math.min(1, (performance.now() - this.#gpsTime) / ARRIVAL.ms);
  }

  #getGrid() {
    const { step } = GRID_STEPS.find(({ zoom }) => this.#view.zoom >= zoom);
    if (!this.#grids.has(step)) {
      this.#grids.set(step, createGrid(step));
    }
    return this.#grids.get(step);
  }

  #drawSea() {
    const context = this.#context;
    const radius = this.#radius;
    // A thin atmosphere separates the sea from the background.
    const glow = context.createRadialGradient(
      0,
      0,
      radius,
      0,
      0,
      radius * GLOW,
    );
    glow.addColorStop(0, this.#colors.glow);
    glow.addColorStop(1, "transparent");
    context.beginPath();
    context.arc(0, 0, radius * GLOW, 0, 2 * Math.PI);
    context.fillStyle = glow;
    context.fill();

    // The light comes from the upper left, which makes the disc a sphere.
    const sea = context.createRadialGradient(
      -radius * 0.35,
      -radius * 0.35,
      0,
      0,
      0,
      radius,
    );
    sea.addColorStop(0, this.#colors.sea);
    sea.addColorStop(1, this.#colors["sea-deep"]);
    context.beginPath();
    context.arc(0, 0, radius, 0, 2 * Math.PI);
    context.fillStyle = sea;
    context.fill();
    context.strokeStyle = this.#colors.rim;
    context.lineWidth = 1.5;
    context.stroke();
  }

  /** Whether any part of a path can be on screen. */
  #isVisible({ center, radius }, project) {
    const corner = Math.hypot(this.#width, this.#height) / 2 / this.#radius;
    const reach = corner >= 1 ? Math.PI / 2 : Math.asin(corner);
    const isTiny = this.#view.zoom < 2 && radius < SMALL_ISLAND;
    const depth = Math.max(-1, Math.min(1, project(center)[2]));
    return !isTiny && Math.acos(depth) < reach + radius;
  }

  #drawLand(projectAll) {
    const project = (vector) => projectAll([vector])[0];
    const select = (paths) =>
      paths
        .filter((path) => this.#isVisible(path.bounds, project))
        .map((path) => ({ ...path, points: projectAll(path.vectors) }));
    const land = select(this.#world.land);
    this.#fillAreas(
      land.map((path) => path.points),
      this.#colors.land,
    );
    this.#drawPaths(land, this.#colors.coast, 1.2);
    this.#drawPaths(select(this.#world.borders), this.#colors.border, 0.8);
  }

  /** Fills closed outlines, cut at the edge of the globe. */
  #fillAreas(rings, color) {
    const context = this.#context;
    const radius = this.#radius;
    context.beginPath();
    for (const shape of clipAreas(rings)) {
      shape.forEach(({ points, arc }, section) => {
        points.forEach(([x, y], index) => {
          if (section === 0 && index === 0) {
            context.moveTo(x * radius, -y * radius);
          } else {
            context.lineTo(x * radius, -y * radius);
          }
        });
        if (arc) {
          // On the screen y points down, so all angles are mirrored.
          context.arc(0, 0, radius, -arc.from, -arc.to, true);
        }
      });
      context.closePath();
    }
    context.fillStyle = color;
    context.fill();
  }

  /** Draws many paths at once, leaving out their hidden edges. */
  #drawPaths(paths, color, width) {
    const context = this.#context;
    const radius = this.#radius;
    context.beginPath();
    for (const { points, hidden } of paths) {
      let isPenDown = false;
      points.forEach(([x, y, depth], index) => {
        if (depth < 0) {
          isPenDown = false;
          return;
        }
        if (isPenDown) {
          context.lineTo(x * radius, -y * radius);
        } else {
          context.moveTo(x * radius, -y * radius);
        }
        isPenDown = !hidden[index];
      });
    }
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  #drawLine(points, color, width, dash = []) {
    const context = this.#context;
    const radius = this.#radius;
    context.beginPath();
    for (const section of getVisibleSections(points)) {
      section.forEach(([x, y], index) => {
        if (index === 0) {
          context.moveTo(x * radius, -y * radius);
        } else {
          context.lineTo(x * radius, -y * radius);
        }
      });
    }
    context.setLineDash(dash);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
    context.setLineDash([]);
  }

  /** Area covered by a pin or by the sun, with some distance. */
  #getMarkerBox([px, py]) {
    const [x, y] = [px * this.#radius, -py * this.#radius];
    return [x - 18, y + PIN.top - 2, x + 18, y + 18];
  }

  /** Areas covered by buttons and legend, relative to the centre. */
  #getCoveredBoxes() {
    const canvas = this.#canvas;
    const { left, top } = canvas.getBoundingClientRect();
    const [x, y] = [left + this.#width / 2, top + this.#height / 2];
    return [...canvas.parentElement.children]
      .filter((element) => element !== canvas)
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .map((box) => [box.left - x, box.top - y, box.right - x, box.bottom - y]);
  }

  /**
   * Cities named in the texts first, then the important ones. Names are left
   * out if they do not fit on screen or would overlap each other, a marker or
   * the controls. A named city only has to avoid labels and controls.
   */
  #drawCities(project, markerBoxes, labelBoxes, named) {
    const context = this.#context;
    const maxRank = Math.log2(this.#view.zoom) * 1.8 - 1;
    const covered = [...labelBoxes, ...this.#getCoveredBoxes()];
    const taken = [...markerBoxes, ...covered];
    context.textBaseline = "middle";
    context.lineWidth = 3;

    context.font = "600 13px system-ui, sans-serif";
    const sides = ["right", "left", "below"];
    const drawn = new Set();
    for (const { name, vector } of named) {
      const point = project(vector);
      const box =
        this.#drawCity(point, name, taken, sides) ??
        this.#drawCity(point, name, covered, sides);
      if (box) {
        drawn.add(name);
        taken.push(box);
        covered.push(box);
      }
    }
    context.font = "13px system-ui, sans-serif";
    for (const { name, rank, vector } of this.#world.cities) {
      if (rank > maxRank) {
        break;
      }
      const box =
        !drawn.has(name) &&
        this.#drawCity(project(vector), name, taken, ["right"]);
      if (box) {
        taken.push(box);
      }
    }
  }

  /**
   * Draws a city and its name on the first side where the name fits.
   * @param {Array<number[]>} taken Boxes to avoid
   * @returns {?number[]} Box of the name, null if it did not fit anywhere
   */
  #drawCity([px, py, depth], name, taken, sides) {
    const context = this.#context;
    const [x, y] = [px * this.#radius, -py * this.#radius];
    const [halfWidth, halfHeight] = [this.#width / 2, this.#height / 2];
    if (depth < 0.1 || Math.abs(x) >= halfWidth || Math.abs(y) >= halfHeight) {
      return null;
    }
    const { width } = context.measureText(name);
    const places = {
      right: { box: [x - 4, y - 9, x + 10 + width, y + 9], at: [x + 7, y] },
      left: { box: [x - 10 - width, y - 9, x + 4, y + 9], at: [x - 7, y] },
      below: {
        box: [x - width / 2 - 2, y - 4, x + width / 2 + 2, y + 22],
        at: [x, y + 13],
      },
    };
    const side = sides.find((key) => {
      const { box } = places[key];
      const isInside =
        box[0] > -halfWidth && box[2] < halfWidth && box[3] < halfHeight;
      return isInside && !taken.some((other) => isOverlapping(box, other));
    });
    if (!side) {
      return null;
    }
    const { box, at } = places[side];
    context.beginPath();
    context.arc(x, y, 2.5, 0, 2 * Math.PI);
    context.fillStyle = this.#colors.label;
    context.fill();
    context.textAlign = { right: "left", left: "right", below: "center" }[side];
    context.strokeStyle = this.#colors.halo;
    context.strokeText(name, ...at);
    context.fillText(name, ...at);
    context.textAlign = "start";
    return box;
  }

  /** Moves the origin to a marker and calls the function that draws it. */
  #drawMarker([x, y, depth], drawShape) {
    if (depth < 0) {
      return;
    }
    const context = this.#context;
    context.save();
    context.translate(x * this.#radius, -y * this.#radius);
    drawShape(context);
    context.restore();
  }

  #drawSun(point) {
    this.#drawMarker(point, (context) => {
      const disc = new Path2D();
      disc.arc(0, 0, 7, 0, 2 * Math.PI);
      const rays = new Path2D();
      for (let i = 0; i < 8; i += 1) {
        const angle = (i * Math.PI) / 4;
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        rays.moveTo(x * 11, y * 11);
        rays.lineTo(x * 16, y * 16);
      }
      // Dark below bright, so the yellow stands out on the pale land.
      context.lineCap = "round";
      context.strokeStyle = this.#colors["sun-edge"];
      context.lineWidth = 5;
      context.stroke(rays);
      context.lineWidth = 3;
      context.stroke(disc);
      context.strokeStyle = this.#colors.sun;
      context.fillStyle = this.#colors.sun;
      context.lineWidth = 2;
      context.stroke(rays);
      context.fill(disc);
    });
  }

  /**
   * Pin whose tip marks the place. Calculated and real position look the same
   * except for colour and label, because both are the same kind of thing.
   */
  #drawPin(point, color, alpha = 1, lift = 0) {
    this.#drawMarker(point, (context) => {
      context.globalAlpha = alpha;
      context.translate(0, -lift);
      context.beginPath();
      context.arc(0, PIN.head, PIN.radius, Math.PI * 0.85, Math.PI * 0.15);
      context.lineTo(0, 0);
      context.closePath();
      context.fillStyle = color;
      context.strokeStyle = this.#colors["on-pin"];
      context.lineWidth = 2;
      context.fill();
      context.stroke();
      context.beginPath();
      context.arc(0, PIN.head, 4, 0, 2 * Math.PI);
      context.fillStyle = this.#colors["on-pin"];
      context.fill();
    });
  }

  /**
   * Labels belong above their pins, or below if the edge is too close. If two
   * pins are close together, their labels move to the left and right instead.
   */
  #placeLabels(pins) {
    const context = this.#context;
    context.font = LABEL.font;
    const labels = pins
      .filter(({ point, label }) => label && point[2] >= 0)
      .map(({ point, label, color, alpha = 1 }) => {
        const [x, y] = [point[0] * this.#radius, -point[1] * this.#radius];
        const width = context.measureText(label).width + 2 * LABEL.padding;
        const getBox = (left, top) =>
          [left, top, left + width, top + LABEL.height];
        const above = y + PIN.top - LABEL.gap - LABEL.height;
        const isCut = above < -this.#height / 2;
        const pin = [x - PIN.radius, y + PIN.top, x + PIN.radius, y];
        const beside = y + PIN.head - LABEL.height / 2;
        return {
          label,
          color,
          alpha,
          x,
          pin,
          box: getBox(x - width / 2, isCut ? y + LABEL.gap : above),
          left: getBox(pin[0] - LABEL.gap - width, beside),
          right: getBox(pin[2] + LABEL.gap, beside),
        };
      })
      .sort((a, b) => a.x - b.x);

    const [first, second] = labels;
    const isCrowded =
      second &&
      (isOverlapping(first.box, second.box) ||
        isOverlapping(first.box, second.pin) ||
        isOverlapping(first.pin, second.box));
    if (isCrowded) {
      first.box = first.left;
      second.box = second.right;
    }
    return labels;
  }

  #drawLabels(labels) {
    const context = this.#context;
    context.font = LABEL.font;
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const { label, color, alpha, box } of labels) {
      const [left, top, right, bottom] = box;
      context.globalAlpha = alpha;
      context.beginPath();
      context.roundRect(
        left,
        top,
        right - left,
        bottom - top,
        LABEL.height / 2,
      );
      context.fillStyle = color;
      context.strokeStyle = this.#colors["on-pin"];
      context.lineWidth = 2;
      context.stroke();
      context.fill();
      context.fillStyle = this.#colors["on-pin"];
      context.fillText(label, (left + right) / 2, (top + bottom) / 2 + 0.5);
    }
    context.globalAlpha = 1;
    context.textAlign = "start";
  }
}

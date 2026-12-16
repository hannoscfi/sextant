/**
 * Nautical chart on a globe: draws map and measurement and handles input.
 */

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
const FILL_SHARE = 0.75;
const FLIGHT_MS = 1800;
const ZOOM_MS = 250;
/** Closer than this radius in degrees there are hardly any cities in view. */
const MIN_RADIUS = 1.2;
const GRID_STEP = 10;
/** On a small globe, islands below this radius (radians) are skipped. */
const SMALL_ISLAND = 0.004;
/** Pixels that an arrow key moves the map. */
const KEY_STEP = 60;

const toPoints = (places) =>
  places.map(({ latitude, longitude }) => toVector(latitude, longitude));

/** Meridians and parallels. */
function createGrid() {
  const lines = [];
  const range = (from, to, step) =>
    Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
  for (const longitude of range(-180, 170, GRID_STEP)) {
    lines.push(range(-80, 80, 2).map((lat) => toVector(lat, longitude)));
  }
  for (const latitude of range(-80, 80, GRID_STEP)) {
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
  #grid = createGrid();
  #world = { land: [], borders: [], cities: [] };
  #content = null;
  #pointers = new Map();
  #isDrawingPlanned = false;
  #flight = 0;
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
    if (onMove) {
      this.#addControls();
    }
    new ResizeObserver(() => this.#resize()).observe(canvas);
  }

  /** Canvas cannot use CSS classes, so it reads the colour roles itself. */
  #readColors() {
    const style = getComputedStyle(this.#canvas);
    for (const name of [
      "sea",
      "sea-deep",
      "grid",
      "land",
      "coast",
      "border",
      "night",
      "label",
      "halo",
      "line",
      "line-edge",
      "area",
      "fix",
      "gps",
      "sun",
    ]) {
      this.#colors[name] = style.getPropertyValue(`--map-${name}`).trim();
    }
  }

  #resize() {
    const ratio = window.devicePixelRatio || 1;
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#planDrawing();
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
   * @param {?Place[]} content.area Uncertainty area
   * @param {?Place} content.gps Real location
   */
  setContent({ sun, circle, fix, area, gps }) {
    const nightCenter = getDestination(sun, 0, 180);
    const night = Array.from({ length: 181 }, (_, index) =>
      getDestination(nightCenter, 360 - index * 2, 90),
    );
    this.#content = {
      sun: toPoints([sun])[0],
      night: toPoints(night),
      circle: toPoints(circle),
      fix: fix && toPoints([fix])[0],
      area: area && orientOutline(toPoints([...area, area[0]])),
      gps: gps && toPoints([gps])[0],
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
    const prefersCalm = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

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
      this.#flight += 1;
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
        this.#flight += 1;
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
        this.#flight += 1;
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

  #zoomBy(factor) {
    this.#onMove();
    this.#view.zoom = this.#limitZoom(this.#view.zoom * factor);
    this.#planDrawing();
  }

  /** Turns the globe so that the point in the centre moves by some pixels. */
  #moveBy(x, y) {
    this.#onMove();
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
    context.save();
    // From here on the centre of the globe is the origin.
    context.translate(this.#width / 2, this.#height / 2);
    context.lineJoin = "round";

    this.#drawSea();
    for (const line of this.#grid) {
      this.#drawLine(projectAll(line), colors.grid, 1);
    }
    this.#drawLand(projectAll);
    if (this.#content) {
      const { sun, night, circle, fix, area, gps } = this.#content;
      this.#fillAreas([projectAll(night)], colors.night);
      if (area) {
        const outline = projectAll(area);
        this.#fillAreas([outline], colors.area);
        this.#drawLine(outline, colors.fix, 2);
      }
      // Dark below bright, so the line stands out on land and on the sea.
      const line = projectAll(circle);
      this.#drawLine(line, colors["line-edge"], 5);
      this.#drawLine(line, colors.line, 2.5, [10, 7]);
      this.#drawCities(project, [fix, gps, sun].filter(Boolean));
      if (fix && gps) {
        this.#drawLine([project(fix), project(gps)], colors.gps, 2, [3, 4]);
      }
      this.#drawSun(project(sun));
      if (gps) {
        this.#drawGps(project(gps));
      }
      if (fix) {
        this.#drawFix(project(fix));
      }
    } else {
      this.#drawCities(project, []);
    }
    context.restore();
  }

  #drawSea() {
    const context = this.#context;
    const radius = this.#radius;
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
   * Important cities first. Names are left out if they do not fit on screen or
   * would overlap each other, a marker or the controls.
   */
  #drawCities(project, markers) {
    const context = this.#context;
    const radius = this.#radius;
    const maxRank = Math.log2(this.#view.zoom) * 1.8 - 1;
    const markerBoxes = markers.map(project).map(([x, y]) => {
      const [left, top] = [x * radius - 18, -y * radius - 28];
      return [left, top, left + 36, top + 46];
    });
    const taken = [...markerBoxes, ...this.#getCoveredBoxes()];
    context.font = "12px system-ui, sans-serif";
    context.textBaseline = "middle";
    context.lineWidth = 3;

    for (const { name, rank, vector } of this.#world.cities) {
      if (rank > maxRank) {
        break;
      }
      const [px, py, depth] = project(vector);
      const [x, y] = [px * radius, -py * radius];
      const isOnScreen =
        Math.abs(x) < this.#width / 2 && Math.abs(y) < this.#height / 2;
      if (depth < 0.1 || !isOnScreen) {
        continue;
      }
      const { width } = context.measureText(name);
      const box = [x - 4, y - 9, x + 10 + width, y + 9];
      if (box[2] > this.#width / 2) {
        continue;
      }
      const isFree = taken.every(
        ([left, top, right, bottom]) =>
          box[0] > right || box[2] < left || box[1] > bottom || box[3] < top,
      );
      if (!isFree) {
        continue;
      }
      taken.push(box);
      context.beginPath();
      context.arc(x, y, 2.5, 0, 2 * Math.PI);
      context.fillStyle = this.#colors.label;
      context.fill();
      context.strokeStyle = this.#colors.halo;
      context.strokeText(name, x + 7, y);
      context.fillText(name, x + 7, y);
    }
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
      context.strokeStyle = this.#colors.sun;
      context.fillStyle = this.#colors.sun;
      context.lineWidth = 2;
      context.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const angle = (i * Math.PI) / 4;
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        context.moveTo(x * 11, y * 11);
        context.lineTo(x * 16, y * 16);
      }
      context.stroke();
      context.beginPath();
      context.arc(0, 0, 7, 0, 2 * Math.PI);
      context.fill();
    });
  }

  /** The same crosshair as in the viewfinder. */
  #drawFix(point) {
    this.#drawMarker(point, (context) => {
      for (const [color, width] of [
        [this.#colors.halo, 6],
        [this.#colors.fix, 2.5],
      ]) {
        context.beginPath();
        context.arc(0, 0, 9, 0, 2 * Math.PI);
        for (const side of [-1, 1]) {
          context.moveTo(side * 5, 0);
          context.lineTo(side * 17, 0);
          context.moveTo(0, side * 5);
          context.lineTo(0, side * 17);
        }
        context.strokeStyle = color;
        context.lineWidth = width;
        context.stroke();
      }
    });
  }

  #drawGps(point) {
    this.#drawMarker(point, (context) => {
      context.beginPath();
      context.arc(0, -17, 9, Math.PI * 0.85, Math.PI * 0.15);
      context.lineTo(0, 0);
      context.closePath();
      context.fillStyle = this.#colors.gps;
      context.strokeStyle = this.#colors.halo;
      context.lineWidth = 2;
      context.fill();
      context.stroke();
      context.beginPath();
      context.arc(0, -17, 3, 0, 2 * Math.PI);
      context.fillStyle = this.#colors.halo;
      context.fill();
    });
  }
}

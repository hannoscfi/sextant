# Sextant

Web app that determines your location without GPS: aim the phone camera at the sun, and its altitude, its compass
direction and the time reveal where on earth you are.

**Current state:** accuracy test. The page compares the measured altitude and direction of the sun with the calculated
ones and shows how accurate the phone is. The position itself is not calculated yet.

What the finished app should do is described in the [requirements specification](docs/REQUIREMENTS.md).

## HTML5 features

| API | Purpose |
|---|---|
| `DeviceOrientationEvent` | Altitude angle and compass direction of the rear camera |
| `getUserMedia` | Camera image as viewfinder |
| Canvas | Rotating brass degree scale |
| Geolocation | Reference value (real location) |

All data stays in the browser. There is no server and there are no external libraries.

## Structure

- `index.html`, `css/style.css`: structure and design
- `js/main.js`: application flow and display
- `js/attitude.js`: orientation sensor and altitude angle
- `js/compass.js`: compass direction of the camera
- `js/solar.js`: solar position after Meeus, refraction
- `js/geo.js`: angles and directions on the globe
- `js/camera.js`: camera image
- `js/demo.js`: simulated data for the demo mode
- `js/scale.js`: degree scale
- `js/format.js`: numbers and units for display
- `js/results.js`: evaluation, summary and report of the accuracy test
- `js/statistics.js`: mean and standard deviation, also for directions
- `tests/`: checks the calculations against reference values

## How the accuracy test works

1. Hold the phone flat with its top towards the sun until the ring is full. The app reads the compass.
2. Raise the phone and aim at the sun. The motion sensors track the turn, independently of the magnetic field.
3. Tap "Measure". The app averages two seconds and compares the result with the calculated position of the sun.

The compass is also read while aiming, so both procedures can be compared. Direction errors include the magnetic
declination, which is not corrected yet.

## Running the app

```bash
python3 -m http.server 8765
```

Then open <http://localhost:8765>, or <http://localhost:8765/?demo> for simulated data without sensors. On a phone the
page must be loaded over HTTPS, otherwise the browser blocks sensors and camera.

Tests (requires Node.js):

```bash
node --test tests/
```

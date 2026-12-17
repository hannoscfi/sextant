# Requirements Specification: Sextant

| | |
|---|---|
| Version | 2.0 (draft, awaiting approval) |
| Date | 16 December 2026 |
| Project | Exercise Task 1 "Web App", Mobile Computing and the Internet of Things, KIT, winter term 2026/27 |
| Submission | 22 February 2027, 23:59, via ILIAS |

**Changes from 1.0:** The quick fix is now the main method, the precision fix an optional refinement. Interface and
documentation are in English. The app uses plain JavaScript without a framework.

## 1. Goal

The web app determines the location of a smartphone **from the position of the sun**, without GPS. The user aims the
camera at the sun. From the sun's altitude, its compass direction and the time, the app calculates where on earth the
user is and shows the result on a globe. The user can then reveal the real GPS location and compare the two.

**Value:** The app turns a centuries-old technique into an experience that takes about a minute. It does not replace a
navigation device.

**Guiding principle, "an honest fix":** The position is calculated only from the sun, the time and the phone's
orientation sensors. GPS is used for comparison only. The app always shows how uncertain a result is.

## 2. Scope

**In scope:** aiming at the sun, position from one measurement (quick fix), world map, GPS comparison, demo mode,
optional refinement with later measurements.

**Out of scope:**

- Navigation, routing or any safety-critical use
- The moon, planets or stars
- Measurements taken while travelling
- User accounts, servers, data exchange between devices
- Automatic detection of the sun in the camera image
- Distribution through app stores

## 3. Stakeholders

| Role | Interest |
|---|---|
| Curious person outdoors (main user) | Wants a quick, surprising result without prior knowledge |
| Teaching staff (grading) | Must be able to test the app without sun and on any device |
| Developer | Must be able to explain every decision and finish alone by 22 February 2027 |

**Persona:** Mara, 24, is a student who likes hiking. She knows sextants from films but has never used one. She is
standing in the sun with her phone, has five minutes and does not read manuals.

**Key user stories**

1. As Mara, I want to aim at the sun once and immediately see where on earth I am.
2. As Mara, I want to understand how the sun reveals my position.
3. As Mara, I want to reveal my real location to see how close I got.
4. As a grader, I want to play through the whole flow on a laptop in under two minutes.

## 4. Domain background

**The altitude gives a line, the direction gives the point.** At any moment the sun is directly overhead at exactly one
place, the subsolar point. All places that see the sun at the same altitude form a circle around it, the **circle of
position**. The compass direction of the sun tells the app where on this circle the user is.

| Method | Second piece of information | Duration | Role |
|---|---|---|---|
| **Quick fix** | compass direction of the sun | about 1 min | main method |
| **Precision fix** | second circle of position, at least 2 h later | hours | optional refinement |

**Expected accuracy of the quick fix.** Monte Carlo simulation for Karlsruhe, 4000 runs each, random errors only,
altitude error 0.5°. All error values are standard deviations. Cells show the median, then the limit that 90 % of the
runs stay below:

| Date and time (UTC) | Compass error 3° | Compass error 5° | Compass error 10° |
|---|---|---|---|
| 19 Jan, 11:30 | 170 / 370 km | 250 / 620 km | 510 / 1260 km |
| 19 Jan, 09:00 | 210 / 490 km | 330 / 800 km | 680 / 1700 km |
| 15 Feb, 11:30 | 150 / 330 km | 230 / 530 km | 460 / 1100 km |
| 21 Jun, 11:30 | 90 / 180 km | 130 / 290 km | 240 / 570 km |
| 21 Jun, 07:00 | 350 / 860 km | 580 / 1390 km | 1160 / 2600 km |

For comparison, a precision fix with 2 h between measurements reaches 110 / 250 km at the same altitude error and does
not need the compass to be accurate.

**Consequences**

- **The compass decides.** With a compass error of 5°, improving the altitude error from 1° to 0.3° only lowers the
  median from about 280 to 240 km.
- **True north matters.** Ignoring a magnetic declination of 4° raises the median from about 170 to 300 km (compass
  error 3°, 19 January). Correcting it is therefore mandatory.
- **Midday is best.** Around solar noon the result is considerably better than in the morning or evening.
- **There can be two solutions.** One altitude and one direction sometimes fit two places. In Karlsruhe this happens in
  January, when the second place lies in Antarctica. The app must handle this case.

**First measurement on the target device** (16 December 2026, 7 sightings at one place): direction error 1.0°, altitude
error 0.2° (root mean square), median field error 100 km. Other places still have to confirm this, because all accuracy
targets depend on assumption A1.

## 5. Functional requirements

Priorities follow MoSCoW: **M** = must, **S** = should, **C** = could.

### 5.1 Start and permissions

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-01 | M | The start screen must explain purpose and flow in no more than three short steps. | After reading, test users can say what to do. |
| F-02 | M | Before the first measurement, the app must warn against looking directly at the sun. | The warning is visible without scrolling before the camera starts. |
| F-03 | M | The app must request sensors and camera only after a tap and say beforehand what they are for. | No permission prompt appears on page load. |
| F-04 | M | The app must not request the GPS location until the user reveals it for comparison. | The Geolocation API is not called before that. |
| F-05 | M | If a permission or sensor is missing, the app must say what does not work and what the user can do. | One failure case each is tested for orientation sensor, compass, camera and GPS. None is a dead end. |

### 5.2 Measuring the sun

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-10 | M | The app must show the rear camera image with a crosshair as viewfinder. | The crosshair marks the image centre and is visible against a bright sky. |
| F-11 | M | The app must continuously show the camera's altitude angle on a degree scale. | The scale follows the tilt without visible delay (see NF-11). |
| F-12 | M | A measurement must average altitude and compass direction over a time window and show its progress. | The window starts only after the shake caused by the tap. Directions around north are averaged correctly. |
| F-13 | M | The app must record time (UTC), altitude, compass direction and the spread of both for each measurement. | All values can be viewed. |
| F-14 | M | The app must reject unusable measurements and give the reason. | Rejected: too few samples, altitude spread above 0.5°, altitude below 5° or above 85°, no valid compass value. |
| F-15 | S | The app should combine three short sightings into one measurement to even out aiming errors. | A sighting that differs strongly is reported and can be repeated. |
| F-16 | C | The app could correct a constant altitude error determined at a known place. | Calibration is voluntary, labelled as such and can be deleted. |
| F-17 | M | The app must guide the user to the phone position in which the compass was shown to be reliable (stage 0). | Feasibility test and user guidance use the same procedure. |

### 5.3 Determining the position

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-20 | M | The app must calculate the circle of position from a measurement, including atmospheric refraction. | With error-free test data the true place is at most 1 km from the line. |
| F-21 | M | **Quick fix:** The app must calculate a position from one altitude and one compass direction. | The result appears right after the measurement without further input. |
| F-22 | S | **Precision fix:** The app should refine the position with later measurements from the same place. | All measurements are combined and weighted by their uncertainty. |
| F-23 | M | If a measurement fits two places, the app must handle both. | It shows the place outside the polar regions first. If that does not decide, the user chooses on the map. |
| F-24 | M | For each position, the app must show the area that contains the true place with 90 % probability. | See NF-03. |
| F-25 | S | If measurements are too close together in time for a refinement, the app should say so. | Notice when they are less than 1 h apart. |
| F-26 | M | The app must convert the compass direction from magnetic to true north. | At most 0.5° deviation from the test values of the World Magnetic Model. |
| F-27 | S | After a fix, the app should say how the result can be improved. | Example: "Try again around 12:30, when the sun is highest." |
| F-28 | S | The app should detect measurements that contradict each other, e.g. after a change of place. | Contradictory test data triggers the notice. |

### 5.4 Result on the map

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-30 | M | The app must show subsolar point, circle of position, position and uncertainty area on a world map. | Lines across the date line and around the poles are drawn correctly. |
| F-31 | M | The map must support panning and zooming by touch, mouse and keyboard. | One button returns to the fitting view. |
| F-32 | M | The map must work without an external map service. | Using the map causes no third-party network requests. |
| F-33 | M | The app must also state the position as text. | Latitude, longitude, uncertainty in km. |
| F-34 | S | The app should name the nearest larger city and the country. | Example: "Somewhere around Strasbourg, ± 600 km." |
| F-35 | S | The app should explain how altitude and direction lead to the position, with drawings the user can change. | Opened on request only, the sighting is kept. |

### 5.5 GPS comparison (addition)

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-40 | M | After a fix, the user must be able to reveal the GPS location deliberately. | Separate button that only appears once a position has been calculated. |
| F-41 | M | The app must show both places on the map and state the distance. | Distance in km along the earth's surface. |
| F-42 | M | The GPS location must not change the calculated position. | The position is identical before and after the reveal (automated test). |
| F-43 | S | The app should put the result into perspective. | It says whether the true place lies within the uncertainty area. |
| F-44 | C | The app could create an image of the result for sharing. | It does not contain the exact GPS location. |

### 5.6 Logbook and demo

| ID | Prio | Requirement | Acceptance criterion |
|---|---|---|---|
| F-50 | S | Measurements should survive a browser restart so that a fix can be refined later. | After closing and reopening, the user continues at the same point. |
| F-51 | S | The user should be able to delete single measurements. | The result is recalculated. |
| F-52 | M | All stored data must be deletable with one action. | The app's browser storage is empty afterwards. |
| F-53 | M | A demo mode must show the whole flow with simulated data, even without sensors and at night. | The flow up to the comparison takes less than 2 min. |
| F-54 | M | Simulated data must be labelled as demo throughout. | It is never mixed with real measurements. |
| F-55 | C | On devices without sensors, the user could enter altitude, direction and time by hand. | The result equals that of an identical measurement. |

## 6. Non-functional requirements

Structured along the quality characteristics of ISO/IEC 25010.

### 6.1 Accuracy

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-01 | M | From 2026 to 2035 the calculated solar position deviates by at most 0.02° from reference values. | Automated test against published values |
| NF-02 | M | With error-free test data, the calculated position is within 1 km of the true place. | Automated test for both hemispheres, near the equator and near the date line |
| NF-03 | M | The 90 % area contains the true place in 85 to 95 % of cases. | Simulation with at least 1000 runs |
| NF-04 | S | Precision fix with at least 2 h between measurements: field error at most 250 km. | At least three documented field tests |
| NF-05 | M | Quick fix: median field error at most 500 km. | At least ten documented field tests at three or more places |

### 6.2 Performance

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-10 | M | The result appears within 1 s after a measurement ends. | Measured on the test device |
| NF-11 | M | Scale and map react within 0.1 s and run at 30 frames per second or more. | Measured on the test device |
| NF-12 | M | The first visit transfers at most 1 MB. | Browser network analysis |
| NF-13 | S | On a 4G connection the start page is usable within 2.5 s. | Lighthouse with mobile throttling |

### 6.3 Usability and design

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-20 | M | New users get their first position within 2 min without help. | Test with at least three people |
| NF-21 | M | Each screen has one main action. In portrait mode it lies in the lower third. | Visual check |
| NF-22 | M | At most four groups of information are shown at once. | Visual check |
| NF-23 | M | Controls measure at least 44 × 44 CSS pixels. | Measured in the browser |
| NF-24 | M | Text has a contrast of at least 4.5:1. Colour is never the only carrier of meaning. | Automated and visual check |
| NF-25 | S | The app meets WCAG 2.1 AA as far as a camera-based app allows. | Keyboard and VoiceOver run-through |
| NF-26 | M | The design consistently follows Apple's system look (Human Interface Guidelines) in light and dark mode, with defined colour roles. | No fixed colours outside the central definitions |
| NF-27 | M | The interface is in English and explains technical terms when they first appear. | Visual check |

### 6.4 Compatibility

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-30 | M | All must-have functions work on an iPhone 16 with current Safari. | Complete run on the device |
| NF-31 | S | All must-have functions work on Android with current Chrome. | Run on at least one device |
| NF-32 | M | The demo mode works in current desktop versions of Chrome, Firefox, Safari and Edge. | Run in each browser |
| NF-33 | M | The layout works from 320 to 1920 pixels wide, portrait and landscape, without horizontal scrolling. | Check at 320, 375, 768, 1280 and 1920 pixels |
| NF-34 | M | The app copes with different sensor rates and measures the actual rate. | Test with 20, 60 and 100 Hz |

### 6.5 Reliability

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-40 | M | Without compass data the app still shows the circle of position. Failure of camera or GPS does not stop the rest. | Failure cases from F-05 |
| NF-41 | M | Damaged or outdated stored data does not crash the app. | Automated test with faulty data |
| NF-42 | S | After the first visit the app works without an internet connection. | Run in flight mode |

### 6.6 Privacy and security

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-50 | M | Measurements, camera image and location never leave the device. | Network analysis during a complete run |
| NF-51 | M | The app loads nothing from third-party servers and uses no cookies or analytics. | Network analysis |
| NF-52 | M | The camera image is only displayed, never stored. The GPS location is not stored permanently. | Code review, inspection of browser storage |
| NF-53 | M | The camera is active only in the viewfinder. | The system's camera indicator goes out in the map view |

### 6.7 Maintainability

| ID | Prio | Requirement | Verification |
|---|---|---|---|
| NF-60 | M | HTML, CSS and JavaScript are in separate files. JavaScript is split into modules with one task each. | Code review |
| NF-61 | M | Calculations are separate from interface and sensors and can be tested without a browser. | Tests run in Node.js |
| NF-62 | M | Solar position, position calculation and uncertainty are covered by automated tests. | All tests pass before each release |
| NF-63 | M | The code is formatted uniformly. The HTML is valid. | Formatter and validator.w3.org report no errors |
| NF-64 | M | README and code comments explain structure, method and reasons. | Code review |

## 7. Constraints

| ID | Constraint | Source |
|---|---|---|
| R-01 | Static website made of HTML, CSS and JavaScript, no server of our own | Assignment |
| R-02 | At least one HTML5 feature, more than 1000 lines of own code | Assignment |
| R-03 | Video of at most 60 s that shows the app in action and names the HTML5 feature, not just a screen recording | Assignment |
| R-04 | Individual submission | Statement by the developer |
| R-05 | Published on GitHub Pages, hence HTTPS and relative paths | Project decision |
| R-06 | iOS only provides orientation sensors over HTTPS and after consent | Platform |
| R-07 | Map data must be free to use and shipped with the app (e.g. Natural Earth, public domain) | Follows from F-32 and NF-51 |
| R-08 | Plain JavaScript modules, no framework | Project decision |

## 8. Assumptions and risks

**Assumptions**

| ID | Assumption | If it does not hold |
|---|---|---|
| A1 | When held as guided (F-17), the iPhone 16 measures the direction of the sun to within 3° (standard deviation). First test: 1.0° at one place. | Up to about 20°: relax NF-05 and present the result as a region. Beyond that: make the precision fix the main method. |
| A2 | The iPhone 16 measures the altitude of the sun to within 0.5° (standard deviation). First test: 0.2°. | The quick fix tolerates this, the precision fix does not. |
| A3 | The device clock is off by at most 2 s. | An error of 1 min shifts the position in Karlsruhe by about 18 km. |

**Risks**

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| RI-1 | The compass is unreliable when the iPhone is held upright. | high | high | Measure first (stage 0). Compare two procedures: reading the compass while aiming, and reading it with the phone flat, then following the turn with the motion sensors. |
| RI-2 | Magnets, cars or steel structures disturb the compass. | high | medium | Advice to step away, notice when the direction fluctuates, honest uncertainty area |
| RI-3 | There is too little sun in winter for tests and video. | high | medium | Use every clear day, record video material early, demo mode |
| RI-4 | Users look into the sun. | low | high | Warning (F-02), design keeps eyes on the screen |
| RI-5 | The scope is too large for one person. | medium | medium | Staged plan, could-have requirements last |

## 9. Implementation stages

Each stage results in a working, published version.

| Stage | Result | Requirements |
|---|---|---|
| 0 Feasibility | Compass and altitude accuracy on the iPhone are measured. A1, A2 and RI-1 are decided. | Altitude test (exists), compass test |
| 1 Core | Quick fix from the measurement through the map to the GPS comparison, plus demo mode | F-01 to F-05, F-10 to F-14, F-17, F-20, F-21, F-23, F-24, F-26, F-30 to F-33, F-40 to F-42, F-52 to F-54 |
| 2 Experience | Easier to understand, more surprising, works offline | F-15, F-27, F-34, F-35, F-43, NF-42 |
| 3 Refinement | Precision fix with later measurements | F-22, F-25, F-28, F-50, F-51, NF-04 |
| 4 Submission | Field tests, user test, documentation, video | NF-05, NF-20, R-03, then F-16, F-44 and F-55 |

Stage 3 can be dropped without affecting the rest.

## 10. Coverage of the grading criteria

| Criterion | Covered by |
|---|---|
| Idea | F-10, F-11, F-21, F-30, F-40: orientation sensors, camera, canvas, geolocation |
| Code Quality | NF-60 to NF-63 |
| Documentation | NF-64, this document |
| Technical sophistication | F-12, F-20 to F-26, NF-01 to NF-03, R-02 |
| Responsive | NF-33 |
| Novelty/Creativity | Section 1, F-21, F-35, F-40 |
| Design | NF-20 to NF-27 |

## 11. Open question

| No. | Question | Recommendation |
|---|---|---|
| Q1 | Does the app have to be shown on 19 January 2027 ("Final presentation")? | Ask the teaching staff. If so, stage 1 should be finished by then. |

## 12. Glossary

| Term | Meaning |
|---|---|
| Altitude | Angle between the horizon and the sun |
| Subsolar point | Place where the sun is directly overhead |
| Circle of position | All places that see the sun at the same altitude at the same moment |
| Fix | Position calculated from several pieces of information |
| Magnetic declination | Angle between magnetic north and true north |
| Refraction | The atmosphere makes the sun appear slightly higher than it is |

# Sextant

Web App, die den eigenen Standort ohne GPS bestimmt: Man peilt mit der Handykamera die Sonne an, und aus
Höhenwinkel und Uhrzeit ergibt sich, wo auf der Erde man stehen kann.

**Aktueller Stand:** Messtest. Die Seite vergleicht den gemessenen mit dem berechneten Höhenwinkel der Sonne
und zeigt so, wie genau das Verfahren auf einem Handy ist. 1° Fehler entspricht rund 111 km.

## Genutzte HTML5-Features

| API | Zweck |
|---|---|
| `DeviceOrientationEvent` | Höhenwinkel der Rückkamera |
| `getUserMedia` | Kamerabild als Sucher |
| Canvas | Drehbare Gradskala aus Messing |
| Geolocation | Vergleichswert (echter Standort) |

Alle Daten bleiben im Browser. Es gibt keinen Server und keine externen Bibliotheken.

## Aufbau

- `index.html`, `css/style.css`: Struktur und Gestaltung
- `js/main.js`: Ablauf und Anzeige
- `js/attitude.js`: Lagesensor und Höhenwinkel
- `js/solar.js`: Sonnenstand nach Meeus, Lichtbrechung
- `js/camera.js`: Kamerabild
- `js/demo.js`: simulierte Daten für den Demo-Modus
- `js/scale.js`: Gradskala
- `js/format.js`: Zahlen und Einheiten für die Anzeige
- `js/statistics.js`: Mittelwert und Standardabweichung
- `tests/`: Prüfung der Berechnungen gegen Referenzwerte

## Starten

```bash
python3 -m http.server 8765
```

Danach <http://localhost:8765> öffnen, oder <http://localhost:8765/?demo> für simulierte Daten ohne Sensoren. Auf dem Handy muss die Seite über HTTPS geladen werden, sonst gibt der
Browser Sensoren und Kamera nicht frei.

Tests (benötigt Node.js):

```bash
node --test tests/
```

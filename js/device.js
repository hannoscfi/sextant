/**
 * Everything the app needs from the phone: sensor, camera, location and time.
 * The demo mode provides an object with the same functions (see demo.js).
 */

import { AttitudeSensor } from "./attitude.js";
import { startCamera } from "./camera.js";

const LOCATION_TIMEOUT_MS = 20000;

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location access."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS },
    );
  });
}

export function createDevice() {
  return {
    sensor: new AttitudeSensor(),
    startCamera,
    locate,
    getNow: () => new Date(),
  };
}

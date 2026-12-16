/**
 * Rear camera as viewfinder. The image is only displayed, never recorded.
 */

/**
 * @param {HTMLVideoElement} video Element that shows the camera image
 */
export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not allow camera access.");
  }
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "environment" },
  });
  await video.play();
}

/** Switches the camera off, so that its indicator light goes out as well. */
export function stopCamera(video) {
  for (const track of video.srcObject?.getTracks() ?? []) {
    track.stop();
  }
  video.srcObject = null;
}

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

/**
 * Rückkamera als Sucher. Es wird nur angezeigt, nichts aufgenommen.
 */

/**
 * @param {HTMLVideoElement} video Element, in dem das Kamerabild erscheint
 */
export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Dieser Browser erlaubt keinen Kamerazugriff.");
  }
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "environment" },
  });
  await video.play();
}

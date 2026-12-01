/** Window event that asks the header to open the upload window. */
export const OPEN_UPLOAD_EVENT = "oddframed:open-upload";

export function openUploadWindow() {
  window.dispatchEvent(new Event(OPEN_UPLOAD_EVENT));
}

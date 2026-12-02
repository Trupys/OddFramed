/** Window event that asks the header to open the upload window. */
export const OPEN_UPLOAD_EVENT = "oddframed:open-upload";

export function openUploadWindow() {
  window.dispatchEvent(new Event(OPEN_UPLOAD_EVENT));
}

export const OPEN_PRICING_EVENT = "oddframed:open-pricing";

/** Opens the plans window (from anywhere, e.g. the Settings page). */
export function openPricingWindow() {
  window.dispatchEvent(new Event(OPEN_PRICING_EVENT));
}

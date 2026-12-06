/**
 * Phones name each of their cameras in a photo's lens field with the exact
 * optics, e.g. "iPhone 17 Pro back triple camera 6.765mm f/1.78". Those are
 * real, different cameras (main, ultra wide, telephoto, front), but the
 * numbers mean little to people, so they are shown the way the phone's own
 * camera app names them: "iPhone 17 Pro Main camera".
 *
 * Back cameras are told apart by their optics, which holds for every iPhone
 * and Pixel so far: ultra wides have the shortest lens (under 3 mm), and
 * telephotos the slowest aperture (f/2 or more) of the rest.
 */
const PHONE_LENS = /^(.+?)\s+(back|front)\b[^\d]*?\bcamera\s+(\d+(?:\.\d+)?)\s*mm\s+f\/?(\d+(?:\.\d+)?)$/i;

export function lensName(lens: string): string {
  const match = PHONE_LENS.exec(lens.trim());
  if (!match) return lens;
  const [, phone, side, mm, f] = match;
  const focal = Number(mm);
  const aperture = Number(f);
  const kind =
    side.toLowerCase() === "front" ? "Front" : focal < 3 ? "Ultra Wide" : aperture >= 2 ? "Telephoto" : "Main";
  return `${phone} ${kind} camera`;
}

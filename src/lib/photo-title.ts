// A readable title for a new photo, from its file name.

/** Names cameras and phones give files: IMG_1234, DSC_0042, PXL_2024…, CRW_1507, 20240714_183005… */
const CAMERA_NAME =
  /^(img|dsc|dscf|dscn|_dsc|_mg|mg|crw|cr2|pxl|gopr|gp|dji|p\d{3}|r\d{3}|sam|wp|photo|image|screenshot|screen shot|scan)?[\s_-]*\d{3,}([\s_-]\d+)*(\s*\(\d+\))?$/i;

/** "IMG_1555" -> "" (no meaningful name); "arch-landscape" -> "Arch landscape". */
function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  if (!base || CAMERA_NAME.test(base) || /^[0-9a-f-]{20,}$/i.test(base)) return "";
  const words = base.replace(/[_]+/g, " ").replace(/(?<=\w)-(?=\w)/g, " ").replace(/\s+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Fallback title from the date taken: "14 July 2025". */
function titleFromDate(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "";
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** The title a new photo starts with. */
export function suggestedTitle(fileName: string, takenAt?: string): string {
  return titleFromFileName(fileName) || titleFromDate(takenAt) || "Untitled";
}

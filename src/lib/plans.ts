import { COLLECTION_LIMITS, formatBytes, PHOTO_LIMITS, STORAGE_LIMITS } from "@/lib/constants";

export type Plan = {
  id: "free" | "pro" | "ultra";
  name: string;
  price: string;
  /** "forever" or "/ month". */
  period: string;
  storage: string;
  photos: string;
  description: string;
  features: string[];
  popular: boolean;
};

/** The plans, as the plans window and the Plans page show them. Limits come from lib/constants.ts. */
export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    period: "forever",
    storage: formatBytes(STORAGE_LIMITS.free),
    photos: `${PHOTO_LIMITS.free} Photos`,
    description: "Great for trying out OddFramed",
    features: [
      "Interactive Map & 3D Globe",
      "Automatic Location & Camera Data",
      `Up to ${COLLECTION_LIMITS.free} Collections`,
      `${formatBytes(STORAGE_LIMITS.free)} Cloud Storage`,
    ],
    popular: false,
  },
  {
    id: "pro",
    name: "Pro",
    price: "$3.99",
    period: "/ month",
    storage: formatBytes(STORAGE_LIMITS.pro),
    photos: `${PHOTO_LIMITS.pro.toLocaleString()} Photos`,
    description: "Perfect for active photographers",
    features: [
      "All Free Features Included",
      `${formatBytes(STORAGE_LIMITS.pro)} Cloud Storage`,
      `Up to ${PHOTO_LIMITS.pro.toLocaleString()} Full-Resolution Photos`,
      `Up to ${COLLECTION_LIMITS.pro.toLocaleString()} Collections`,
      "Cancel Anytime",
    ],
    popular: true,
  },
  {
    id: "ultra",
    name: "Ultra",
    price: "$9.99",
    period: "/ month",
    storage: formatBytes(STORAGE_LIMITS.ultra),
    photos: `${PHOTO_LIMITS.ultra.toLocaleString()} Photos`,
    description: "Maximum capacity for massive archives",
    features: [
      "All Pro Features Included",
      `${formatBytes(STORAGE_LIMITS.ultra)} Cloud Storage`,
      `Up to ${PHOTO_LIMITS.ultra.toLocaleString()} Full-Resolution Photos`,
      `Up to ${COLLECTION_LIMITS.ultra.toLocaleString()} Collections`,
      "Cancel Anytime",
    ],
    popular: false,
  },
];

/** "500 MB, 35 photos and 3 collections" */
export const FREE_PLAN_LIMITS = `${formatBytes(STORAGE_LIMITS.free)}, ${PHOTO_LIMITS.free} photos and ${COLLECTION_LIMITS.free} collections`;
/** "Free plan: 500 MB, 35 photos and 3 collections. No card needed." */
export const FREE_PLAN_NOTE = `Free plan: ${FREE_PLAN_LIMITS}. No card needed.`;

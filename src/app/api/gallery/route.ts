import { NextResponse } from "next/server";
import { getGalleryData } from "@/lib/gallery-provider";

export async function GET() {
  try {
    const data = await getGalleryData();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch gallery data" }, { status: 500 });
  }
}

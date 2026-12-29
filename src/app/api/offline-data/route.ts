import { NextResponse } from "next/server";
import { getAllSongs, getCategories } from "@/lib/data";

export const dynamic = "force-dynamic";

/** GET /api/offline-data — catálogo completo para guardar en el dispositivo (uso sin conexión). */
export async function GET() {
  const [songs, categories] = await Promise.all([getAllSongs(), getCategories()]);
  return NextResponse.json({ songs, categories, syncedAt: Date.now() });
}

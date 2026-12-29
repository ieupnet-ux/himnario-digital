import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateChords } from "@/lib/ai-chords";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // la IA puede tardar unos segundos

const MAX_CHARS = 8000;

/**
 * POST /api/ai/chords  { lyrics, key?, title? }
 * Devuelve la letra con acordes en Do Re Mi. Solo para editores y administradores.
 */
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Iniciá sesión para usar esta función." }, { status: 401 });

  const { data: profile } = await supabase.from("users").select("role").eq("id", user.id).maybeSingle<{ role: string }>();
  if (!profile || (profile.role !== "admin" && profile.role !== "editor")) {
    return NextResponse.json({ error: "Solo editores y administradores pueden usar esta función." }, { status: 403 });
  }

  let body: { lyrics?: unknown; key?: unknown; title?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const lyrics = typeof body.lyrics === "string" ? body.lyrics.trim() : "";
  if (!lyrics) return NextResponse.json({ error: "Pegá la letra de la canción." }, { status: 400 });
  if (lyrics.length > MAX_CHARS) {
    return NextResponse.json({ error: `La letra es demasiado larga (máximo ${MAX_CHARS} caracteres).` }, { status: 400 });
  }
  const key = typeof body.key === "string" && body.key.trim() ? body.key.trim().slice(0, 12) : undefined;
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 150) : undefined;

  try {
    const result = await generateChords({ lyrics, key, title });
    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error desconocido";
    if (msg === "NO_API_KEY") {
      return NextResponse.json(
        { error: "Falta configurar la clave de la IA. Agregá GEMINI_API_KEY (gratis) o ANTHROPIC_API_KEY en las variables de entorno de Vercel y volvé a desplegar." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

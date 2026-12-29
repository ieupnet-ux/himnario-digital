/**
 * Armado de acordes con IA (solo servidor).
 * La IA recibe la letra y devuelve la misma letra con los acordes en Do Re Mi
 * entre corchetes. Después se comprueba que NO haya cambiado ni una palabra.
 */
import { isSectionLine, parseLineWithChords, stripChords } from "./chords";

const SYSTEM_PROMPT = `Sos un músico arreglista de una iglesia pentecostal de Argentina. Tu tarea es agregarle acordes a la letra de una alabanza o himno para que un guitarrista o tecladista pueda tocarla en la congregación.

REGLAS ESTRICTAS
1. NO cambies la letra: ni una palabra, ni una tilde, ni signos, ni mayúsculas, ni el orden, ni los saltos de línea ni las líneas en blanco. Solo insertás acordes.
2. Los acordes van entre corchetes, pegados justo antes de la sílaba donde cambia el acorde, en formato ChordPro. Ejemplo: "[Sol]Grande es tu [Re]amor por [Mim]mí, Se[Do]ñor".
3. Usá notación latina (Do, Re, Mi, Fa, Sol, La, Si) con # o b si hace falta, y sufijos simples: m (menor), 7, sus4, maj7. Ejemplos válidos: [Do] [Rem] [Sol7] [Fa#m] [Sib] [Mim/Si].
4. Armonía sencilla y típica de la música congregacional (grados I, IV, V, vi; a veces ii o III7). Un cambio de acorde por frase o cada dos frases suele alcanzar. Repetí la misma progresión en estrofas y coros equivalentes. No llenes cada palabra de acordes.
5. Mantené los títulos de sección tal como vienen ("CORO:", "[Coro]", "Estrofa 1"…). Si una línea es solo un título, no le pongas acordes.
6. Si la letra ya trae acordes entre corchetes, respetalos y completá solo lo que falte.

FORMATO DE RESPUESTA (sin explicaciones, sin comillas, sin bloques de código)
Primera línea: TONO: <acorde de la tonalidad, p. ej. Sol o Rem>
Segunda línea: ---
Desde la tercera línea: la letra completa con los acordes.`;

export function buildUserPrompt(lyrics: string, key?: string, title?: string): string {
  const keyLine = key
    ? `Tonalidad pedida: ${key}. Usá esa tonalidad.`
    : "Tonalidad: elegí la más cómoda para cantar en congregación (rango vocal medio).";
  return `${title ? `Título: ${title}\n` : ""}${keyLine}\n\nLETRA:\n<<<\n${lyrics}\n>>>`;
}

export interface AiChordsResult {
  key: string;
  lyrics: string;
  /** Acordes reconocidos en el resultado. */
  chordCount: number;
  /** Corchetes que no son acordes ni títulos de sección (revisar a mano). */
  unrecognized: number;
  /** true si la IA modificó el texto de la letra (hay que revisarla). */
  lyricsChanged: boolean;
}

/** Texto comparable: sin acordes, sin espacios repetidos, sin mayúsculas. */
function comparable(s: string): string {
  return stripChords(s).replace(/\s+/g, " ").trim().toLowerCase();
}

/** Interpreta la respuesta de la IA ("TONO: Sol" / "---" / letra). */
export function parseAiResponse(raw: string, original: string): AiChordsResult {
  let text = raw.trim().replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "");
  let key = "";
  const m = text.match(/^\s*TONO\s*:\s*([^\n]+)\n/i);
  if (m) {
    key = m[1].trim();
    text = text.slice(m[0].length).replace(/^\s*-{3,}\s*\n/, "");
  }
  const lyrics = text.replace(/\s+$/, "");

  let chordCount = 0;
  let unrecognized = 0;
  for (const line of lyrics.split(/\r?\n/)) {
    if (isSectionLine(line)) continue;
    const parsed = parseLineWithChords(line);
    chordCount += parsed.chordPositions.length;
    // lo que quede entre corchetes en el texto limpio no se pudo interpretar como acorde
    unrecognized += (parsed.cleanText.match(/\[[^\]]*\]/g) ?? []).length;
  }
  return { key, lyrics, chordCount, unrecognized, lyricsChanged: comparable(lyrics) !== comparable(original) };
}

/** Llama a la API de Anthropic. Lanza Error con mensaje en español si algo falla. */
export async function generateChords(opts: { lyrics: string; key?: string; title?: string }): Promise<AiChordsResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("NO_API_KEY");

  const base = process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com";
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5",
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserPrompt(opts.lyrics, opts.key, opts.title) }],
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 401) throw new Error("La clave de la IA (ANTHROPIC_API_KEY) no es válida.");
    if (res.status === 429) throw new Error("La IA está recibiendo demasiados pedidos. Probá de nuevo en un minuto.");
    throw new Error(`La IA respondió con error ${res.status}. ${detail.slice(0, 200)}`);
  }
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (json.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  if (!text.trim()) throw new Error("La IA no devolvió texto. Probá de nuevo.");
  return parseAiResponse(text, opts.lyrics);
}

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

type Provider = "gemini" | "anthropic";

/** Elige proveedor: AI_PROVIDER manda; si no, Gemini (gratis) si hay clave, si no Anthropic. */
function pickProvider(): Provider | null {
  const forced = process.env.AI_PROVIDER?.toLowerCase();
  if (forced === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (forced === "anthropic" && process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
}

function httpError(provider: string, status: number, detail: string): Error {
  if (status === 401 || status === 403 || (status === 400 && /API key/i.test(detail))) {
    return new Error(`La clave de la IA (${provider}) no es válida o no tiene permiso.`);
  }
  if (status === 429) return new Error("Se alcanzó el límite gratuito de la IA (por minuto o por día). Esperá un momento y probá de nuevo.");
  return new Error(`La IA respondió con error ${status}. ${detail.slice(0, 200)}`);
}

async function callGemini(prompt: string): Promise<string> {
  const base = process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com";
  const model = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const res = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 8192 },
    }),
  });
  if (!res.ok) throw httpError("Gemini", res.status, await res.text().catch(() => ""));
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
}

async function callAnthropic(prompt: string): Promise<string> {
  const base = process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com";
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5",
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw httpError("Anthropic", res.status, await res.text().catch(() => ""));
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (json.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
}

/** Genera los acordes. Lanza Error con mensaje en español si algo falla. */
export async function generateChords(opts: { lyrics: string; key?: string; title?: string }): Promise<AiChordsResult> {
  const provider = pickProvider();
  if (!provider) throw new Error("NO_API_KEY");
  const prompt = buildUserPrompt(opts.lyrics, opts.key, opts.title);
  const text = provider === "gemini" ? await callGemini(prompt) : await callAnthropic(prompt);
  if (!text.trim()) throw new Error("La IA no devolvió texto. Probá de nuevo.");
  return parseAiResponse(text, opts.lyrics);
}

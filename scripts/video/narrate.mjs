// Voices each scene of video/script.json with ElevenLabs text-to-speech -> .data/video/audio/<scene>.mp3
//   node scripts/video/narrate.mjs [sceneId ...]     (no ids = every scene that has no audio yet; --force redoes them)
// The API key comes from ELEVENLABS_API_KEY, loaded from the project's .env (written by `elevenlabs onboard init`).
import { existsSync, mkdirSync, readFileSync, createWriteStream } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
if (!process.env.ELEVENLABS_API_KEY && existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY not set: run `npx -y @elevenlabs/cli@latest onboard init` in the project folder");
const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");

const script = JSON.parse(readFileSync(join(ROOT, "video", "script.json"), "utf8"));
const OUT = join(ROOT, ".data", "video", "audio");
mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.filter((a) => !a.startsWith("--"));
const client = new ElevenLabsClient();
const { voiceId, modelId, stability, similarityBoost } = script.voice;

const scenes = script.scenes;
let chars = 0;
for (let i = 0; i < scenes.length; i++) {
  const s = scenes[i];
  const file = join(OUT, `${s.id}.mp3`);
  if (only.length && !only.includes(s.id)) continue;
  if (!only.length && !force && existsSync(file)) { console.log(`skip ${s.id} (exists)`); continue; }
  // request stitching: tell the model what comes before and after, so the scenes sound like one take
  const audio = await client.textToSpeech.convert(voiceId, {
    text: s.narration,
    modelId,
    outputFormat: "mp3_44100_128",
    applyTextNormalization: "on",
    voiceSettings: { stability, similarityBoost },
    previousText: scenes[i - 1]?.narration,
    nextText: scenes[i + 1]?.narration,
  });
  await pipeline(Readable.fromWeb(audio), createWriteStream(file));
  chars += s.narration.length;
  console.log(`voiced ${s.id} -> ${file}`);
}
console.log(`characters sent: ${chars}`);

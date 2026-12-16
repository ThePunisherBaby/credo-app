#!/usr/bin/env node
// generate-rosary-audio.js — One-time ElevenLabs generator for every Rosary prayer segment.
// Usage:  ELEVENLABS_API_KEY=sk_... node backend/scripts/generate-rosary-audio.js [--only=a.mp3,b.mp3] [--force] [--dry]
// Output: backend/src/assets/rosary/*.mp3 (bundled with the app; server never calls ElevenLabs at runtime)

const fs = require('fs');
const path = require('path');
const { ROSARY_VOICES, allSegments } = require('../src/services/rosaryScript');

const OUT_DIR = path.join(__dirname, '..', 'src', 'assets', 'rosary');
const MODEL_ID = 'eleven_multilingual_v2';
const OUTPUT_FORMAT = 'mp3_44100_128';
const VOICE_SETTINGS = {
  stability: 0.62,
  similarity_boost: 0.8,
  style: 0.08,
  use_speaker_boost: true,
  speed: 0.92,
};

const args = process.argv.slice(2);
const force = args.includes('--force');
const dry = args.includes('--dry');
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean)) : null;

async function synth(segment, apiKey) {
  const voiceId = ROSARY_VOICES[segment.voice].id;
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=${OUTPUT_FORMAT}`;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: segment.text,
        model_id: MODEL_ID,
        voice_settings: VOICE_SETTINGS,
      }),
    });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 2048) throw new Error(`Audio too small for ${segment.file}`);
      return buf;
    }
    const body = await res.text().catch(() => '');
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2500 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${res.status} for ${segment.file}: ${body.slice(0, 300)}`);
  }
  throw new Error(`Failed ${segment.file}`);
}

async function main() {
  const apiKey = String(process.env.ELEVENLABS_API_KEY || '').trim();
  const segments = allSegments().filter((s) => !only || only.has(s.file));
  const pending = segments.filter((s) => force || !fs.existsSync(path.join(OUT_DIR, s.file)));
  const chars = pending.reduce((n, s) => n + s.text.length, 0);
  console.log(`SEGMENTS_TOTAL=${segments.length} PENDING=${pending.length} CHARS=${chars}`);
  if (dry) return;
  if (!apiKey.startsWith('sk_')) throw new Error('ELEVENLABS_API_KEY missing or invalid');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const seg of pending) {
    const buf = await synth(seg, apiKey);
    fs.writeFileSync(path.join(OUT_DIR, seg.file), buf);
    console.log(`OK ${seg.file} (${seg.voice}) ${buf.length} bytes`);
  }
  console.log('DONE');
}

main().catch((err) => {
  console.error('GENERATION_FAILED:', err.message);
  process.exit(1);
});

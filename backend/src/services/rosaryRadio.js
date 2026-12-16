// rosaryRadio.js — 24/7 Automated Live Rosary Radio Service on VPS
// Timezone: America/Santo_Domingo (UTC-4)
// Scheduled Group Rosaries: 07:00, 14:00 (2 PM), 16:00 (4 PM), 20:00 (8 PM)
// Features:
// 1. Complete 5-decade (50 Ave Marías) antiphonal Rosary voiced by ElevenLabs (Guía + Respuesta),
//    pre-generated ONCE and bundled in src/assets/rosary/*.mp3 (see services/rosaryScript.js).
//    The server never synthesizes Rosary voices at runtime and never downloads audio from YouTube.
// 2. Continuous between-hours Catholic instrumental interlude with bundled schedule announcements.
// 3. Full Rosary sets by day (Gozosos, Dolorosos, Gloriosos, Luminosos) assembled locally with ffmpeg.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { pool } = require('../db/pool');
const { formatTextForSpeech } = require('../utils/speechText');
const {
  MYSTERY_META,
  COMMON_SEGMENTS,
  INTERLUDE_SEGMENTS,
  mysterySegments,
} = require('./rosaryScript');

const CACHE_DIR = path.join(os.tmpdir(), 'credo-rosary-v3');
const ROSARY_ASSETS_DIR = path.join(__dirname, '..', 'assets', 'rosary');
const BUNDLED_BG_MUSIC = path.join(__dirname, '..', 'assets', 'bg_music.mp3');
const SCHEDULE_HOURS = [7, 14, 16, 20]; // 7 AM, 2 PM, 4 PM, 8 PM RD time
const ROSARY_DURATION_MIN = 25;

// Gospel/Liturgy dynamic TTS voices (used only by /api/v1/rosary/tts, not by the Rosary itself)
const VOICE_LEADER = 'es-DO-EmilioNeural';

// Final broadcast format: 44.1 kHz mono MP3 CBR 64 kbps (the /stream pump assumes 8000 bytes/sec)
const OUT_AUDIO_ARGS = ['-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k'];
const PCM_ARGS = ['-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le'];

const MYSTERIES = MYSTERY_META;

function computeEasterDate(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function getSantoDomingoNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Santo_Domingo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
    hour12: false,
  }).formatToParts(now);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const wkMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    dow: wkMap[map.weekday] ?? now.getUTCDay(),
  };
}

function getLiturgicalContext() {
  const sd = getSantoDomingoNow();
  const todayUTC = new Date(Date.UTC(sd.year, sd.month - 1, sd.day));
  const easter = computeEasterDate(sd.year);
  const diffDays = Math.round((todayUTC - easter) / 86400000);

  const xmas = new Date(Date.UTC(sd.year, 11, 25));
  const xmasDow = xmas.getUTCDay();
  const adventStart = new Date(Date.UTC(sd.year, 11, 25 - (xmasDow === 0 ? 28 : 21 + xmasDow)));

  let season = 'Tiempo Ordinario';
  let seasonCode = 'ordinary';

  if (
    (sd.month === 12 && sd.day >= 25) ||
    (sd.month === 1 && sd.day <= 12)
  ) {
    season = 'Tiempo de Navidad';
    seasonCode = 'christmas';
  } else if (todayUTC >= adventStart && sd.month === 12 && sd.day < 25) {
    season = 'Tiempo de Adviento';
    seasonCode = 'advent';
  } else if (diffDays >= -46 && diffDays < 0) {
    season = diffDays >= -7 ? 'Semana Santa' : 'Tiempo de Cuaresma';
    seasonCode = 'lent';
  } else if (diffDays >= 0 && diffDays <= 49) {
    season = 'Tiempo Pascual';
    seasonCode = 'easter';
  }

  let mysteryKey = 'glorious';
  if (sd.dow === 1 || sd.dow === 6) mysteryKey = 'joyful';
  else if (sd.dow === 2 || sd.dow === 5) mysteryKey = 'sorrowful';
  else if (sd.dow === 4) mysteryKey = 'luminous';
  else if (sd.dow === 0) {
    if (seasonCode === 'advent' || seasonCode === 'christmas') mysteryKey = 'joyful';
    else if (seasonCode === 'lent') mysteryKey = 'sorrowful';
    else mysteryKey = 'glorious';
  }

  const isRosaryHour = SCHEDULE_HOURS.includes(sd.hour) && sd.minute < ROSARY_DURATION_MIN;

  let nextHour = SCHEDULE_HOURS.find(
    (h) => h > sd.hour || (h === sd.hour && sd.minute < ROSARY_DURATION_MIN)
  );
  let daysAhead = 0;
  if (nextHour === undefined) {
    nextHour = SCHEDULE_HOURS[0];
    daysAhead = 1;
  }

  const nowSecOfDay = sd.hour * 3600 + sd.minute * 60 + sd.second;
  const nextStartSec = daysAhead * 86400 + nextHour * 3600;
  const secondsUntilNext = Math.max(0, nextStartSec - nowSecOfDay);

  const fmtHour = (h) => (h === 0 ? '12:00 AM' : h < 12 ? `${h}:00 AM` : h === 12 ? '12:00 PM' : `${h - 12}:00 PM`);
  const weeklyCalendar = [
    { dow: 1, short: 'Lun', day: 'Lunes', mysteryKey: 'joyful', mysteryName: 'Gozosos' },
    { dow: 2, short: 'Mar', day: 'Martes', mysteryKey: 'sorrowful', mysteryName: 'Dolorosos' },
    { dow: 3, short: 'Mié', day: 'Miércoles', mysteryKey: 'glorious', mysteryName: 'Gloriosos' },
    { dow: 4, short: 'Jue', day: 'Jueves', mysteryKey: 'luminous', mysteryName: 'Luminosos' },
    { dow: 5, short: 'Vie', day: 'Viernes', mysteryKey: 'sorrowful', mysteryName: 'Dolorosos' },
    { dow: 6, short: 'Sáb', day: 'Sábado', mysteryKey: 'joyful', mysteryName: 'Gozosos' },
    {
      dow: 0,
      short: 'Dom',
      day: 'Domingo',
      mysteryKey: seasonCode === 'lent' ? 'sorrowful' : seasonCode === 'advent' || seasonCode === 'christmas' ? 'joyful' : 'glorious',
      mysteryName: seasonCode === 'lent' ? 'Dolorosos' : seasonCode === 'advent' || seasonCode === 'christmas' ? 'Gozosos' : 'Gloriosos',
    },
  ].map((item) => ({ ...item, is_today: item.dow === sd.dow }));

  return {
    timezone: 'America/Santo_Domingo (UTC-4)',
    local_time: `${String(sd.hour).padStart(2, '0')}:${String(sd.minute).padStart(2, '0')}`,
    today_dow: sd.dow,
    liturgical_season: season,
    season_code: seasonCode,
    use_regina_caeli: seasonCode === 'easter',
    available_anytime: true,
    mystery: MYSTERIES[mysteryKey],
    all_mysteries: MYSTERIES,
    repertoire: {},
    weekly_calendar: weeklyCalendar,
    is_live_rosary: isRosaryHour,
    mode: isRosaryHour ? 'rosary' : 'interlude',
    active_slot_label: `${MYSTERIES[mysteryKey].name} · Disponible a cualquier hora`,
    next_rosary_label: fmtHour(nextHour),
    seconds_until_next: secondsUntilNext,
    schedule_hours: SCHEDULE_HOURS.map(fmtHour),
    audio_url: '/api/v1/rosary/audio/today',
  };
}

function runProcess(cmd, args, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    let stderr = '';
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    proc.stderr?.on('data', (d) => { stderr += d.toString(); });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-240)}`));
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

// Synthesize human neural speech with Microsoft Edge Neural TTS (es-DO-EmilioNeural / es-DO-RamonaNeural)
// Falls back to Google Translate TTS only if edge-tts fails.
async function synthesizeSpeechToFile(text, outPath, voice = VOICE_LEADER) {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 512) return outPath;
  const spokenText = formatTextForSpeech(text);
  if (!spokenText) throw new Error('Empty speech text');
  try {
    await runProcess('edge-tts', [
      '--voice', voice,
      '--rate=-6%',
      '--text', spokenText,
      '--write-media', outPath,
    ], 25000);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 512) return outPath;
  } catch (err) {
    console.warn(`[rosaryRadio] edge-tts fallback (${voice}):`, err.message);
  }

  // Fallback to Google Translate TTS chunked
  const parts = spokenText.match(/.{1,175}(?:\s|$)/g) || [spokenText];
  const bufs = [];
  for (const p of parts) {
    const clean = p.trim();
    if (!clean) continue;
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=es&client=tw-ob&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CredoRadio/2.0)' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) bufs.push(Buffer.from(await res.arrayBuffer()));
  }
  if (bufs.length === 0) throw new Error('Both edge-tts and fallback TTS failed');
  fs.writeFileSync(outPath, Buffer.concat(bufs));
  return outPath;
}

function getBgMusicFile() {
  if (fs.existsSync(BUNDLED_BG_MUSIC)) return BUNDLED_BG_MUSIC;
  return null;
}

function assetPath(file) {
  const p = path.join(ROSARY_ASSETS_DIR, file);
  if (!fs.existsSync(p) || fs.statSync(p).size < 2048) {
    throw new Error(`Missing bundled Rosary audio: ${file}`);
  }
  return p;
}

// Convert a bundled ElevenLabs MP3 into a uniform PCM WAV with leading/trailing silence trimmed
// and a short natural breath appended, so every segment concatenates seamlessly.
const normPromises = new Map();
function normalizedSegment(file, tailSec = 0.35) {
  const normDir = path.join(CACHE_DIR, 'norm');
  const outPath = path.join(normDir, file.replace(/\.mp3$/i, '.wav'));
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 4096) return Promise.resolve(outPath);
  if (normPromises.has(outPath)) return normPromises.get(outPath);

  const p = (async () => {
    fs.mkdirSync(normDir, { recursive: true });
    const src = assetPath(file);
    const tmp = `${outPath}.part.wav`;
    await runProcess('ffmpeg', [
      '-y', '-i', src,
      '-af', [
        'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.05',
        'areverse',
        'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.05',
        'areverse',
        `apad=pad_dur=${tailSec}`,
      ].join(','),
      ...PCM_ARGS, tmp,
    ], 60000);
    fs.renameSync(tmp, outPath);
    return outPath;
  })().finally(() => normPromises.delete(outPath));

  normPromises.set(outPath, p);
  return p;
}

async function silenceFile(seconds) {
  const normDir = path.join(CACHE_DIR, 'norm');
  fs.mkdirSync(normDir, { recursive: true });
  const outPath = path.join(normDir, `silence_${String(seconds).replace('.', '_')}.wav`);
  if (fs.existsSync(outPath)) return outPath;
  await runProcess('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
    '-t', String(seconds), ...PCM_ARGS, outPath,
  ]);
  return outPath;
}

async function concatToMp3(entries, outPath, tmpDir, timeoutMs = 120000) {
  const listFile = path.join(tmpDir, `concat_${path.basename(outPath)}.txt`);
  fs.writeFileSync(listFile, entries.map((f) => `file '${f}'`).join('\n'));
  await runProcess('ffmpeg', [
    '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
    ...OUT_AUDIO_ARGS, outPath,
  ], timeoutMs);
}

async function mixWithBackground(voicePath, targetPath, bgVolume) {
  const bgFile = getBgMusicFile();
  if (!bgFile) {
    fs.copyFileSync(voicePath, targetPath);
    return;
  }
  await runProcess('ffmpeg', [
    '-y',
    '-i', voicePath,
    '-stream_loop', '-1', '-i', bgFile,
    '-filter_complex',
    `[0:a]volume=1.0[v];[1:a]aresample=44100,aformat=channel_layouts=mono,volume=${bgVolume}[bg];[v][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[out]`,
    '-map', '[out]',
    ...OUT_AUDIO_ARGS, targetPath,
  ], 180000);
}

const buildPromises = new Map();

async function ensureBroadcastFile(key) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });

  if (key === 'music') {
    const bg = getBgMusicFile();
    if (bg) return bg;
  }

  const targetPath = path.join(CACHE_DIR, `${key}.mp3`);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 30000) {
    return targetPath;
  }
  if (buildPromises.has(key)) return buildPromises.get(key);

  const task = (async () => {
    const tmpDir = path.join(CACHE_DIR, `build_${key}_${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const partial = path.join(tmpDir, 'final.mp3');
    try {
      if (key === 'interlude') {
        // Bundled ElevenLabs announcements separated by gentle instrumental slices
        const bgFile = getBgMusicFile();
        let musicSlice = null;
        if (bgFile) {
          musicSlice = path.join(tmpDir, 'music_slice.wav');
          await runProcess('ffmpeg', [
            '-y', '-ss', '8', '-t', '34', '-i', bgFile,
            '-af', 'afade=t=in:st=0:d=2,afade=t=out:st=31:d=3,volume=0.85',
            ...PCM_ARGS, musicSlice,
          ]);
        }
        const entries = [];
        for (const seg of INTERLUDE_SEGMENTS) {
          entries.push(await normalizedSegment(seg.file, 0.6));
          if (musicSlice) entries.push(musicSlice);
        }
        const voiceConcat = path.join(tmpDir, 'voice_concat.mp3');
        await concatToMp3(entries, voiceConcat, tmpDir);
        await mixWithBackground(voiceConcat, partial, 0.26);
      } else {
        // Complete 5-decade (50 Ave Marías) antiphonal Rosary from bundled ElevenLabs segments
        const mKey = MYSTERIES[key] ? key : 'glorious';
        const { intro, decades } = mysterySegments(mKey);
        const pause = await silenceFile(1.2);
        const breath = await silenceFile(0.35);

        const common = {};
        for (const seg of COMMON_SEGMENTS) {
          common[seg.file] = await normalizedSegment(seg.file);
        }

        const entries = [
          await normalizedSegment(intro.file, 0.5),
          pause,
          common['sign_credo.mp3'],
          common['contrition_resp.mp3'],
          pause,
        ];

        for (const decade of decades) {
          entries.push(await normalizedSegment(decade.file, 0.5));
          entries.push(pause);
          entries.push(common['pn_leader.mp3'], common['pn_resp.mp3'], breath);
          for (let a = 0; a < 10; a += 1) {
            entries.push(common['ave_leader.mp3'], common['ave_resp.mp3']);
          }
          entries.push(breath, common['gloria_leader.mp3'], common['gloria_resp.mp3'], pause);
        }
        entries.push(common['salve.mp3']);

        const voiceOnly = path.join(tmpDir, 'rosary_voice.mp3');
        await concatToMp3(entries, voiceOnly, tmpDir, 180000);
        await mixWithBackground(voiceOnly, partial, 0.16);
      }

      fs.renameSync(partial, targetPath);
      return targetPath;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      buildPromises.delete(key);
    }
  })();

  buildPromises.set(key, task);
  return task;
}

async function resolveActiveAudioSource({ requestedSlot = '' } = {}) {
  const ctx = getLiturgicalContext();

  // 1. Determine target slot ('joyful' | 'sorrowful' | 'glorious' | 'luminous' | 'music' | 'interlude')
  let desiredSlot = ctx.is_live_rosary ? ctx.mystery.key : 'interlude';
  let isOnDemand = false;
  if (requestedSlot === 'today' || requestedSlot === 'mystery') {
    desiredSlot = ctx.mystery.key;
    isOnDemand = true;
  } else if (['joyful', 'sorrowful', 'glorious', 'luminous', 'music', 'interlude'].includes(requestedSlot)) {
    desiredSlot = requestedSlot;
    isOnDemand = requestedSlot !== 'interlude';
  }

  if (desiredSlot === 'music') {
    const bg = getBgMusicFile();
    if (bg) return { filePath: bg, title: 'Música Católica Instrumental de Oración', ctx, isOnDemand: true };
  }

  // 2. Check if CEO uploaded a custom track for this slot
  try {
    const slotsToCheck = desiredSlot === 'interlude' ? ['promo', 'interlude'] : [desiredSlot];
    const { rows } = await pool.query(
      `SELECT id, title, data FROM rosary_audio_tracks
        WHERE slot_type = ANY($1::text[])
        ORDER BY created_at DESC LIMIT 3`,
      [slotsToCheck]
    );
    if (rows.length > 0) {
      const pick = rows[Math.floor(Date.now() / 300000) % rows.length];
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const customPath = path.join(CACHE_DIR, `custom_${pick.id}.mp3`);
      if (!fs.existsSync(customPath)) {
        fs.writeFileSync(customPath, pick.data);
      }
      return { filePath: customPath, title: pick.title, ctx, isOnDemand };
    }
  } catch (err) {
    console.warn('[rosaryRadio] Custom track lookup failed:', err.message);
  }

  const titleFor = (slot) => (MYSTERIES[slot] ? `${MYSTERIES[slot].name} · Santo Rosario` : 'Credo Radio Rosario 24/7');

  // 3. If the target file is already built on disk, return it immediately
  const builtPath = path.join(CACHE_DIR, `${desiredSlot}.mp3`);
  if (fs.existsSync(builtPath) && fs.statSync(builtPath).size > 30000) {
    return { filePath: builtPath, title: titleFor(desiredSlot), ctx, isOnDemand };
  }

  // 4. Build (fast: local ffmpeg only). Wait briefly, otherwise serve instrumental music so there is never silence.
  const buildTask = ensureBroadcastFile(desiredSlot).catch((e) => {
    console.warn(`[rosaryRadio] build ${desiredSlot} err:`, e.message);
    return null;
  });

  const timeoutResult = await Promise.race([
    buildTask,
    new Promise((resolve) => setTimeout(() => resolve(null), isOnDemand ? 22000 : 4500)),
  ]);

  if (timeoutResult && fs.existsSync(timeoutResult)) {
    return { filePath: timeoutResult, title: titleFor(desiredSlot), ctx, isOnDemand };
  }

  if (fs.existsSync(BUNDLED_BG_MUSIC)) {
    return {
      filePath: BUNDLED_BG_MUSIC,
      title: 'Música Católica Instrumental de Oración · Preparando Rosario',
      ctx,
      isOnDemand,
    };
  }

  const finalPath = await buildTask;
  return { filePath: finalPath, title: 'Credo Radio Rosario 24/7', ctx, isOnDemand };
}

function warmUpRosaryCache() {
  (async () => {
    try {
      const ctx = getLiturgicalContext();
      console.log(`[rosaryRadio] Assembling ElevenLabs Rosary from bundled audio (Today: ${ctx.mystery.name})...`);
      await ensureBroadcastFile('interlude');
      await ensureBroadcastFile(ctx.mystery.key);
      for (const k of ['joyful', 'sorrowful', 'glorious', 'luminous']) {
        if (k !== ctx.mystery.key) {
          await ensureBroadcastFile(k);
        }
      }
      console.log('[rosaryRadio] All 4 ElevenLabs Rosary Mystery sets + Interlude ready!');
    } catch (err) {
      console.warn('[rosaryRadio] warmup warning:', err.message);
    }
  })();
}

module.exports = {
  CACHE_DIR,
  SCHEDULE_HOURS,
  MYSTERIES,
  getLiturgicalContext,
  resolveActiveAudioSource,
  synthesizeSpeechToFile,
  warmUpRosaryCache,
};

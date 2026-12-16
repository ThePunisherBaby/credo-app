const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { pool } = require('../db/pool');
const { apiCache } = require('../utils/fastCache');
const { uploadMediaBufferToEdge } = require('./splashAds');

const execFileAsync = promisify(execFile);

const FFMPEG_BIN = '/usr/bin/ffmpeg';
const OPTIMIZE_SIZE_THRESHOLD_BYTES = 10 * 1024 * 1024;
const MAX_SOURCE_BYTES = 500 * 1024 * 1024;
const NATIVE_VIDEO_RE = /^https:\/\/(media\.credoapp\.tech|st91130\.ispot\.cc)\//i;

const jobQueue = [];
const queuedPostIds = new Set();
let isRunning = false;
const stats = {
  processed: 0,
  optimized: 0,
  postersGenerated: 0,
  failed: 0,
  lastJobAt: null,
};

function getOptimizerStats() {
  return {
    ...stats,
    queued: jobQueue.length,
    running: isRunning,
  };
}

async function downloadToFile(url, outPath) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'CredoOptimizer/1.0' },
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} descargando video`);
  }
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_SOURCE_BYTES) {
    throw new Error('Video excede límite máximo de 500 MB');
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_SOURCE_BYTES) {
    throw new Error('Video excede límite máximo de 500 MB');
  }
  await fs.promises.writeFile(outPath, buf);
  return buf.length;
}

async function processJob({ postId, videoUrl, imageUrl }) {
  const inPath = path.join('/tmp', `credo-opt-${postId}.in.mp4`);
  const outPath = path.join('/tmp', `credo-opt-${postId}.out.mp4`);
  const posterPath = path.join('/tmp', `credo-opt-${postId}.poster.jpg`);

  try {
    if (!fs.existsSync(FFMPEG_BIN)) {
      return;
    }
    const origBytes = await downloadToFile(videoUrl, inPath);
    let nextVideoUrl = '';
    let posterSource = inPath;

    if (origBytes > OPTIMIZE_SIZE_THRESHOLD_BYTES) {
      await execFileAsync(
        FFMPEG_BIN,
        [
          '-y',
          '-i',
          inPath,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-vf',
          "scale='min(1280,iw)':-2",
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          outPath,
        ],
        { timeout: 180000, maxBuffer: 4 * 1024 * 1024 }
      );
      const outStat = await fs.promises.stat(outPath).catch(() => null);
      if (outStat && outStat.size > 0 && outStat.size < origBytes) {
        const outBuf = await fs.promises.readFile(outPath);
        nextVideoUrl = await uploadMediaBufferToEdge(outBuf, 'video/mp4', `vid-${postId}`);
        posterSource = outPath;
        stats.optimized += 1;
      }
    }

    let nextImageUrl = '';
    if (!imageUrl) {
      await execFileAsync(
        FFMPEG_BIN,
        [
          '-y',
          '-ss',
          '00:00:00.5',
          '-i',
          posterSource,
          '-vframes',
          '1',
          '-q:v',
          '4',
          '-vf',
          "scale='min(960,iw)':-2",
          posterPath,
        ],
        { timeout: 30000, maxBuffer: 2 * 1024 * 1024 }
      ).catch(() => {});

      const posterStat = await fs.promises.stat(posterPath).catch(() => null);
      if (posterStat && posterStat.size > 0) {
        const posterBuf = await fs.promises.readFile(posterPath);
        nextImageUrl = await uploadMediaBufferToEdge(posterBuf, 'image/jpeg', `poster-${postId}`);
        stats.postersGenerated += 1;
      }
    }

    if (nextVideoUrl || nextImageUrl) {
      const updates = [];
      const params = [postId];
      if (nextVideoUrl) {
        params.push(nextVideoUrl);
        updates.push(`video_url = $${params.length}`);
      }
      if (nextImageUrl) {
        params.push(nextImageUrl);
        updates.push(`image_url = $${params.length}`);
      }
      await pool.query(`UPDATE posts SET ${updates.join(', ')} WHERE id = $1`, params);
      apiCache.invalidate('posts:');
      apiCache.invalidate('vids:');
    }
    stats.processed += 1;
    stats.lastJobAt = new Date().toISOString();
  } catch (err) {
    stats.failed += 1;
    console.warn(`[mediaOptimizer/post-${postId}]`, err.message);
  } finally {
    await Promise.all([
      fs.promises.unlink(inPath).catch(() => {}),
      fs.promises.unlink(outPath).catch(() => {}),
      fs.promises.unlink(posterPath).catch(() => {}),
    ]);
  }
}

async function pumpQueue() {
  if (isRunning) return;
  isRunning = true;
  try {
    while (jobQueue.length > 0) {
      const job = jobQueue.shift();
      if (!job) continue;
      try {
        await processJob(job);
      } finally {
        queuedPostIds.delete(job.postId);
      }
    }
  } finally {
    isRunning = false;
  }
}

/**
 * Queues non-blocking background video optimization (+faststart) and poster extraction for native Vids.
 */
function enqueueVideoOptimization({ postId, videoUrl, imageUrl = '' }) {
  const numId = Number(postId);
  const cleanUrl = String(videoUrl || '').trim();
  if (!Number.isInteger(numId) || numId <= 0 || !NATIVE_VIDEO_RE.test(cleanUrl)) {
    return false;
  }
  if (queuedPostIds.has(numId)) return false;
  queuedPostIds.add(numId);
  jobQueue.push({
    postId: numId,
    videoUrl: cleanUrl,
    imageUrl: String(imageUrl || '').trim(),
  });
  setImmediate(() => {
    pumpQueue().catch(() => {});
  });
  return true;
}

module.exports = {
  enqueueVideoOptimization,
  getOptimizerStats,
};

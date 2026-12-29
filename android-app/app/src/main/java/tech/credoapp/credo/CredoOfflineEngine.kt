package tech.credoapp.credo

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * Native Local-First Offline Engine for Credo Android:
 * 1. Serves the exact 1:1 bundled Credo UI from APK/AAB assets/www/ at 0ms (works in Airplane Mode).
 * 2. Serves all 37 bundled ElevenLabs Rosary MP3 clips from assets/rosary/ with HTTP 206 Range streaming.
 * 3. Maintains a TEMPORARY, AUTOMATICALLY ROTATING OFFLINE PACK of up to:
 *      - 15 compressed Vids (MP4 via /api/v1/media/offline-video)
 *      - 100 compressed Posts (GZIP JSON + downscaled 720px WebP/JPEG compressed images)
 *    When the user goes offline, those 15 Vids + 100 Posts power the exact 1:1 Feed & Vids screens.
 *    The moment the user REGAINS internet connection, old temporary offline videos & pack files
 *    are deleted automatically and a fresh rotated batch of 15 new Vids + 100 fresh Posts is downloaded!
 * 4. Mirrors visited GET API responses into SQLite + supports manual temporary downloads.
 */
class CredoOfflineEngine(
    private val context: Context,
    private val emitJsEvent: (eventName: String, payloadJson: String) -> Unit
) {

    companion object {
        private const val DB_NAME = "credo_offline_v1.db"
        private const val DB_VERSION = 1
        private const val PREFS_NAME = "credo_offline_pack_prefs"
        private const val TARGET_OFFLINE_VIDS = 15
        private const val TARGET_OFFLINE_POSTS = 100
        private const val MAX_IMG_CACHE_BYTES = 60L * 1024L * 1024L
        private const val MAX_SINGLE_IMG_BYTES = 4L * 1024L * 1024L
        private const val MAX_DOWNLOAD_BYTES = 120L * 1024L * 1024L
        private const val MAX_API_BODY_BYTES = 2 * 1024 * 1024
        private const val MAX_PACK_IMG_WIDTH = 720
        private const val PACK_IMG_QUALITY = 66

        private val TRUSTED_AUTH_HOSTS = setOf(
            "credoapp.tech",
            "www.credoapp.tech",
            "media.credoapp.tech"
        )

        private val TRUSTED_DOWNLOAD_HOSTS = setOf(
            "credoapp.tech",
            "www.credoapp.tech",
            "media.credoapp.tech",
            "st91130.ispot.cc",
            "i.ytimg.com",
            "aire96fm.com.do",
            "www.aire96fm.com.do",
            "reflexionandolapalabra.com",
            "www.reflexionandolapalabra.com"
        )

        private const val LOCAL_HTML_CSP =
            "default-src 'self'; " +
            "script-src 'self' https://www.gstatic.com https://apis.google.com https://accounts.google.com https://static.cloudflareinsights.com; " +
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
            "font-src 'self' data: https://fonts.gstatic.com; " +
            "img-src 'self' data: blob: https:; " +
            "media-src 'self' blob: https://media.credoapp.tech https://st91130.ispot.cc https://paginas.moisespaulino.com; " +
            "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://accounts.google.com https://*.firebaseapp.com; " +
            "connect-src 'self' https://credoapp.tech https://www.credoapp.tech https://media.credoapp.tech https://st91130.ispot.cc https://*.googleapis.com https://accounts.google.com https://*.firebaseapp.com https://www.gstatic.com https://cloudflareinsights.com; " +
            "object-src 'none'; base-uri 'self'"

        private val STATIC_ROUTE_ALIASES = mapOf(
            "/" to "index.html",
            "/index.html" to "index.html",
            "/legal" to "legal.html",
            "/terminos" to "legal.html",
            "/terms" to "legal.html",
            "/terminos-y-condiciones" to "legal.html",
            "/privacidad" to "legal.html",
            "/privacy" to "legal.html",
            "/politica-de-privacidad" to "legal.html",
            "/pagos" to "legal.html",
            "/reembolsos" to "legal.html",
            "/refunds" to "legal.html",
            "/comunidad" to "legal.html",
            "/normas" to "legal.html",
            "/seguridad-infantil" to "legal.html",
            "/csae" to "legal.html",
            "/child-safety" to "legal.html",
            "/eliminar-cuenta" to "delete-account.html",
            "/desactivar-cuenta" to "delete-account.html",
            "/delete-account" to "delete-account.html",
            "/baja" to "delete-account.html",
            "/eliminar-datos" to "index.html",
            "/solicitud-eliminacion-datos" to "index.html",
            "/data-deletion" to "index.html"
        )

        private val CACHEABLE_API_PREFIXES = listOf(
            "/api/v1/posts",
            "/api/v1/vids",
            "/api/v1/reels",
            "/api/v1/stories",
            "/api/v1/prayers",
            "/api/v1/liturgy",
            "/api/v1/radio",
            "/api/v1/live/channels",
            "/api/v1/rosary/today",
            "/api/v1/rosary/tracks",
            "/api/v1/rosary/timeline",
            "/api/v1/units",
            "/api/v1/parishes",
            "/api/v1/users",
            "/api/v1/auth/me",
            "/api/v1/explore",
            "/api/v1/credo-one/plans",
            "/api/v1/platform-ads",
            "/api/v1/stats"
        )
    }

    private class OfflineDbHelper(ctx: Context) : SQLiteOpenHelper(ctx, DB_NAME, null, DB_VERSION) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS api_cache (
                    cache_key TEXT PRIMARY KEY,
                    status_code INTEGER NOT NULL,
                    mime_type TEXT NOT NULL,
                    body BLOB NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS downloads (
                    item_id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    title TEXT NOT NULL,
                    subtitle TEXT NOT NULL,
                    author_name TEXT NOT NULL,
                    body_text TEXT NOT NULL,
                    remote_media_url TEXT NOT NULL,
                    local_media_file TEXT NOT NULL,
                    media_mime TEXT NOT NULL,
                    media_bytes INTEGER NOT NULL,
                    remote_thumb_url TEXT NOT NULL,
                    local_thumb_file TEXT NOT NULL,
                    thumb_mime TEXT NOT NULL,
                    meta_json TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
        }

        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
    }

    private val appCtx = context.applicationContext
    private val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val dbHelper = OfflineDbHelper(appCtx)
    private val downloadsDir = File(appCtx.filesDir, "offline_downloads").apply { mkdirs() }
    private val imgCacheDir = File(appCtx.filesDir, "offline_img_cache").apply { mkdirs() }
    private val packDir = File(appCtx.filesDir, "offline_pack").apply { mkdirs() }
    private val packPostsFile = File(packDir, "posts_pack.json.gz")
    private val packVidsFile = File(packDir, "vids_pack.json.gz")

    private val downloadExecutor = Executors.newFixedThreadPool(2)
    private val packSyncExecutor = Executors.newSingleThreadExecutor()
    private val isSyncingPack = AtomicBoolean(false)
    private val activeDownloads = ConcurrentHashMap<String, Boolean>()
    private val bundledWwwIndex = HashSet<String>()
    private val bundledRosaryIndex = HashSet<String>()

    @Volatile private var syncStatusText = "idle"
    @Volatile private var syncVidsDone = 0
    @Volatile private var syncVidsTotal = 0
    @Volatile private var syncPostsCount = 0

    init {
        indexAssetsTree("www", "", bundledWwwIndex)
        indexAssetsTree("rosary", "", bundledRosaryIndex)
        syncVidsDone = prefs.getInt("pack_vids_count", 0)
        syncVidsTotal = TARGET_OFFLINE_VIDS
        syncPostsCount = prefs.getInt("pack_posts_count", 0)

        if (isOnline()) {
            val wasOffline = prefs.getBoolean("was_offline", false)
            if (wasOffline || !packPostsFile.exists() || !packVidsFile.exists()) {
                prefs.edit().putBoolean("was_offline", false).apply()
                triggerOfflinePackSync(rotateAndPurgeOld = wasOffline)
            }
        } else {
            prefs.edit().putBoolean("was_offline", true).apply()
        }
    }

    private fun indexAssetsTree(root: String, rel: String, out: MutableSet<String>) {
        val assetPath = if (rel.isEmpty()) root else "$root/$rel"
        val entries = try {
            appCtx.assets.list(assetPath) ?: emptyArray()
        } catch (_: Exception) {
            emptyArray()
        }
        if (entries.isEmpty()) {
            if (rel.isNotEmpty()) out.add(rel)
            return
        }
        for (name in entries) {
            val childRel = if (rel.isEmpty()) name else "$rel/$name"
            val childEntries = try {
                appCtx.assets.list("$root/$childRel") ?: emptyArray()
            } catch (_: Exception) {
                emptyArray()
            }
            if (childEntries.isEmpty()) {
                out.add(childRel)
            } else {
                indexAssetsTree(root, childRel, out)
            }
        }
    }

    fun hasBundledShell(): Boolean = bundledWwwIndex.contains("index.html")

    fun isOnline(): Boolean {
        return try {
            val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return true
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Exception) {
            true
        }
    }

    /**
     * Called by MainActivity's ConnectivityManager.NetworkCallback whenever network changes.
     * - Going offline: marks `was_offline = true` so we know temporary videos were used offline.
     * - Coming back online after being offline: PURGES all old temporary offline videos/downloads
     *   and downloads a brand-new rotated batch of 15 compressed Vids + 100 compressed Posts!
     */
    fun onConnectivityChanged(online: Boolean) {
        if (!online) {
            prefs.edit().putBoolean("was_offline", true).apply()
            return
        }
        val wasOffline = prefs.getBoolean("was_offline", false)
        val missingPack = !packPostsFile.exists() || !packVidsFile.exists()
        if (wasOffline) {
            prefs.edit().putBoolean("was_offline", false).apply()
            triggerOfflinePackSync(rotateAndPurgeOld = true)
        } else if (missingPack) {
            triggerOfflinePackSync(rotateAndPurgeOld = false)
        }
    }

    /**
     * Temporary Rolling Offline Pack Sync:
     * - When rotateAndPurgeOld=true (on reconnect or manual refresh): deletes ALL previous temporary
     *   videos/pack files & temporary single downloads, remembers previous Vid IDs to pick fresh Vids,
     *   and downloads up to 15 new compressed Vids + 100 fresh compressed Posts!
     */
    fun triggerOfflinePackSync(rotateAndPurgeOld: Boolean): Boolean {
        if (!isOnline()) return false
        if (!isSyncingPack.compareAndSet(false, true)) return true

        packSyncExecutor.execute {
            try {
                syncStatusText = "syncing"
                val prevVidIds = loadPreviousVidIds()

                if (rotateAndPurgeOld) {
                    purgeAllTemporaryOfflineMedia()
                    syncVidsDone = 0
                    syncPostsCount = 0
                }
                emitPackStatus(rotated = rotateAndPurgeOld)

                val baseUrl = BuildConfig.CREDO_URL.trimEnd('/')

                // 1. Fetch & compress up to 100 latest Posts + downscaled WebP/JPEG post images
                var savedPostsCount = 0
                try {
                    val postsConn = openHttp("$baseUrl/api/v1/posts?limit=$TARGET_OFFLINE_POSTS", null, 10000, 18000)
                    if (postsConn.responseCode == 200) {
                        val rawPosts = postsConn.inputStream.use { readBounded(it, MAX_API_BODY_BYTES) }
                        postsConn.disconnect()
                        val rootObj = JSONObject(String(rawPosts, Charsets.UTF_8))
                        val arr = rootObj.optJSONArray("posts") ?: JSONArray()
                        val limitCount = minOf(arr.length(), TARGET_OFFLINE_POSTS)
                        val compressedArr = JSONArray()
                        for (i in 0 until limitCount) {
                            if (!isOnline()) break
                            val p = arr.optJSONObject(i) ?: continue
                            val imgUrl = resolveAbsoluteUrl(p.optString("image_url", ""))
                            if (imgUrl.isNotEmpty()) {
                                val localImg = downloadAndCompressImageToPack(imgUrl, "pimg")
                                if (localImg != null) {
                                    p.put("image_url", "/offline-pack/$localImg")
                                }
                            }
                            val avUrl = resolveAbsoluteUrl(p.optString("author_avatar_url", ""))
                            if (avUrl.isNotEmpty()) {
                                val localAv = downloadAndCompressImageToPack(avUrl, "pav")
                                if (localAv != null) {
                                    p.put("author_avatar_url", "/offline-pack/$localAv")
                                }
                            }
                            compressedArr.put(p)
                            savedPostsCount += 1
                        }
                        rootObj.put("posts", compressedArr)
                        rootObj.put("offline_pack", true)
                        rootObj.put("compressed", true)
                        writeGzipBytes(packPostsFile, rootObj.toString().toByteArray(Charsets.UTF_8))
                        syncPostsCount = savedPostsCount
                        prefs.edit().putInt("pack_posts_count", savedPostsCount).apply()
                        emitPackStatus(rotated = rotateAndPurgeOld)
                    } else {
                        postsConn.disconnect()
                    }
                } catch (_: Exception) {}

                // 2. Fetch Vids catalog, rotate out previous batch when newer/other Vids exist, and download 15 compressed MP4s
                var savedVidsCount = 0
                val newVidIds = HashSet<String>()
                try {
                    val vidsConn = openHttp("$baseUrl/api/v1/vids", null, 10000, 18000)
                    if (vidsConn.responseCode == 200) {
                        val rawVids = vidsConn.inputStream.use { readBounded(it, MAX_API_BODY_BYTES) }
                        vidsConn.disconnect()
                        val rootObj = JSONObject(String(rawVids, Charsets.UTF_8))
                        val allReels = rootObj.optJSONArray("reels") ?: rootObj.optJSONArray("vids") ?: JSONArray()

                        val downloadable = ArrayList<JSONObject>()
                        for (i in 0 until allReels.length()) {
                            val v = allReels.optJSONObject(i) ?: continue
                            val vUrl = resolveAbsoluteUrl(v.optString("video_url", ""))
                            if (vUrl.isNotEmpty()) downloadable.add(v)
                        }

                        // Prefer Vids not in previous batch so every reconnect delivers fresh offline Vids
                        val freshFirst = downloadable.filter { !prevVidIds.contains(it.optString("id", "")) }
                        val fallbackOld = downloadable.filter { prevVidIds.contains(it.optString("id", "")) }
                        val selected = (freshFirst + fallbackOld).take(TARGET_OFFLINE_VIDS)

                        syncVidsTotal = selected.size.coerceAtMost(TARGET_OFFLINE_VIDS)
                        emitPackStatus(rotated = rotateAndPurgeOld)

                        val packedReels = JSONArray()
                        for (v in selected) {
                            if (!isOnline()) break
                            val vidId = sanitizeId(v.optString("id", "v_${savedVidsCount}"))
                            val rawVideoUrl = resolveAbsoluteUrl(v.optString("video_url", ""))
                            if (rawVideoUrl.isEmpty()) continue

                            // Request server-compressed mobile MP4 (480p H.264 CRF 30 + AAC 64k)
                            val compressedEndpoint =
                                "$baseUrl/api/v1/media/offline-video?url=${URLEncoder.encode(rawVideoUrl, "UTF-8")}"
                            val vidFileName = "pack_vid_$vidId.mp4"
                            val ok = downloadFileToDir(compressedEndpoint, packDir, vidFileName, fallbackUrl = rawVideoUrl)
                            if (ok) {
                                v.put("video_url", "/offline-pack/$vidFileName")
                                val thumbUrl = resolveAbsoluteUrl(v.optString("thumbnail_url", ""))
                                if (thumbUrl.isNotEmpty()) {
                                    val localThumb = downloadAndCompressImageToPack(thumbUrl, "vth")
                                    if (localThumb != null) {
                                        v.put("thumbnail_url", "/offline-pack/$localThumb")
                                    }
                                }
                                v.put("offline_temporary", true)
                                packedReels.put(v)
                                newVidIds.add(v.optString("id", ""))
                                savedVidsCount += 1
                                syncVidsDone = savedVidsCount
                                emitPackStatus(rotated = rotateAndPurgeOld)
                            }
                        }

                        rootObj.put("reels", packedReels)
                        rootObj.put("offline_pack", true)
                        rootObj.put("compressed", true)
                        writeGzipBytes(packVidsFile, rootObj.toString().toByteArray(Charsets.UTF_8))
                        prefs.edit()
                            .putInt("pack_vids_count", savedVidsCount)
                            .putLong("pack_updated_at", System.currentTimeMillis())
                            .putStringSet("prev_vid_ids", newVidIds)
                            .apply()
                    } else {
                        vidsConn.disconnect()
                    }
                } catch (_: Exception) {}

                syncStatusText = "ready"
                emitPackStatus(rotated = rotateAndPurgeOld)
            } catch (_: Exception) {
                syncStatusText = "error"
                emitPackStatus(rotated = rotateAndPurgeOld)
            } finally {
                isSyncingPack.set(false)
            }
        }
        return true
    }

    private fun purgeAllTemporaryOfflineMedia() {
        try {
            packDir.listFiles()?.forEach { it.delete() }
        } catch (_: Exception) {}
        try {
            downloadsDir.listFiles()?.forEach { it.delete() }
            dbHelper.writableDatabase.delete("downloads", null, null)
        } catch (_: Exception) {}
        prefs.edit()
            .putInt("pack_vids_count", 0)
            .putInt("pack_posts_count", 0)
            .apply()
    }

    private fun loadPreviousVidIds(): Set<String> =
        prefs.getStringSet("prev_vid_ids", emptySet())?.toSet() ?: emptySet()

    private fun downloadAndCompressImageToPack(urlStr: String, prefix: String): String? {
        val hash = sha256Hex(urlStr).take(18)
        val ext = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) "webp" else "jpg"
        val fileName = "${prefix}_$hash.$ext"
        val outFile = File(packDir, fileName)
        if (outFile.exists() && outFile.length() > 0L) return fileName

        return try {
            val conn = openHttp(urlStr, null, 7000, 12000)
            if (conn.responseCode != 200) {
                conn.disconnect()
                return null
            }
            val raw = conn.inputStream.use { readBounded(it, MAX_SINGLE_IMG_BYTES.toInt()) }
            conn.disconnect()
            if (raw.isEmpty()) return null

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
            var sample = 1
            if (bounds.outWidth > MAX_PACK_IMG_WIDTH) {
                while ((bounds.outWidth / (sample * 2)) >= MAX_PACK_IMG_WIDTH) {
                    sample *= 2
                }
            }
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
            val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size, decodeOpts) ?: return null
            val scaled = if (bmp.width > MAX_PACK_IMG_WIDTH) {
                val h = ((bmp.height.toLong() * MAX_PACK_IMG_WIDTH) / bmp.width).toInt().coerceAtLeast(1)
                val s = Bitmap.createScaledBitmap(bmp, MAX_PACK_IMG_WIDTH, h, true)
                if (s != bmp) bmp.recycle()
                s
            } else {
                bmp
            }

            val tmp = File(packDir, "$fileName.tmp")
            FileOutputStream(tmp).use { fos ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    scaled.compress(Bitmap.CompressFormat.WEBP_LOSSY, PACK_IMG_QUALITY, fos)
                } else {
                    scaled.compress(Bitmap.CompressFormat.JPEG, PACK_IMG_QUALITY, fos)
                }
            }
            scaled.recycle()
            if (outFile.exists()) outFile.delete()
            tmp.renameTo(outFile)
            fileName
        } catch (_: Exception) {
            null
        }
    }

    private fun downloadFileToDir(urlStr: String, dir: File, fileName: String, fallbackUrl: String = ""): Boolean {
        val urlsToTry = if (fallbackUrl.isNotEmpty() && fallbackUrl != urlStr) listOf(urlStr, fallbackUrl) else listOf(urlStr)
        for (candidate in urlsToTry) {
            val tmp = File(dir, "$fileName.part")
            val dest = File(dir, fileName)
            try {
                val conn = openHttp(candidate, null, 15000, 60000)
                if (conn.responseCode !in 200..299 || conn.contentLengthLong > MAX_DOWNLOAD_BYTES) {
                    conn.disconnect()
                    continue
                }
                var copiedBytes = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(tmp).use { output ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val r = input.read(buf)
                            if (r <= 0) break
                            copiedBytes += r
                            if (copiedBytes > MAX_DOWNLOAD_BYTES) {
                                throw IllegalStateException("Archivo excede límite máximo permitido")
                            }
                            output.write(buf, 0, r)
                        }
                    }
                }
                conn.disconnect()
                if (tmp.length() < 1024L) {
                    tmp.delete()
                    continue
                }
                if (dest.exists()) dest.delete()
                if (!tmp.renameTo(dest)) {
                    tmp.copyTo(dest, overwrite = true)
                    tmp.delete()
                }
                return true
            } catch (_: Exception) {
                try { tmp.delete() } catch (_: Exception) {}
            }
        }
        return false
    }

    private fun writeGzipBytes(target: File, plain: ByteArray) {
        val tmp = File(target.parentFile, "${target.name}.tmp")
        FileOutputStream(tmp).use { fos ->
            GZIPOutputStream(fos).use { gz -> gz.write(plain) }
        }
        if (target.exists()) target.delete()
        tmp.renameTo(target)
    }

    private fun readGzipBytes(target: File): ByteArray? {
        if (!target.exists()) return null
        return try {
            FileInputStream(target).use { fis ->
                GZIPInputStream(fis).use { gz -> gz.readBytes() }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun emitPackStatus(rotated: Boolean = false) {
        emitJsEvent("onPackSync", getOfflinePackStatusJson(rotated))
    }

    fun getOfflinePackStatusJson(rotated: Boolean = false): String {
        val packBytes = dirSize(packDir)
        val vidsCount = prefs.getInt("pack_vids_count", syncVidsDone)
        val postsCount = prefs.getInt("pack_posts_count", syncPostsCount)
        val updatedAt = prefs.getLong("pack_updated_at", 0L)
        return JSONObject().apply {
            put("state", if (isSyncingPack.get()) "syncing" else syncStatusText)
            put("syncing", isSyncingPack.get())
            put("vids_count", vidsCount)
            put("vids_target", TARGET_OFFLINE_VIDS)
            put("vids_done", syncVidsDone)
            put("vids_total", syncVidsTotal)
            put("posts_count", postsCount)
            put("posts_target", TARGET_OFFLINE_POSTS)
            put("pack_bytes", packBytes)
            put("updated_at", updatedAt)
            put("rotated", rotated)
            put("online", isOnline())
        }.toString()
    }

    // ==================== WEBVIEW REQUEST INTERCEPTOR ====================

    fun interceptRequest(request: WebResourceRequest): WebResourceResponse? {
        val method = request.method?.uppercase(Locale.US) ?: "GET"
        if (method != "GET") return null

        val uri = request.url ?: return null
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return null
        if (scheme != "https" && scheme != "http") return null

        val host = uri.host?.lowercase(Locale.US) ?: ""
        val rawPath = uri.path ?: "/"
        val cleanPath = if (rawPath.length > 1) rawPath.trimEnd('/') else rawPath

        // 1. Temporary Compressed Offline Pack Media (/offline-pack/<file>) with HTTP 206 Range streaming
        if (isCredoOrigin(host) && rawPath.startsWith("/offline-pack/")) {
            val fileName = sanitizeFileName(rawPath.removePrefix("/offline-pack/"))
            if (fileName.isNotEmpty()) {
                val file = File(packDir, fileName)
                if (file.exists() && file.isFile) {
                    return serveFileWithRange(file, guessMimeFromName(fileName), request.requestHeaders)
                }
            }
            return notFoundResponse()
        }

        // 2. Explicit Temporary Downloaded Media (/offline-media/<filename>) with 206 Byte-Range streaming
        if (isCredoOrigin(host) && rawPath.startsWith("/offline-media/")) {
            val fileName = sanitizeFileName(rawPath.removePrefix("/offline-media/"))
            if (fileName.isNotEmpty()) {
                val file = File(downloadsDir, fileName)
                if (file.exists() && file.isFile) {
                    return serveFileWithRange(file, guessMimeFromName(fileName), request.requestHeaders)
                }
            }
            return notFoundResponse()
        }

        // 3. Bundled ElevenLabs Rosary assets (/offline-rosary/<file>) with 206 Byte-Range streaming
        if (isCredoOrigin(host) && rawPath.startsWith("/offline-rosary/")) {
            val fileName = sanitizeFileName(rawPath.removePrefix("/offline-rosary/"))
            if (fileName.isNotEmpty() && bundledRosaryIndex.contains(fileName)) {
                return serveAssetWithRange("rosary/$fileName", guessMimeFromName(fileName), request.requestHeaders)
            }
            return notFoundResponse()
        }

        // 4. Bundled 1:1 Local Credo App Shell (assets/www/)
        if (isCredoOrigin(host) && !rawPath.startsWith("/api/") && !rawPath.startsWith("/diosesmiguia")) {
            val alias = STATIC_ROUTE_ALIASES[cleanPath.lowercase(Locale.US)]
            if (alias != null && bundledWwwIndex.contains(alias)) {
                return serveAssetSimple("www/$alias", guessMimeFromName(alias))
            }
            val relAsset = rawPath.removePrefix("/")
            if (relAsset.isNotEmpty() && !relAsset.contains("..") && bundledWwwIndex.contains(relAsset)) {
                return serveAssetSimple("www/$relAsset", guessMimeFromName(relAsset))
            }
        }

        // 5. Cacheable GET API Requests (Network-first when online -> SQLite cache; Offline -> Compressed 15-Vid / 100-Post Pack + SQLite!)
        if (isCredoOrigin(host) && isCacheableApiPath(rawPath)) {
            return handleCacheableApiRequest(uri, request.requestHeaders)
        }

        // 6. Image / Thumbnail Disk Cache
        if (isCacheableImageRequest(host, rawPath, request.requestHeaders)) {
            return handleCacheableImageRequest(uri, request.requestHeaders)
        }

        return null
    }

    private fun isCredoOrigin(host: String): Boolean =
        host == "credoapp.tech" || host == "www.credoapp.tech"

    private fun isCacheableApiPath(path: String): Boolean {
        if (path.contains("/stream") || path.contains("/rosary/audio") || path.contains("/rosary/music") || path.contains("/media/proxy") || path.contains("/media/offline-video")) {
            return false
        }
        return CACHEABLE_API_PREFIXES.any { path.startsWith(it) }
    }

    private fun isCacheableImageRequest(host: String, path: String, headers: Map<String, String>?): Boolean {
        val lower = path.lowercase(Locale.US)
        if (lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov") || lower.endsWith(".m3u8") || lower.endsWith(".mp3")) {
            return false
        }
        if (isCredoOrigin(host) && path.startsWith("/api/v1/media/proxy")) return true
        if (host == "media.credoapp.tech" || host == "i.ytimg.com" || host == "lh3.googleusercontent.com") {
            return lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") ||
                lower.endsWith(".webp") || lower.endsWith(".gif") || host == "lh3.googleusercontent.com"
        }
        val accept = headers?.entries?.firstOrNull { it.key.equals("Accept", ignoreCase = true) }?.value ?: ""
        return isCredoOrigin(host) && path.startsWith("/media/") && accept.contains("image")
    }

    private fun handleCacheableApiRequest(uri: Uri, reqHeaders: Map<String, String>?): WebResourceResponse? {
        val rawPath = uri.path ?: "/"
        val authHeader = reqHeaders?.entries?.firstOrNull { it.key.equals("Authorization", ignoreCase = true) }?.value ?: ""
        val cookieHeader = try { CookieManager.getInstance().getCookie(uri.toString()) ?: "" } catch (_: Exception) { "" }
        val authMaterial = listOf(authHeader, cookieHeader).filter { it.isNotBlank() }.joinToString("|")
        val authScope = if (authMaterial.isNotBlank()) sha256Hex(authMaterial).take(16) else "anon"
        val cacheKey = "$rawPath?${uri.encodedQuery ?: ""}|$authScope"
        val skipAnonAuthCache = rawPath == "/api/v1/auth/me" && authScope == "anon"

        if (isOnline()) {
            try {
                val conn = openHttp(uri.toString(), reqHeaders, connectMs = 8000, readMs = 12000)
                val code = conn.responseCode
                val mime = (conn.contentType ?: "application/json").substringBefore(';').trim()
                val stream = if (code in 200..399) conn.inputStream else conn.errorStream
                val bytes = stream?.use { readBounded(it, MAX_API_BODY_BYTES) } ?: ByteArray(0)
                conn.disconnect()

                if (code == 200 && bytes.isNotEmpty() && mime.contains("json") && !skipAnonAuthCache) {
                    putApiCache(cacheKey, code, mime, bytes)
                }
                return buildSimpleResponse(code, mime, bytes, mapOf("Cache-Control" to "no-store"))
            } catch (_: Exception) {
                // Network dropped mid-request -> fall through to local offline pack / SQLite cache
            }
        }

        // Offline priority 1: Serve the compressed 15-Vid temporary pack for /api/v1/vids or /api/v1/reels
        if (rawPath == "/api/v1/vids" || rawPath == "/api/v1/reels") {
            val packVids = readGzipBytes(packVidsFile)
            if (packVids != null && packVids.isNotEmpty()) {
                return buildSimpleResponse(200, "application/json", packVids, mapOf("X-Credo-Offline-Pack" to "vids"))
            }
        }

        // Offline priority 2: Serve the compressed 100-Post temporary pack for main Feed /api/v1/posts
        if (rawPath == "/api/v1/posts" && uri.getQueryParameter("author_id").isNullOrBlank() && uri.getQueryParameter("saved").isNullOrBlank()) {
            val packPosts = readGzipBytes(packPostsFile)
            if (packPosts != null && packPosts.isNotEmpty()) {
                return buildSimpleResponse(200, "application/json", packPosts, mapOf("X-Credo-Offline-Pack" to "posts"))
            }
        }

        // Offline priority 3: Exact SQLite cached response for this endpoint
        val cached = getApiCache(cacheKey)
        if (cached != null) {
            return buildSimpleResponse(
                cached.statusCode,
                cached.mimeType,
                cached.body,
                mapOf("X-Credo-Offline-Cache" to "1", "Cache-Control" to "no-store")
            )
        }

        val emptyJson = """{"offline":true,"cached":false,"posts":[],"reels":[],"items":[],"stories":[],"prayers":[],"units":[],"channels":[],"notifications":[]}"""
            .toByteArray(Charsets.UTF_8)
        return buildSimpleResponse(200, "application/json", emptyJson, mapOf("X-Credo-Offline-Fallback" to "1"))
    }

    private fun handleCacheableImageRequest(uri: Uri, reqHeaders: Map<String, String>?): WebResourceResponse? {
        val key = sha256Hex(uri.toString())
        val cacheFile = File(imgCacheDir, "$key.img")
        val metaFile = File(imgCacheDir, "$key.mime")

        if (cacheFile.exists() && cacheFile.length() > 0L) {
            cacheFile.setLastModified(System.currentTimeMillis())
            val mime = try {
                if (metaFile.exists()) metaFile.readText().trim().ifEmpty { "image/jpeg" } else "image/jpeg"
            } catch (_: Exception) { "image/jpeg" }
            return try {
                WebResourceResponse(
                    mime,
                    null,
                    200,
                    "OK",
                    mapOf(
                        "Cache-Control" to "public, max-age=604800",
                        "Access-Control-Allow-Origin" to "*",
                        "X-Credo-Img-Cache" to "1"
                    ),
                    FileInputStream(cacheFile)
                )
            } catch (_: Exception) {
                null
            }
        }

        if (!isOnline()) return null

        return try {
            val conn = openHttp(uri.toString(), reqHeaders, connectMs = 7000, readMs = 12000)
            val code = conn.responseCode
            val mime = (conn.contentType ?: "image/jpeg").substringBefore(';').trim()
            if (code != 200 || (!mime.startsWith("image/") && mime != "application/octet-stream")) {
                conn.disconnect()
                return null
            }
            val bytes = conn.inputStream.use { readBounded(it, MAX_SINGLE_IMG_BYTES.toInt()) }
            conn.disconnect()
            if (bytes.isNotEmpty() && bytes.size <= MAX_SINGLE_IMG_BYTES) {
                val tmp = File(imgCacheDir, "$key.tmp")
                FileOutputStream(tmp).use { it.write(bytes) }
                tmp.renameTo(cacheFile)
                metaFile.writeText(mime)
                trimImageCacheIfNeeded()
            }
            buildSimpleResponse(
                200,
                mime,
                bytes,
                mapOf("Cache-Control" to "public, max-age=604800", "Access-Control-Allow-Origin" to "*")
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun trimImageCacheIfNeeded() {
        try {
            val files = imgCacheDir.listFiles { f -> f.isFile && f.name.endsWith(".img") } ?: return
            var total = files.sumOf { it.length() }
            if (total <= MAX_IMG_CACHE_BYTES) return
            val sorted = files.sortedBy { it.lastModified() }
            val target = (MAX_IMG_CACHE_BYTES * 8L) / 10L
            for (f in sorted) {
                if (total <= target) break
                val sz = f.length()
                val base = f.name.removeSuffix(".img")
                f.delete()
                File(imgCacheDir, "$base.mime").delete()
                total -= sz
            }
        } catch (_: Exception) {}
    }

    // ==================== MANUAL TEMPORARY ITEM DOWNLOADER ====================

    fun startDownload(rawJson: String): Boolean {
        val obj = try { JSONObject(rawJson) } catch (_: Exception) { return false }
        val itemId = sanitizeId(obj.optString("id", ""))
        if (itemId.isEmpty()) return false
        if (activeDownloads.putIfAbsent(itemId, true) != null) return true

        val kind = obj.optString("kind", "post").trim().ifEmpty { "post" }
        val title = obj.optString("title", "Contenido de Credo").trim().take(180)
        val subtitle = obj.optString("subtitle", "").trim().take(180)
        val authorName = obj.optString("author_name", "").trim().take(120)
        val bodyText = obj.optString("body_text", "").trim().take(4000)
        val rawMediaUrl = resolveAbsoluteUrl(obj.optString("media_url", ""))
        val rawThumbUrl = resolveAbsoluteUrl(obj.optString("thumb_url", ""))
        if (rawMediaUrl.isNotEmpty() && !isTrustedDownloadUrl(rawMediaUrl)) {
            activeDownloads.remove(itemId)
            return false
        }
        val thumbUrl = if (rawThumbUrl.isNotEmpty() && isTrustedDownloadUrl(rawThumbUrl)) rawThumbUrl else ""
        val authHeader = obj.optString("auth_header", "").trim()
        val metaJson = obj.optJSONObject("meta")?.toString() ?: "{}"

        downloadExecutor.execute {
            try {
                emitProgress(itemId, 5)
                var localMediaFile = ""
                var mediaMime = ""
                var mediaBytes = 0L

                if (rawMediaUrl.isNotEmpty()) {
                    val isVideo = kind == "vid" || rawMediaUrl.lowercase(Locale.US).contains(".mp4")
                    val downloadUrl = if (isVideo) {
                        "${BuildConfig.CREDO_URL.trimEnd('/')}/api/v1/media/offline-video?url=${URLEncoder.encode(rawMediaUrl, "UTF-8")}"
                    } else {
                        rawMediaUrl
                    }
                    val res = downloadUrlToFile(
                        urlStr = downloadUrl,
                        baseName = "m_$itemId",
                        authHeader = authHeader,
                        onPercent = { pct -> emitProgress(itemId, pct.coerceIn(5, 92)) }
                    )
                    localMediaFile = res.fileName
                    mediaMime = res.mimeType
                    mediaBytes = res.sizeBytes
                }

                var localThumbFile = ""
                var thumbMime = ""
                if (thumbUrl.isNotEmpty()) {
                    try {
                        val tRes = downloadUrlToFile(
                            urlStr = thumbUrl,
                            baseName = "t_$itemId",
                            authHeader = authHeader,
                            onPercent = {}
                        )
                        localThumbFile = tRes.fileName
                        thumbMime = tRes.mimeType
                    } catch (_: Exception) {}
                }

                val now = System.currentTimeMillis()
                val cv = ContentValues().apply {
                    put("item_id", itemId)
                    put("kind", kind)
                    put("title", title)
                    put("subtitle", subtitle)
                    put("author_name", authorName)
                    put("body_text", bodyText)
                    put("remote_media_url", rawMediaUrl)
                    put("local_media_file", localMediaFile)
                    put("media_mime", mediaMime)
                    put("media_bytes", mediaBytes)
                    put("remote_thumb_url", thumbUrl)
                    put("local_thumb_file", localThumbFile)
                    put("thumb_mime", thumbMime)
                    put("meta_json", metaJson)
                    put("created_at", now)
                }
                dbHelper.writableDatabase.insertWithOnConflict("downloads", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
                emitProgress(itemId, 100)

                val donePayload = JSONObject().apply {
                    put("id", itemId)
                    put("kind", kind)
                    put("title", title)
                    put("media_bytes", mediaBytes)
                    put("local_media_url", if (localMediaFile.isNotEmpty()) "/offline-media/$localMediaFile" else "")
                    put("local_thumb_url", if (localThumbFile.isNotEmpty()) "/offline-media/$localThumbFile" else "")
                }
                emitJsEvent("onComplete", donePayload.toString())
            } catch (err: Exception) {
                val errPayload = JSONObject().apply {
                    put("id", itemId)
                    put("error", err.message ?: "No se pudo descargar el contenido.")
                }
                emitJsEvent("onError", errPayload.toString())
            } finally {
                activeDownloads.remove(itemId)
            }
        }
        return true
    }

    private data class DownloadedFileResult(val fileName: String, val mimeType: String, val sizeBytes: Long)

    private fun downloadUrlToFile(
        urlStr: String,
        baseName: String,
        authHeader: String,
        onPercent: (Int) -> Unit
    ): DownloadedFileResult {
        val headers = if (authHeader.isNotBlank()) mapOf("Authorization" to authHeader) else null
        val conn = openHttp(urlStr, headers, connectMs = 15000, readMs = 55000)
        val code = conn.responseCode
        if (code !in 200..299) {
            conn.disconnect()
            throw IllegalStateException("Error HTTP $code al descargar")
        }
        val mime = (conn.contentType ?: guessMimeFromName(urlStr)).substringBefore(';').trim()
        val ext = extForMime(mime, urlStr)
        val finalName = "$baseName.$ext"
        val tmpFile = File(downloadsDir, "$finalName.part")
        val finalFile = File(downloadsDir, finalName)
        val expectedLen = conn.contentLengthLong
        if (expectedLen > MAX_DOWNLOAD_BYTES) {
            conn.disconnect()
            throw IllegalStateException("Archivo supera el límite permitido de 120 MB")
        }
        var copied = 0L
        var lastPct = -1

        try {
            conn.inputStream.use { input ->
                FileOutputStream(tmpFile).use { output ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        copied += read
                        if (copied > MAX_DOWNLOAD_BYTES) {
                            throw IllegalStateException("Archivo supera el límite permitido de 120 MB")
                        }
                        output.write(buf, 0, read)
                        if (expectedLen > 0L) {
                            val pct = ((copied * 100L) / expectedLen).toInt().coerceIn(0, 99)
                            if (pct != lastPct && pct - lastPct >= 3) {
                                lastPct = pct
                                onPercent(pct)
                            }
                        }
                    }
                }
            }
        } catch (e: Exception) {
            try { tmpFile.delete() } catch (_: Exception) {}
            throw e
        } finally {
            conn.disconnect()
        }
        if (finalFile.exists()) finalFile.delete()
        if (!tmpFile.renameTo(finalFile)) {
            tmpFile.copyTo(finalFile, overwrite = true)
            tmpFile.delete()
        }
        return DownloadedFileResult(finalName, mime, finalFile.length())
    }

    private fun emitProgress(itemId: String, percent: Int) {
        val obj = JSONObject().apply {
            put("id", itemId)
            put("percent", percent)
        }
        emitJsEvent("onProgress", obj.toString())
    }

    fun listDownloadsJson(): String {
        val arr = JSONArray()
        val db = dbHelper.readableDatabase
        db.rawQuery(
            """
            SELECT item_id, kind, title, subtitle, author_name, body_text,
                   remote_media_url, local_media_file, media_mime, media_bytes,
                   remote_thumb_url, local_thumb_file, thumb_mime, meta_json, created_at
              FROM downloads
             ORDER BY created_at DESC
            """.trimIndent(),
            null
        ).use { c ->
            while (c.moveToNext()) {
                val localMedia = c.getString(7) ?: ""
                val localThumb = c.getString(11) ?: ""
                val item = JSONObject().apply {
                    put("id", c.getString(0))
                    put("kind", c.getString(1))
                    put("title", c.getString(2))
                    put("subtitle", c.getString(3))
                    put("author_name", c.getString(4))
                    put("body_text", c.getString(5))
                    put("remote_media_url", c.getString(6))
                    put("local_media_url", if (localMedia.isNotEmpty() && File(downloadsDir, localMedia).exists()) "/offline-media/$localMedia" else "")
                    put("media_mime", c.getString(8))
                    put("media_bytes", c.getLong(9))
                    put("remote_thumb_url", c.getString(10))
                    put("local_thumb_url", if (localThumb.isNotEmpty() && File(downloadsDir, localThumb).exists()) "/offline-media/$localThumb" else "")
                    put("thumb_mime", c.getString(12))
                    put("meta", try { JSONObject(c.getString(13) ?: "{}") } catch (_: Exception) { JSONObject() })
                    put("created_at", c.getLong(14))
                }
                arr.put(item)
            }
        }
        return arr.toString()
    }

    fun isDownloaded(rawId: String): Boolean {
        val id = sanitizeId(rawId)
        if (id.isEmpty()) return false
        dbHelper.readableDatabase.rawQuery(
            "SELECT local_media_file FROM downloads WHERE item_id = ? LIMIT 1",
            arrayOf(id)
        ).use { c ->
            if (!c.moveToFirst()) return false
            val f = c.getString(0) ?: ""
            return f.isEmpty() || File(downloadsDir, f).exists()
        }
    }

    fun deleteDownload(rawId: String): Boolean {
        val id = sanitizeId(rawId)
        if (id.isEmpty()) return false
        val db = dbHelper.writableDatabase
        db.rawQuery(
            "SELECT local_media_file, local_thumb_file FROM downloads WHERE item_id = ? LIMIT 1",
            arrayOf(id)
        ).use { c ->
            if (c.moveToFirst()) {
                val m = c.getString(0) ?: ""
                val t = c.getString(1) ?: ""
                if (m.isNotEmpty()) File(downloadsDir, m).delete()
                if (t.isNotEmpty()) File(downloadsDir, t).delete()
            }
        }
        return db.delete("downloads", "item_id = ?", arrayOf(id)) > 0
    }

    fun clearCachesOnly(): Boolean {
        return try {
            dbHelper.writableDatabase.delete("api_cache", null, null)
            imgCacheDir.listFiles()?.forEach { it.delete() }
            try {
                val cm = CookieManager.getInstance()
                cm.removeAllCookies(null)
                cm.flush()
            } catch (_: Exception) {}
            true
        } catch (_: Exception) {
            false
        }
    }

    fun getStorageStatsJson(): String {
        val dlBytes = dirSize(downloadsDir)
        val packBytes = dirSize(packDir)
        val imgBytes = dirSize(imgCacheDir)
        val dbBytes = appCtx.getDatabasePath(DB_NAME)?.length() ?: 0L
        var dlCount = 0
        try {
            dbHelper.readableDatabase.rawQuery("SELECT COUNT(*) FROM downloads", null).use { c ->
                if (c.moveToFirst()) dlCount = c.getInt(0)
            }
        } catch (_: Exception) {}
        return JSONObject().apply {
            put("downloads_count", dlCount)
            put("downloads_bytes", dlBytes)
            put("pack_bytes", packBytes)
            put("pack_vids_count", prefs.getInt("pack_vids_count", 0))
            put("pack_posts_count", prefs.getInt("pack_posts_count", 0))
            put("pack_vids_target", TARGET_OFFLINE_VIDS)
            put("pack_posts_target", TARGET_OFFLINE_POSTS)
            put("pack_syncing", isSyncingPack.get())
            put("cache_bytes", imgBytes + dbBytes)
            put("rosary_bundled_clips", bundledRosaryIndex.count { it.endsWith(".mp3", ignoreCase = true) })
            put("shell_bundled_files", bundledWwwIndex.size)
            put("online", isOnline())
        }.toString()
    }

    fun getBundledRosaryManifestJson(): String {
        val mp3Files = bundledRosaryIndex.filter { it.endsWith(".mp3", ignoreCase = true) }.sorted()
        val files = JSONArray()
        mp3Files.forEach { files.put("/offline-rosary/$it") }
        return JSONObject().apply {
            put("available", mp3Files.isNotEmpty())
            put("base_url", "/offline-rosary/")
            put("count", mp3Files.size)
            put("files", files)
        }.toString()
    }

    // ==================== SQLITE API CACHE HELPERS ====================

    private data class CachedApiEntry(val statusCode: Int, val mimeType: String, val body: ByteArray)

    private fun putApiCache(key: String, code: Int, mime: String, body: ByteArray) {
        try {
            val cv = ContentValues().apply {
                put("cache_key", key)
                put("status_code", code)
                put("mime_type", mime)
                put("body", body)
                put("updated_at", System.currentTimeMillis())
            }
            dbHelper.writableDatabase.insertWithOnConflict("api_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        } catch (_: Exception) {}
    }

    private fun getApiCache(key: String): CachedApiEntry? {
        return try {
            dbHelper.readableDatabase.rawQuery(
                "SELECT status_code, mime_type, body FROM api_cache WHERE cache_key = ? LIMIT 1",
                arrayOf(key)
            ).use { c ->
                if (!c.moveToFirst()) null
                else CachedApiEntry(c.getInt(0), c.getString(1), c.getBlob(2))
            }
        } catch (_: Exception) {
            null
        }
    }

    // ==================== STREAMING & RANGE RESPONSE HELPERS ====================

    private fun serveAssetSimple(assetPath: String, mime: String): WebResourceResponse? {
        return try {
            val stream = appCtx.assets.open(assetPath)
            val encoding = if (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")) "utf-8" else null
            val headers = HashMap<String, String>().apply {
                put("Cache-Control", "no-cache")
                put("X-Credo-Local-Asset", "1")
                if (mime == "text/html") {
                    put("Content-Security-Policy", LOCAL_HTML_CSP)
                    put("X-Frame-Options", "SAMEORIGIN")
                    put("Referrer-Policy", "strict-origin-when-cross-origin")
                }
            }
            WebResourceResponse(
                mime,
                encoding,
                200,
                "OK",
                headers,
                stream
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun serveAssetWithRange(
        assetPath: String,
        mime: String,
        reqHeaders: Map<String, String>?
    ): WebResourceResponse? {
        return try {
            val bytes = appCtx.assets.open(assetPath).use { it.readBytes() }
            val total = bytes.size.toLong()
            val rangeHdr = reqHeaders?.entries?.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
            if (!rangeHdr.isNullOrBlank() && rangeHdr.startsWith("bytes=")) {
                val (start, end) = parseRange(rangeHdr, total)
                val len = (end - start + 1).toInt().coerceAtLeast(0)
                val slice = ByteArrayInputStream(bytes, start.toInt(), len)
                WebResourceResponse(
                    mime,
                    null,
                    206,
                    "Partial Content",
                    mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Range" to "bytes $start-$end/$total",
                        "Content-Length" to len.toString(),
                        "Cache-Control" to "public, max-age=31536000"
                    ),
                    slice
                )
            } else {
                WebResourceResponse(
                    mime,
                    null,
                    200,
                    "OK",
                    mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Length" to total.toString(),
                        "Cache-Control" to "public, max-age=31536000"
                    ),
                    ByteArrayInputStream(bytes)
                )
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun serveFileWithRange(
        file: File,
        mime: String,
        reqHeaders: Map<String, String>?
    ): WebResourceResponse? {
        return try {
            val total = file.length()
            val rangeHdr = reqHeaders?.entries?.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
            if (!rangeHdr.isNullOrBlank() && rangeHdr.startsWith("bytes=")) {
                val (start, end) = parseRange(rangeHdr, total)
                val len = (end - start + 1).coerceAtLeast(0L)
                val stream = BoundedRafInputStream(file, start, len)
                WebResourceResponse(
                    mime,
                    null,
                    206,
                    "Partial Content",
                    mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Range" to "bytes $start-$end/$total",
                        "Content-Length" to len.toString(),
                        "Cache-Control" to "public, max-age=31536000",
                        "Content-Security-Policy" to "default-src 'none'; sandbox",
                        "X-Content-Type-Options" to "nosniff"
                    ),
                    stream
                )
            } else {
                WebResourceResponse(
                    mime,
                    null,
                    200,
                    "OK",
                    mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Length" to total.toString(),
                        "Cache-Control" to "public, max-age=31536000",
                        "Content-Security-Policy" to "default-src 'none'; sandbox",
                        "X-Content-Type-Options" to "nosniff"
                    ),
                    FileInputStream(file)
                )
            }
        } catch (_: Exception) {
            null
        }
    }

    private class BoundedRafInputStream(
        file: File,
        startOffset: Long,
        private var remaining: Long
    ) : InputStream() {
        private val raf = RandomAccessFile(file, "r").apply { seek(startOffset) }

        override fun read(): Int {
            if (remaining <= 0L) return -1
            val b = raf.read()
            if (b != -1) remaining -= 1L
            return b
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (remaining <= 0L) return -1
            val toRead = minOf(len.toLong(), remaining).toInt()
            val n = raf.read(b, off, toRead)
            if (n > 0) remaining -= n.toLong()
            return n
        }

        override fun close() {
            try { raf.close() } catch (_: Exception) {}
        }
    }

    private fun parseRange(rangeHdr: String, total: Long): Pair<Long, Long> {
        val spec = rangeHdr.removePrefix("bytes=").substringBefore(',').trim()
        val parts = spec.split('-')
        val start = parts.getOrNull(0)?.toLongOrNull() ?: 0L
        val end = parts.getOrNull(1)?.toLongOrNull() ?: (total - 1L)
        val safeStart = start.coerceIn(0L, (total - 1L).coerceAtLeast(0L))
        val safeEnd = end.coerceIn(safeStart, (total - 1L).coerceAtLeast(safeStart))
        return safeStart to safeEnd
    }

    private fun buildSimpleResponse(
        code: Int,
        mime: String,
        bytes: ByteArray,
        extraHeaders: Map<String, String> = emptyMap()
    ): WebResourceResponse {
        val encoding = if (mime.contains("json") || mime.startsWith("text/") || mime.contains("javascript")) "utf-8" else null
        val reason = if (code in 200..299) "OK" else if (code == 401) "Unauthorized" else if (code == 404) "Not Found" else "Error"
        val headers = HashMap<String, String>(extraHeaders).apply {
            put("Content-Length", bytes.size.toString())
        }
        return WebResourceResponse(mime, encoding, code, reason, headers, ByteArrayInputStream(bytes))
    }

    private fun notFoundResponse(): WebResourceResponse =
        WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream("Not Found".toByteArray()))

    private fun isTrustedDownloadUrl(rawUrl: String): Boolean {
        return try {
            val u = URL(rawUrl)
            if (!u.protocol.equals("https", ignoreCase = true)) return false
            u.host.lowercase(Locale.US) in TRUSTED_DOWNLOAD_HOSTS
        } catch (_: Exception) {
            false
        }
    }

    private fun openHttp(
        urlStr: String,
        reqHeaders: Map<String, String>?,
        connectMs: Int,
        readMs: Int
    ): HttpURLConnection {
        var current = urlStr
        var redirects = 0
        while (redirects < 5) {
            val parsed = URL(current)
            if (!parsed.protocol.equals("https", ignoreCase = true)) {
                throw IllegalStateException("Solo se permiten conexiones HTTPS seguras")
            }
            val isCredoTrustedHost = parsed.host.lowercase(Locale.US) in TRUSTED_AUTH_HOSTS
            val conn = (parsed.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = connectMs
                readTimeout = readMs
                requestMethod = "GET"
                setRequestProperty("User-Agent", "CredoAndroid/${BuildConfig.VERSION_NAME}")
                if (isCredoTrustedHost) {
                    val webCookie = try { CookieManager.getInstance().getCookie(current) } catch (_: Exception) { null }
                    if (!webCookie.isNullOrBlank()) {
                        setRequestProperty("Cookie", webCookie)
                    }
                }
                reqHeaders?.forEach { (k, v) ->
                    val isSensitive = k.equals("Authorization", ignoreCase = true) || k.equals("Cookie", ignoreCase = true)
                    if (isSensitive && !isCredoTrustedHost) return@forEach
                    if (isSensitive || k.equals("Accept", ignoreCase = true)) {
                        setRequestProperty(k, v)
                    }
                }
            }
            val code = conn.responseCode
            if (code in 301..308) {
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (loc.isNullOrBlank()) throw IllegalStateException("Redirect sin destino")
                val nextUrl = URL(parsed, loc)
                if (!nextUrl.protocol.equals("https", ignoreCase = true)) {
                    throw IllegalStateException("Redirección HTTP insegura bloqueada")
                }
                if (nextUrl.host.lowercase(Locale.US) !in TRUSTED_DOWNLOAD_HOSTS) {
                    throw IllegalStateException("Redirección hacia host no confiable bloqueada")
                }
                current = nextUrl.toString()
                redirects += 1
                continue
            }
            return conn
        }
        throw IllegalStateException("Demasiadas redirecciones")
    }

    private fun readBounded(stream: InputStream, maxBytes: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = stream.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun resolveAbsoluteUrl(raw: String): String {
        val s = raw.trim()
        if (s.isEmpty()) return ""
        if (s.startsWith("https://") || s.startsWith("http://")) return s
        if (s.startsWith("/")) return "${BuildConfig.CREDO_URL.trimEnd('/')}$s"
        return "${BuildConfig.CREDO_URL.trimEnd('/')}/$s"
    }

    private fun sanitizeId(raw: String): String =
        raw.trim().replace(Regex("[^a-zA-Z0-9_-]"), "_").take(80)

    private fun sanitizeFileName(raw: String): String =
        raw.trim().substringAfterLast('/').replace(Regex("[^a-zA-Z0-9._-]"), "").take(120)

    private fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun dirSize(dir: File): Long =
        dir.listFiles()?.filter { it.isFile }?.sumOf { it.length() } ?: 0L

    private fun guessMimeFromName(name: String): String {
        val clean = name.substringBefore('?').lowercase(Locale.US)
        return when {
            clean.endsWith(".html") -> "text/html"
            clean.endsWith(".css") -> "text/css"
            clean.endsWith(".js") || clean.endsWith(".mjs") -> "application/javascript"
            clean.endsWith(".json") || clean.endsWith(".webmanifest") -> "application/json"
            clean.endsWith(".svg") -> "image/svg+xml"
            clean.endsWith(".png") -> "image/png"
            clean.endsWith(".jpg") || clean.endsWith(".jpeg") -> "image/jpeg"
            clean.endsWith(".webp") -> "image/webp"
            clean.endsWith(".gif") -> "image/gif"
            clean.endsWith(".ico") -> "image/x-icon"
            clean.endsWith(".mp4") -> "video/mp4"
            clean.endsWith(".webm") -> "video/webm"
            clean.endsWith(".mp3") -> "audio/mpeg"
            clean.endsWith(".woff2") -> "font/woff2"
            else -> "application/octet-stream"
        }
    }

    private fun extForMime(mime: String, url: String): String {
        val m = mime.lowercase(Locale.US)
        return when {
            m.contains("mp4") -> "mp4"
            m.contains("webm") -> "webm"
            m.contains("mpeg") || m.contains("mp3") -> "mp3"
            m.contains("png") -> "png"
            m.contains("webp") -> "webp"
            m.contains("gif") -> "gif"
            m.contains("jpeg") || m.contains("jpg") -> "jpg"
            else -> "bin"
        }
    }

    fun destroy() {
        try { downloadExecutor.shutdownNow() } catch (_: Exception) {}
        try { packSyncExecutor.shutdownNow() } catch (_: Exception) {}
        try { dbHelper.close() } catch (_: Exception) {}
    }
}

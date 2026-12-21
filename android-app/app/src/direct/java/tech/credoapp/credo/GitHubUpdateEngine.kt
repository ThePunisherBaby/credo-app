package tech.credoapp.credo

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

/**
 * Motor nativo de actualizaciones OTA basado en GitHub Releases API.
 * Consulta https://api.github.com/repos/<owner>/<repo>/releases/latest,
 * compara SemVer con BuildConfig.VERSION_NAME, descarga el APK con progreso
 * en tiempo real y lanza el instalador seguro vía FileProvider.
 */
class GitHubUpdateEngine(private val activity: Activity) : AppUpdateManager {

    data class ReleaseInfo(
        val version: String,
        val title: String,
        val notes: String,
        val apkUrl: String,
        val sha256Url: String,
        val apkName: String,
        val sizeBytes: Long
    )

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingApkFile: File? = null
    @Volatile private var isDownloading = false

    override fun checkForUpdate(silent: Boolean) {
        executor.execute {
            try {
                val apiUrl = "https://api.github.com/repos/${BuildConfig.GITHUB_REPO}/releases/latest"
                val conn = (URL(apiUrl).openConnection() as HttpsURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "CredoAndroid/${BuildConfig.VERSION_NAME}")
                }

                val code = conn.responseCode
                if (code != 200) {
                    conn.disconnect()
                    if (!silent) {
                        postToast("No se pudo verificar actualizaciones (HTTP $code)")
                    }
                    return@execute
                }

                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()

                val json = JSONObject(body)
                val tagName = json.optString("tag_name", "").trim()
                val remoteVersion = tagName.removePrefix("v").removePrefix("V")
                if (!STRICT_SEMVER_RE.matches(remoteVersion)) {
                    if (!silent) postToast("Versión remota inválida ignorada.")
                    return@execute
                }
                val releaseTitle = json.optString("name", "Credo $tagName").ifBlank { "Credo $tagName" }
                val releaseNotes = json.optString("body", "Mejoras de rendimiento y estabilidad.")
                val assets = json.optJSONArray("assets")

                var apkUrl = ""
                var sha256Url = ""
                var apkName = "Credo-$tagName.apk"
                var apkSize = 0L

                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val a = assets.getJSONObject(i)
                        val name = a.optString("name", "")
                        val dlUrl = a.optString("browser_download_url", "")
                        if (apkUrl.isBlank() && name.endsWith(".apk", ignoreCase = true) && isTrustedGithubUrl(dlUrl)) {
                            apkUrl = dlUrl
                            apkName = name
                            apkSize = a.optLong("size", 0L)
                        } else if (sha256Url.isBlank() && name.endsWith(".apk.sha256", ignoreCase = true) && isTrustedGithubUrl(dlUrl)) {
                            sha256Url = dlUrl
                        }
                    }
                }

                if (remoteVersion.isBlank() || apkUrl.isBlank() || sha256Url.isBlank()) {
                    if (!silent) postToast("Ya tienes la última versión (v${BuildConfig.VERSION_NAME})")
                    return@execute
                }

                if (compareSemVer(remoteVersion, BuildConfig.VERSION_NAME) > 0) {
                    val info = ReleaseInfo(
                        version = remoteVersion,
                        title = releaseTitle,
                        notes = releaseNotes,
                        apkUrl = apkUrl,
                        sha256Url = sha256Url,
                        apkName = apkName,
                        sizeBytes = apkSize
                    )
                    if (silent) {
                        downloadApkInBackground(info)
                    } else {
                        mainHandler.post { showUpdateDialog(info) }
                    }
                } else if (!silent) {
                    postToast("Credo v${BuildConfig.VERSION_NAME} está actualizado")
                }
            } catch (e: Exception) {
                if (!silent) {
                    postToast("Error al buscar actualizaciones: ${e.localizedMessage ?: "sin conexión"}")
                }
            }
        }
    }

    private fun otaStagingDir(): File =
        File(activity.filesDir, "ota_updates").apply { mkdirs() }

    // Background OTA: downloads and cryptographically verifies the APK, then prompts the user before installing.
    private fun downloadApkInBackground(info: ReleaseInfo) {
        if (isDownloading) return
        isDownloading = true
        try {
            val dir = otaStagingDir()
            val outFile = File(dir, "credo-update-${info.version}.apk")
            val alreadyComplete = outFile.exists() && info.sizeBytes > 0 && outFile.length() == info.sizeBytes
            if (!alreadyComplete) {
                if (outFile.exists()) outFile.delete()
                val tmpFile = File(dir, "credo-update-${info.version}.apk.part")
                if (tmpFile.exists()) tmpFile.delete()
                val conn = openFollowingRedirects(info.apkUrl)
                var downloaded = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            downloaded += n
                            if (downloaded > MAX_OTA_APK_BYTES) {
                                throw SecurityException("El APK supera el tamaño máximo permitido")
                            }
                            output.write(buf, 0, n)
                        }
                        output.flush()
                    }
                }
                conn.disconnect()
                if (!tmpFile.renameTo(outFile)) throw IllegalStateException("No se pudo preparar el APK")
            }
            verifyDownloadedApk(outFile, info)
            mainHandler.post {
                if (!activity.isFinishing && !activity.isDestroyed) {
                    pendingApkFile = outFile
                    AlertDialog.Builder(activity)
                        .setTitle("Actualización lista (v${info.version})")
                        .setMessage("Se descargó y verificó la firma oficial de Credo v${info.version}. ¿Deseas instalarla ahora?")
                        .setCancelable(true)
                        .setPositiveButton("Instalar ahora") { _, _ ->
                            triggerApkInstall(outFile)
                        }
                        .setNegativeButton("Más tarde", null)
                        .show()
                }
            }
        } catch (_: Exception) {
            // Silent: invalid or interrupted OTA is discarded cleanly
        } finally {
            isDownloading = false
        }
    }

    private fun showUpdateDialog(info: ReleaseInfo) {
        if (activity.isFinishing || activity.isDestroyed) return
        val sizeMb = if (info.sizeBytes > 0) String.format("%.1f MB", info.sizeBytes / (1024.0 * 1024.0)) else ""
        val message = buildString {
            append("Nueva versión disponible: v${info.version}\n")
            append("Versión instalada: v${BuildConfig.VERSION_NAME}\n")
            if (sizeMb.isNotBlank()) append("Tamaño: $sizeMb\n")
            append("\n${info.notes.take(600)}")
        }

        AlertDialog.Builder(activity)
            .setTitle("Actualización de Credo")
            .setMessage(message)
            .setCancelable(true)
            .setPositiveButton("Actualizar ahora") { _, _ ->
                downloadAndInstall(info)
            }
            .setNegativeButton("Más tarde", null)
            .show()
    }

    private fun downloadAndInstall(info: ReleaseInfo) {
        if (activity.isFinishing || activity.isDestroyed) return

        val container = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(56, 40, 56, 24)
            gravity = Gravity.CENTER_HORIZONTAL
        }
        val statusText = TextView(activity).apply {
            text = "Conectando con GitHub Releases…"
            textSize = 14f
            setPadding(0, 0, 0, 24)
        }
        val progressBar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            progress = 0
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }
        container.addView(statusText)
        container.addView(progressBar)

        val progressDialog = AlertDialog.Builder(activity)
            .setTitle("Descargando Credo v${info.version}")
            .setView(container)
            .setCancelable(false)
            .create()
        progressDialog.show()

        executor.execute {
            try {
                val dir = otaStagingDir()
                val outFile = File(dir, "credo-update-${info.version}.apk")
                if (outFile.exists()) outFile.delete()
                val tmpFile = File(dir, "credo-update-${info.version}.apk.part")
                if (tmpFile.exists()) tmpFile.delete()

                val conn = openFollowingRedirects(info.apkUrl)
                val total = if (conn.contentLengthLong > 0) conn.contentLengthLong else info.sizeBytes
                if (total > MAX_OTA_APK_BYTES) {
                    conn.disconnect()
                    throw SecurityException("El APK supera el tamaño máximo permitido")
                }

                conn.inputStream.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buf = ByteArray(16 * 1024)
                        var downloaded = 0L
                        var lastPct = -1
                        while (true) {
                            val read = input.read(buf)
                            if (read == -1) break
                            downloaded += read
                            if (downloaded > MAX_OTA_APK_BYTES) {
                                throw SecurityException("El APK supera el tamaño máximo permitido")
                            }
                            output.write(buf, 0, read)
                            if (total > 0) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    val mbDone = String.format("%.1f", downloaded / (1024.0 * 1024.0))
                                    val mbTot = String.format("%.1f", total / (1024.0 * 1024.0))
                                    mainHandler.post {
                                        progressBar.progress = pct
                                        statusText.text = "$pct% ($mbDone MB / $mbTot MB)"
                                    }
                                }
                            }
                        }
                        output.flush()
                    }
                }
                conn.disconnect()
                if (!tmpFile.renameTo(outFile)) throw IllegalStateException("No se pudo guardar el APK")

                mainHandler.post { statusText.text = "Verificando integridad SHA-256 y firma…" }
                verifyDownloadedApk(outFile, info)

                mainHandler.post {
                    progressDialog.dismiss()
                    pendingApkFile = outFile
                    triggerApkInstall(outFile)
                }
            } catch (e: Exception) {
                mainHandler.post {
                    progressDialog.dismiss()
                    Toast.makeText(
                        activity,
                        "Error al descargar actualización: ${e.localizedMessage ?: "reintenta"}",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
    }

    private fun isTrustedGithubUrl(rawUrl: String): Boolean {
        return try {
            val u = URL(rawUrl)
            if (!u.protocol.equals("https", ignoreCase = true)) return false
            val host = u.host.lowercase()
            host == "github.com" ||
                host == "api.github.com" ||
                host == "objects.githubusercontent.com" ||
                host == "release-assets.githubusercontent.com" ||
                host.endsWith(".githubusercontent.com")
        } catch (_: Exception) {
            false
        }
    }

    private fun openFollowingRedirects(startUrl: String): HttpsURLConnection {
        var currentUrl = startUrl
        repeat(6) {
            if (!isTrustedGithubUrl(currentUrl)) {
                throw SecurityException("Origen no autorizado para actualización OTA")
            }
            val conn = (URL(currentUrl).openConnection() as HttpsURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15000
                readTimeout = 30000
                setRequestProperty("User-Agent", "CredoAndroid/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code in 301..308) {
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (loc.isNullOrBlank()) throw IllegalStateException("Redirect sin destino")
                currentUrl = URL(URL(currentUrl), loc).toString()
            } else if (code == 200) {
                return conn
            } else {
                conn.disconnect()
                throw IllegalStateException("Error HTTP $code descargando actualización")
            }
        }
        throw IllegalStateException("Demasiadas redirecciones al descargar APK")
    }

    private fun verifyDownloadedApk(apkFile: File, info: ReleaseInfo) {
        try {
            // 1. Download and verify official SHA-256 digest
            val shaConn = openFollowingRedirects(info.sha256Url)
            val shaText = shaConn.inputStream.bufferedReader().use { it.readText() }.trim()
            shaConn.disconnect()
            val expectedHex = Regex("^[a-fA-F0-9]{64}").find(shaText)?.value?.lowercase()
                ?: throw SecurityException("Checksum SHA-256 oficial inválido")

            val md = MessageDigest.getInstance("SHA-256")
            FileInputStream(apkFile).use { fis ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val n = fis.read(buf)
                    if (n <= 0) break
                    md.update(buf, 0, n)
                }
            }
            val actualHex = md.digest().joinToString("") { "%02x".format(it) }
            if (!MessageDigest.isEqual(expectedHex.toByteArray(), actualHex.toByteArray())) {
                throw SecurityException("La verificación SHA-256 del APK falló")
            }

            // 2. Verify APK packageName, anti-downgrade versionCode, and exact signing certificate match
            val pm = activity.packageManager
            val archiveInfo = getArchivePackageInfo(pm, apkFile.absolutePath)
                ?: throw SecurityException("No se pudo inspeccionar el paquete APK")
            if (archiveInfo.packageName != activity.packageName) {
                throw SecurityException("El APK no pertenece a ${activity.packageName}")
            }
            val archiveVersionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                archiveInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                archiveInfo.versionCode.toLong()
            }
            if (archiveVersionCode <= BuildConfig.VERSION_CODE.toLong()) {
                throw SecurityException("Actualización rechazada por protección anti-downgrade")
            }

            val installedInfo = getInstalledPackageInfo(pm, activity.packageName)
                ?: throw SecurityException("No se pudo verificar la firma instalada")
            val archiveDigests = extractSigningDigests(archiveInfo)
            val installedDigests = extractSigningDigests(installedInfo)
            if (archiveDigests.isEmpty() || installedDigests.isEmpty() || archiveDigests != installedDigests) {
                throw SecurityException("La firma criptográfica del APK no coincide con la app instalada")
            }
        } catch (e: Exception) {
            try { apkFile.delete() } catch (_: Exception) {}
            throw e
        }
    }

    private fun getArchivePackageInfo(pm: PackageManager, path: String): PackageInfo? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageArchiveInfo(
                path,
                PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNING_CERTIFICATES)
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(path, PackageManager.GET_SIGNATURES)
        }
    }

    private fun getInstalledPackageInfo(pm: PackageManager, pkg: String): PackageInfo? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(
                pkg,
                PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES)
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES)
        }
    }

    private fun extractSigningDigests(info: PackageInfo): Set<String> {
        val sigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = info.signingInfo
            if (signingInfo == null) emptyArray()
            else if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners
            else signingInfo.signingCertificateHistory
        } else {
            @Suppress("DEPRECATION")
            info.signatures ?: emptyArray()
        }
        val md = MessageDigest.getInstance("SHA-256")
        return sigs.map { sig ->
            md.reset()
            md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
    }

    override fun resumePendingInstallIfPermitted() {
        val file = pendingApkFile ?: return
        if (!file.exists()) {
            pendingApkFile = null
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()) {
            pendingApkFile = null
            triggerApkInstall(file)
        }
    }

    private fun triggerApkInstall(apkFile: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(activity)
                .setTitle("Permiso para instalar actualizaciones")
                .setMessage("Autoriza a Credo a instalar actualizaciones oficiales desde GitHub y regresa a la app.")
                .setPositiveButton("Autorizar") { _, _ ->
                    val intent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}")
                    )
                    activity.startActivity(intent)
                }
                .setNegativeButton("Cancelar", null)
                .show()
            return
        }

        val uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(installIntent)
    }

    private fun postToast(msg: String) {
        mainHandler.post {
            if (!activity.isFinishing) {
                Toast.makeText(activity, msg, Toast.LENGTH_SHORT).show()
            }
        }
    }

    companion object {
        private val STRICT_SEMVER_RE = Regex("^[0-9]+\\.[0-9]+\\.[0-9]+$")
        private const val MAX_OTA_APK_BYTES = 200L * 1024L * 1024L

        fun compareSemVer(remote: String, local: String): Int {
            val remoteCore = remote.substringBefore('+').substringBefore('-')
            val localCore = local.substringBefore('+').substringBefore('-')
            val r = remoteCore.split(".").mapNotNull { it.toIntOrNull() }
            val l = localCore.split(".").mapNotNull { it.toIntOrNull() }
            for (i in 0 until 3) {
                val rv = r.getOrElse(i) { 0 }
                val lv = l.getOrElse(i) { 0 }
                if (rv != lv) return rv.compareTo(lv)
            }
            val remotePre = remote.substringBefore('+').contains('-')
            val localPre = local.substringBefore('+').contains('-')
            if (remotePre != localPre) {
                return if (remotePre) -1 else 1
            }
            return 0
        }
    }
}

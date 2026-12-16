package tech.credoapp.credo

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.widget.Toast

object UpdateManagerFactory {
    fun create(activity: Activity): AppUpdateManager = object : AppUpdateManager {
        override fun checkForUpdate(silent: Boolean) {
            if (silent || activity.isFinishing || activity.isDestroyed) return
            val storeUri = Uri.parse("https://play.google.com/store/apps/details?id=${BuildConfig.APPLICATION_ID}")
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, storeUri))
            } catch (_: Exception) {
                Toast.makeText(
                    activity,
                    "Las actualizaciones se gestionan desde Google Play Store (v${BuildConfig.VERSION_NAME}).",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }

        override fun resumePendingInstallIfPermitted() = Unit
    }
}

package tech.credoapp.credo

import android.app.Activity

object UpdateManagerFactory {
    fun create(activity: Activity): AppUpdateManager = GitHubUpdateEngine(activity)
}

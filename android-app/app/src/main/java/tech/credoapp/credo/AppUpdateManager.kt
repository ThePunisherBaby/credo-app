package tech.credoapp.credo

interface AppUpdateManager {
    fun checkForUpdate(silent: Boolean = true)
    fun resumePendingInstallIfPermitted()
}

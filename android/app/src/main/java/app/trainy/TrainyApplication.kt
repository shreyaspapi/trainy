package app.trainy

import android.app.Application
import app.trainy.services.LocationCenter
import app.trainy.services.WakeAlarmCenter
import app.trainy.store.AppStore

/**
 * Holds the app-wide objects (the iOS app's singletons): the store and the
 * services that follow it. Services register themselves on the store as
 * listeners in [onCreate].
 */
class TrainyApplication : Application() {
    lateinit var store: AppStore
        private set
    lateinit var location: LocationCenter
        private set
    lateinit var wakeAlarms: WakeAlarmCenter
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        WakeAlarmCenter.createChannel(this)
        store = AppStore(this)
        location = LocationCenter(this)
        wakeAlarms = WakeAlarmCenter(this)
        AppServices.install(this)
    }

    companion object {
        lateinit var instance: TrainyApplication
            private set
    }
}

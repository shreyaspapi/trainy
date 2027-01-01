package app.trainy

import android.app.Application
import app.trainy.core.IST
import app.trainy.core.L10n
import app.trainy.l10n.L10nIds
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
        // Text goes through app.trainy.core.tr; this finds it in the app's language.
        L10n.lookup = { key -> L10nIds.id(key)?.let { resources.getString(it) } }
        // Day and month names in the app's language too.
        IST.nameLocale = { resources.configuration.locales[0] }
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

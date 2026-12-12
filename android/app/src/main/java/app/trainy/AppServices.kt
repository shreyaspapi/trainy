package app.trainy

import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import app.trainy.services.CalendarSync
import app.trainy.services.LiveUpdateCenter
import app.trainy.services.NotificationChannels
import app.trainy.services.PushCenter
import app.trainy.store.AppStore
import app.trainy.store.StoreListener
import app.trainy.widgets.WidgetBridge
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/**
 * Plugs the services (push, live updates, widgets, wake alarms, calendar)
 * into the store so they follow its changes. Port of the iOS `AppServices`:
 * each runs again whenever the trains, a load, the alert switches or Pro change.
 */
object AppServices {
    private var started = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    fun install(app: TrainyApplication) {
        if (started) return
        started = true
        val store = app.store
        NotificationChannels.createAll(app)
        PushCenter.attach(app, store)
        LiveUpdateCenter.attach(app, store)
        LiveUpdateCenter.resume()
        CalendarSync.attach(app)
        WidgetBridge.schedule(app)

        store.addListener(object : StoreListener {
            override fun tripsChanged(store: AppStore) = observe(app, store)
            override fun loadFinished(store: AppStore) = observe(app, store)
            override fun settingsChanged(store: AppStore) = observe(app, store)

            override fun unitsChanged(store: AppStore) {
                // iOS: WidgetCenter.shared.reloadAllTimelines(); the Live Update shows times too.
                WidgetBridge.reload(app)
                LiveUpdateCenter.refreshShown(force = true)
            }

            override suspend fun forgetDevice(store: AppStore) = PushCenter.forgetDevice()
        })

        // Pro bought, restored or expired: platform alerts and Live Updates follow it.
        scope.launch {
            snapshotFlow { store.purchases.access }.distinctUntilChanged().drop(1).collect { observe(app, store) }
        }

        // iOS `scenePhase == .active`: notifications or calendar access may have changed in Settings.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                PushCenter.refreshAuthorization()
                CalendarSync.refreshAccess()
            }
        })

        observe(app, store)
    }

    /** iOS `AppServices.observe`: every service catches up with the store. Main thread. */
    private fun observe(app: TrainyApplication, store: AppStore) {
        PushCenter.storeChanged()
        LiveUpdateCenter.storeChanged(store)
        WidgetBridge.storeChanged(app, store)
        app.wakeAlarms.storeChanged(store.wakeAlarm, store.trips, store.savedTripIDs - store.trips.map { it.id }.toSet())
        CalendarSync.storeChanged(store)
    }
}

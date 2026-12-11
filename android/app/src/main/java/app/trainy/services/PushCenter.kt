package app.trainy.services

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationManagerCompat
import app.trainy.BuildConfig
import app.trainy.core.APIError
import app.trainy.core.DevicePrefs
import app.trainy.core.DeviceRegistration
import app.trainy.core.DeviceTrip
import app.trainy.core.PushEnvironment
import app.trainy.core.PushPlatform
import app.trainy.core.TrainyAPI
import app.trainy.core.registerDevice
import app.trainy.core.unregisterDevice
import app.trainy.store.AppConfig
import app.trainy.store.AppStore
import app.trainy.store.Prefs
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.net.URI

/**
 * Keeps the Trainy server told which trains this phone follows and which
 * alerts it wants, so it can send push notifications while the app is closed.
 * Port of the iOS `PushCenter`, over Firebase Cloud Messaging.
 *
 * `PUT /v1/devices/:fcmToken` (with `platform: "android"`, no `environment`)
 * is sent a moment after the trains or the alert switches change, once per
 * launch and for every new token (the old one is deleted), and
 * `DELETE` when there is nothing left to tell this phone about. The
 * registration also stays while Live Updates need it: the server only follows
 * a Live Update whose phone is registered (with every alert off when
 * notifications aren't allowed).
 *
 * Firebase is set up by hand from `BuildConfig.FCM_*`; when those are empty
 * there is no token and push is simply off. Taps on alerts open the app with
 * `MainActivity.EXTRA_TRIP_ID` / `EXTRA_FRIEND_ID` (see [TrainyMessagingService]).
 * The POST_NOTIFICATIONS permission is asked for by the UI: watch
 * [permissionWanted] (the moments iOS asked) and call [refreshAuthorization]
 * after the answer.
 */
object PushCenter {
    /** True when notifications can show (permission given and not blocked in Settings). */
    var notificationsAllowed by mutableStateOf(false)
        private set

    /**
     * Set when iOS would have asked for notification permission: a train was
     * added or an alert switched on while permission isn't given. The UI asks
     * (once), then calls [permissionAsked].
     */
    var permissionWanted by mutableStateOf(false)
        private set

    /** Android has no APNs gateway: the registration leaves `environment` out (see backend/docs/android-client.md). */
    private val environment: PushEnvironment? = null

    /** True when this build has Firebase settings, so it can receive pushes at all. */
    val isConfigured: Boolean get() = BuildConfig.FCM_PROJECT_ID.isNotEmpty()

    private lateinit var context: Context
    private var store: AppStore? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** This phone's FCM registration token, once Firebase has given it. */
    var deviceToken: String? = null
        private set

    /** What the server last accepted. Kept in memory only, so every launch sends once. */
    private var lastSent: DeviceRegistration? = null
    /**
     * Set after the registration was deleted on purpose (account deleted, data
     * erased): nothing is sent again until the trains or switches change.
     */
    private var suppressed: DeviceRegistration? = null
    private var syncJob: Job? = null
    private var syncing = false
    private var syncAgain = false
    private var knownTrips: Set<String>? = null
    private var knownPrefs: DevicePrefs? = null

    private const val REGISTERED_KEY = "pushRegisteredToken"

    private val defaults get() = Prefs.defaults(context)

    /** The token the server has a registration for, so it can be deleted later. */
    private var registeredToken: String?
        get() = defaults.getString(REGISTERED_KEY, null)
        set(value) {
            defaults.edit().apply { if (value == null) remove(REGISTERED_KEY) else putString(REGISTERED_KEY, value) }.apply()
        }

    /**
     * The token the server knows this phone by. Live Update registrations name
     * it. Kept across launches, so it is there when a push wakes the app.
     */
    val serverDeviceToken: String? get() = if (::context.isInitialized) registeredToken else null

    private val api: TrainyAPI get() = TrainyAPI(URI(AppConfig.server))

    /** Starts Firebase (when configured) and follows `store`. Called once from `AppServices.install`. */
    fun attach(context: Context, store: AppStore) {
        this.context = context.applicationContext
        this.store = store
        startFirebase()
        refreshAuthorization()
    }

    private fun startFirebase() {
        if (!isConfigured) return
        try {
            if (FirebaseApp.getApps(context).isEmpty()) {
                val options = FirebaseOptions.Builder()
                    .setProjectId(BuildConfig.FCM_PROJECT_ID)
                    .setApplicationId(BuildConfig.FCM_APP_ID)
                    .setApiKey(BuildConfig.FCM_API_KEY)
                    .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                    .build()
                FirebaseApp.initializeApp(context, options)
            }
            val messaging = FirebaseMessaging.getInstance()
            // Off in the manifest so nothing starts before the options above exist.
            messaging.isAutoInitEnabled = true
            messaging.token.addOnSuccessListener { token -> tokenChanged(token) }
        } catch (_: Exception) {
            // Bad settings: no token, so the server simply has nowhere to send.
        }
    }

    /** A new FCM token (first launch, app data cleared, or Firebase rotated it). Any thread. */
    fun tokenChanged(token: String) {
        scope.launch {
            if (token.isEmpty() || token == deviceToken) return@launch
            deviceToken = token
            scheduleSync()
        }
    }

    /** Something other than the store changed what should be registered (Live Updates). `force` sends again even when unchanged. */
    fun needsSync(force: Boolean = false) {
        if (force) lastSent = null
        scheduleSync()
    }

    /** Reads the notification permission again (it can change in Settings). */
    fun refreshAuthorization() {
        if (!::context.isInitialized) return
        notificationsAllowed = NotificationManagerCompat.from(context).areNotificationsEnabled()
        if (notificationsAllowed) permissionWanted = false
        scheduleSync()
    }

    /** The UI asked (or decided not to ask) for notification permission. */
    fun permissionAsked() {
        permissionWanted = false
        refreshAuthorization()
    }

    /** iOS `askPermission`: the first time it matters, never at first launch. */
    private fun askPermission() {
        if (!notificationsAllowed) permissionWanted = true
    }

    /** Called whenever the trains or the alert switches may have changed. */
    fun storeChanged() {
        val store = store ?: return
        val ids = store.trips.map { it.id }.toSet()
        val prefs = prefs(store)
        knownTrips?.let { if ((ids - it).isNotEmpty()) askPermission() }
        knownPrefs?.let { if (switchedOn(it, prefs)) askPermission() }
        knownTrips = ids
        knownPrefs = prefs
        scheduleSync()
    }

    /** Deletes this phone's registration on the server (account deleted or data erased). */
    suspend fun forgetDevice() {
        syncJob?.cancel()
        store?.let { suppressed = registration(it) }
        lastSent = null
        // The server drops the Live Updates with the device.
        LiveUpdateCenter.deviceForgotten()
        val token = registeredToken ?: deviceToken ?: return
        try {
            api.unregisterDevice(token = token)
            registeredToken = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: APIError) {
            if (e.kind == APIError.Kind.notFound) registeredToken = null
        } catch (_: Exception) {
        }
    }

    // MARK: Registration

    private fun prefs(store: AppStore) = DevicePrefs(
        platform = store.notifyPlatform, delays = store.notifyDelays, chart = store.notifyChart,
        arrival = store.notifyArrival, journey = store.notifyJourney,
    )

    private fun switchedOn(old: DevicePrefs, new: DevicePrefs): Boolean =
        (!old.platform && new.platform) || (!old.delays && new.delays) || (!old.chart && new.chart) ||
            (!old.arrival && new.arrival) || (!old.journey && new.journey)

    private fun registration(store: AppStore): DeviceRegistration {
        var prefs = prefs(store)
        // Alerts can't show without permission: the server is then told none are wanted.
        if (!notificationsAllowed) prefs = DevicePrefs(platform = false, delays = false, chart = false, arrival = false)
        val friendTrips = if (notificationsAllowed) store.deviceFriendTrips else emptyList()
        val trips = store.trips.filter { it.journeyDate.isNotEmpty() }.map { trip ->
            val pnr = trip.pnr.filter { it.isDigit() }
            // Platform alerts are part of Pro, unlocked per train: a Journey Pass covers only its own.
            DeviceTrip(
                trainNumber = trip.number, date = trip.journeyDate, fromCode = trip.fromCode, toCode = trip.toCode,
                pnr = pnr.ifEmpty { null }, platform = prefs.platform && store.hasPro(trip.id),
            )
        }
        prefs = prefs.copy(platform = trips.any { it.platform == true })
        return DeviceRegistration(environment = environment, prefs = prefs, trips = trips, friendTrips = friendTrips, platform = PushPlatform.android)
    }

    /**
     * Whether the server should keep a registration for this phone: alerts to
     * send (about the user's trains or friends'), or Live Updates it follows.
     */
    private fun isWanted(body: DeviceRegistration): Boolean {
        if (body.friendTrips.isNotEmpty()) return true
        if (body.trips.isEmpty()) return false
        return body.prefs.any || LiveUpdateCenter.needsServer
    }

    private fun scheduleSync() {
        if (!::context.isInitialized) return
        syncJob?.cancel()
        syncJob = scope.launch {
            delay(2_000)
            sync()
        }
    }

    private suspend fun sync() {
        if (syncing) {
            syncAgain = true
            return
        }
        syncing = true
        try {
            do {
                syncAgain = false
                syncOnce()
            } while (syncAgain)
        } finally {
            syncing = false
        }
    }

    private suspend fun syncOnce() {
        val store = store ?: return
        // While some train in My Trains has no reading, `trips` is short of
        // it: sending now would drop it from the server's watch list, or
        // delete the registration outright. The next load tries again.
        if (store.tripsIncomplete) return
        val body = registration(store)
        suppressed?.let {
            if (body == it) return
            suppressed = null
        }
        val wanted = isWanted(body)
        val token = deviceToken
        val old = registeredToken
        if (token != null && wanted) {
            if (body == lastSent && old == token) return
            if (old != null && old != token) {
                // Firebase gave this phone a new token; the old one is dead.
                runCatching { api.unregisterDevice(token = old) }
            }
            try {
                api.registerDevice(token = token, registration = body)
                lastSent = body
                registeredToken = token
                // Live Updates waiting for a registered device can go now.
                LiveUpdateCenter.deviceRegistered()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Tried again on the next change (at most a minute away while trains load).
            }
        } else if (!wanted && old != null && (token != null || !notificationsAllowed)) {
            // No trains, or no alerts wanted and no Live Update to follow.
            try {
                api.unregisterDevice(token = old)
                registeredToken = null
                lastSent = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: APIError) {
                if (e.kind == APIError.Kind.notFound) {
                    registeredToken = null
                    lastSent = null
                }
            } catch (_: Exception) {
            }
        }
    }
}

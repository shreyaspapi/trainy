package app.trainy.services

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.trainy.MainActivity
import app.trainy.R
import app.trainy.core.APIError
import app.trainy.core.ActivityTrip
import app.trainy.core.LiveUpdatesRegistration
import app.trainy.core.PushTripRef
import app.trainy.core.TimeInterval
import app.trainy.core.TrainActivityAttributes
import app.trainy.core.TrainDTO
import app.trainy.core.TrainLiveState
import app.trainy.core.TrainyAPI
import app.trainy.core.TrainyJson
import app.trainy.core.TrainyPalette
import app.trainy.core.Trip
import app.trainy.core.WidgetTrain
import app.trainy.core.registerLiveUpdates
import app.trainy.core.timeIntervalSince1970
import app.trainy.core.unregisterLiveUpdates
import app.trainy.store.AppConfig
import app.trainy.store.AppStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.net.URI
import java.time.Instant

/**
 * The Live Update of a followed train: an ongoing notification that Android 16
 * promotes to the status bar chip and the top of the lock screen (Figma 11, 64),
 * drawn with `Notification.ProgressStyle`; a plain ongoing notification with a
 * progress bar below Android 16. Port of the iOS `LiveActivityCenter`.
 *
 * The server keeps it current while the app is closed: the journeys followed
 * live are sent as one list per phone (`PUT /v1/live-updates/:fcmToken`, the
 * Android counterpart of the Live Activity tokens), and come back as FCM data
 * messages `kind: "live"` ([handle]). While the app runs it also updates the
 * notification itself from the data it has just loaded ([storeChanged]).
 *
 * Trains set to go live ([isPlanned]) are in that list before they start
 * too, the Android counterpart of push-to-start: the first update the server
 * sends (from about 6 hours before departure) puts the notification up. When
 * Trainy is open within [lead] of departure it starts the notification itself.
 */
@SuppressLint("StaticFieldLeak") // Holds the application context only.
object LiveUpdateCenter {
    /** Trips that have a Live Update showing now. */
    var activeTripIDs by mutableStateOf(emptySet<String>())
        private set
    /** Trips whose Live Update the server is following. */
    var serverTripIDs by mutableStateOf(emptySet<String>())
        private set
    /** Trips the server will start by itself, as it last confirmed. */
    var remoteStartTripIDs by mutableStateOf(emptySet<String>())
        private set

    /** Start one by itself for every Pro train leaving within a few hours. */
    var autoStart: Boolean
        get() = autoStartState
        set(value) {
            autoStartState = value
            prefs.edit().putBoolean(Keys.AUTO_START, value).apply()
            syncServer()
        }
    private var autoStartState by mutableStateOf(true)

    // Compose state, so the train page's switch follows plan() and cancelPlan().
    private var scheduledState by mutableStateOf(emptyList<String>())
    private var handledState by mutableStateOf(emptyList<String>())

    /** Trips turned on by hand while still far off; they start when due. */
    private var scheduled: List<String>
        get() = scheduledState
        set(value) {
            scheduledState = value
            saveList(Keys.SCHEDULED, value)
        }
    /**
     * Trips never to start by themselves again: started once already (so one
     * turned off or swiped away stays off), or turned off before starting.
     */
    private var handled: List<String>
        get() = handledState
        set(value) {
            handledState = value.takeLast(60)
            saveList(Keys.HANDLED, handledState)
        }

    /** How long before departure the app starts a Live Update by itself, as on iOS. */
    const val lead: TimeInterval = 3 * 3600.0

    /** One showing Live Update: what it is about and the reading it shows. */
    @Serializable
    private data class Record(
        val info: TrainActivityAttributes,
        val state: TrainLiveState,
        /** Halts on the track, 0…1 (see [LiveUpdateContent.stopFractions]). */
        val stops: List<Double> = emptyList(),
        /** The app's "Near Godhra" line; dropped when the server sends a newer reading. */
        val near: String? = null,
        /** When what is shown was worked out (local) or sent (server), Unix seconds. */
        val shownAt: Double = 0.0,
        /** After this (Unix seconds) the text says how old the reading is. */
        val staleAt: Double? = null,
        /** Set by the server's `end`: when to take the final notification down. */
        val dismissAt: Double? = null,
    )

    private object Keys {
        const val FILE = "liveUpdates"
        const val RECORDS = "records"
        const val AUTO_START = "liveActivityAutoStart"
        const val SCHEDULED = "liveActivityScheduled"
        const val HANDLED = "liveActivityHandled"
        /** The FCM token the server has our Live Update list under. */
        const val REGISTERED = "liveUpdatesToken"
        /** When the list was last accepted (Unix seconds): it is sent again daily, as the server drops it after 2 days. */
        const val SENT_AT = "liveUpdatesSentAt"
    }

    private const val TAG = "live"
    private const val ACTION_STOP = "app.trainy.live.STOP"
    private const val ACTION_DISMISSED = "app.trainy.live.DISMISSED"
    private const val EXTRA_TRIP = "tripID"

    private lateinit var context: Context
    private var store: AppStore? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var records: Map<String, Record> = emptyMap()
    /** Per trip: the fields last posted, so unchanged ones aren't posted again. */
    private val shown = mutableMapOf<String, LiveUpdateFields>()
    private var sent: LiveUpdatesRegistration? = null
    private var syncJob: Job? = null

    private val recordsSerializer = MapSerializer(String.serializer(), Record.serializer())
    private val prefs get() = context.getSharedPreferences(Keys.FILE, Context.MODE_PRIVATE)
    private val api: TrainyAPI get() = TrainyAPI(URI(AppConfig.server))

    /** Called once from `AppServices.install`, before [resume]. */
    fun attach(context: Context, store: AppStore) {
        if (::context.isInitialized) return
        this.context = context.applicationContext
        this.store = store
        val p = prefs
        autoStartState = p.getBoolean(Keys.AUTO_START, true)
        scheduled = loadList(Keys.SCHEDULED)
        handled = loadList(Keys.HANDLED)
        records = p.getString(Keys.RECORDS, null)
            ?.let { runCatching { TrainyJson.decodeFromString(recordsSerializer, it) }.getOrNull() }
            .orEmpty()
    }

    /** True when Live Updates can show: notifications allowed and the channel on. */
    val isEnabled: Boolean
        get() = ::context.isInitialized &&
            NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            NotificationChannels.isOn(context, NotificationChannels.LIVE)

    /** Android 16: false when the user turned off "Live updates" (promotion) for Trainy. */
    val canPromote: Boolean
        get() = Build.VERSION.SDK_INT < 36 || !::context.isInitialized ||
            context.getSystemService(NotificationManager::class.java).canPostPromotedNotifications()

    fun isActive(tripID: String): Boolean = tripID in activeTripIDs

    /** True when the trip will go live by itself once its departure is near. */
    fun isPlanned(tripID: String): Boolean = tripID in scheduled || (autoStart && tripID !in handled)

    /** True when the server will start the trip's Live Update by itself. */
    fun startsRemotely(tripID: String): Boolean = tripID in remoteStartTripIDs

    /** True when the trip's Live Update keeps updating with Trainy closed. */
    fun followedByServer(tripID: String): Boolean = tripID in serverTripIDs

    fun plan(tripID: String) {
        if (tripID !in scheduled) scheduled = scheduled + tripID
        syncServer()
    }

    fun cancelPlan(tripID: String) {
        scheduled = scheduled - tripID
        if (tripID !in handled) handled = handled + tripID
        syncServer()
    }

    /** True while the server needs this phone's device registration: it follows a Live Update, or may start one. */
    val needsServer: Boolean
        get() {
            if (!isEnabled) return false
            if (records.isNotEmpty()) return true
            val store = store ?: return false
            return startTrips(store).isNotEmpty()
        }

    /**
     * At launch: puts back Live Updates lost to a restart, ends finished ones,
     * and tells the server what to follow.
     */
    fun resume() {
        if (!::context.isInitialized) return
        val showing = showingTripIDs()
        val now = Instant.now()
        for ((id, record) in records) {
            if (record.state.isFinished) {
                remove(id)
            } else if (id !in showing) {
                post(id, record, now)
            }
        }
        refreshActive()
        syncServer()
    }

    // MARK: Starting and ending

    /** Puts `trip` up as a Live Update. False when notifications are off or it has nothing to follow. */
    fun start(trip: Trip, train: TrainDTO): Boolean {
        if (!isEnabled) return false
        if (isActive(trip.id)) return true
        val now = Instant.now()
        // "Left 17:00" on the card.
        val info = TrainActivityAttributes.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode)
            .copy(departure = WidgetTrain.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode, now = now).departure)
        val state = TrainLiveState.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode, now = now)
        if (state.isFinished) return false
        val record = Record(
            info, state, LiveUpdateContent.stopFractions(train, trip.fromCode, trip.toCode), trip.liveText.ifEmpty { null },
            shownAt = now.timeIntervalSince1970, staleAt = staleAt(state, now),
        )
        if (!post(trip.id, record, now)) return false
        save(trip.id, record)
        // Started once: never started again by itself, so one turned off or swiped away stays off.
        startedOnce(trip.id)
        refreshActive()
        syncServer()
        return true
    }

    /** Takes `tripID`'s Live Update down. */
    fun stop(tripID: String) {
        NotificationManagerCompat.from(context).cancel(TAG, notificationID(tripID))
        remove(tripID)
        refreshActive()
        syncServer()
    }

    /** The user swiped it away: as on iOS, it stays off. */
    private fun dismissed(tripID: String) {
        if (tripID !in records) return
        remove(tripID)
        refreshActive()
        syncServer()
    }

    /** Shows the final reading for a while (half an hour after arriving), then lets it go. */
    private fun end(tripID: String, record: Record, final: TrainLiveState?) {
        if (final != null) {
            post(tripID, record.copy(state = final), Instant.now(), ending = true)
        } else {
            NotificationManagerCompat.from(context).cancel(TAG, notificationID(tripID))
        }
        remove(tripID)
        refreshActive()
        syncServer()
    }

    private fun startedOnce(tripID: String) {
        if (tripID in scheduled) scheduled = scheduled - tripID
        if (tripID !in handled) handled = handled + tripID
    }

    private fun save(tripID: String, record: Record) {
        records = records + (tripID to record)
        persist()
    }

    private fun remove(tripID: String) {
        records = records - tripID
        shown.remove(tripID)
        persist()
    }

    private fun persist() {
        prefs.edit().putString(Keys.RECORDS, TrainyJson.encodeToString(recordsSerializer, records)).apply()
    }

    private fun refreshActive() {
        val active = records.keys.toSet()
        if (active != activeTripIDs) {
            activeTripIDs = active
            // The device registration may now be needed, or no longer.
            PushCenter.needsSync()
        }
    }

    // MARK: Pushes from the server

    /** A `kind: "live"` data message. Main thread. */
    fun handle(message: LiveMessage) {
        if (!::context.isInitialized) return
        val id = message.tripID
        val record = records[id]
        if (record == null) {
            // Not showing: start it when this trip is one set to go live by itself.
            if (message.ending || !isEnabled || !isPlanned(id)) return
            val store = store
            if (store != null && !store.hasPro(id)) return
            val trip = store?.trips?.firstOrNull { it.id == id }
            val train = store?.train(id)
            val info = if (train != null) {
                TrainActivityAttributes.make(train = train, fromCode = message.fromCode, toCode = message.toCode)
                    .copy(departure = WidgetTrain.make(train = train, fromCode = message.fromCode, toCode = message.toCode, now = Instant.now()).departure)
            } else {
                TrainActivityAttributes(
                    trainNumber = message.trainNumber, trainName = trip?.name ?: "", date = message.date,
                    fromCode = message.fromCode, toCode = message.toCode,
                    fromName = trip?.fromStation ?: message.fromCode, toName = trip?.toStation ?: message.toCode,
                )
            }
            val stops = train?.let { LiveUpdateContent.stopFractions(it, message.fromCode, message.toCode) }.orEmpty()
            val started = Record(
                info, message.state, stops,
                shownAt = message.timestamp ?: Instant.now().timeIntervalSince1970, staleAt = message.staleDate,
            )
            if (!post(id, started, Instant.now())) return
            save(id, started)
            startedOnce(id)
            refreshActive()
            syncServer()
            return
        }
        // Older than what is showing (the app's own reading is newer): ignored.
        val sentAt = message.timestamp ?: Instant.now().timeIntervalSince1970
        if (!message.ending && sentAt < record.shownAt) return
        val next = record.copy(
            state = message.state, near = null, shownAt = sentAt, staleAt = message.staleDate, dismissAt = message.dismissalDate,
        )
        if (message.ending) {
            end(id, next, message.state)
        } else {
            save(id, next)
            post(id, next, Instant.now())
        }
    }

    // MARK: Following the app's data

    /**
     * Called after the trains change: updates showing Live Updates, ends the
     * ones whose train arrived or was removed, and starts due ones.
     */
    fun storeChanged(store: AppStore) {
        if (!::context.isInitialized) return
        this.store = store
        val now = Instant.now()
        for ((id, record) in records) {
            val train = store.train(id)
            if (train == null) {
                // No reading right now. Only a train that is no longer in My
                // Trains ends it; one whose request failed keeps it until the next load.
                if (store.hasLoaded && id !in store.savedTripIDs) end(id, record, final = null)
                continue
            }
            val info = record.info
            val state = TrainLiveState.make(train = train, fromCode = info.fromCode, toCode = info.toCode, now = now)
            val trip = store.trips.firstOrNull { it.id == id }
            val next = record.copy(
                state = state,
                stops = LiveUpdateContent.stopFractions(train, info.fromCode, info.toCode),
                near = trip?.liveText?.ifEmpty { null },
                shownAt = now.timeIntervalSince1970,
                staleAt = staleAt(state, now),
            )
            if (state.isFinished) {
                end(id, next, state)
            } else {
                save(id, next)
                post(id, next, now)
            }
        }
        startDue(store, now)
    }

    /** A moving train's reading is old after half an hour without news (iOS `content(_:)`). */
    private fun staleAt(state: TrainLiveState, now: Instant): Double? =
        if (state.status == TrainLiveState.Status.running) now.timeIntervalSince1970 + 30 * 60 else null

    /** The periodic refresh: redraws countdowns and keeps the server's list from expiring. */
    fun periodic() {
        refreshShown()
        syncServer()
    }

    /** Redraws the countdowns from the readings already held (the periodic refresh, or units changed). */
    fun refreshShown(force: Boolean = false) {
        if (!::context.isInitialized) return
        if (force) shown.clear()
        val now = Instant.now()
        for ((id, record) in records) post(id, record, now)
    }

    private fun startDue(store: AppStore, now: Instant) {
        if (!isEnabled) return
        for (trip in store.trips) {
            if (trip.hasArrived || isActive(trip.id) || !isPlanned(trip.id)) continue
            if (!store.hasPro(trip.id)) continue
            val train = store.train(trip.id) ?: continue
            val item = WidgetTrain.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode, now = now)
            val moving = item.state.status == TrainLiveState.Status.running || item.state.status == TrainLiveState.Status.upcoming
            if (!moving || item.departure - now.timeIntervalSince1970 >= lead) continue
            start(trip, train)
        }
        // Forget plans for trains no longer followed (not ones merely without a reading yet).
        val followed = store.savedTripIDs
        if (store.hasLoaded && scheduled.any { it !in followed }) scheduled = scheduled.filter { it in followed }
        // Trains added, removed, bought or arrived change what the server may start.
        syncServer()
    }

    /** Pro trains set to go live that aren't live yet: the ones the server may start. */
    private fun startTrips(store: AppStore): List<ActivityTrip> =
        store.trips
            .filter { !it.hasArrived && it.statusValue != "Cancelled" && it.journeyDate.isNotEmpty() }
            .filter { !isActive(it.id) && isPlanned(it.id) && store.hasPro(it.id) }
            .map { ActivityTrip(trainNumber = it.number, date = it.journeyDate, fromCode = it.fromCode, toCode = it.toCode) }

    // MARK: The server's list

    /** The phone's device registration was accepted: sends what waited for it. */
    fun deviceRegistered() = syncServer()

    /** The device registration was deleted on purpose; the server dropped the list with it. */
    fun deviceForgotten() {
        if (!::context.isInitialized) return
        syncJob?.cancel()
        sent = null
        serverTripIDs = emptySet()
        remoteStartTripIDs = emptySet()
        prefs.edit().remove(Keys.REGISTERED).apply()
    }

    private fun syncServer() {
        if (!::context.isInitialized) return
        syncJob?.cancel()
        syncJob = scope.launch {
            delay(2_000)
            sendList()
        }
    }

    /**
     * Tells the server which journeys to follow: the ones showing and the ones
     * it may start. `PUT` with the list, or `DELETE` when there are none.
     */
    private suspend fun sendList() {
        val store = store ?: return
        val registered = prefs.getString(Keys.REGISTERED, null)
        val starts = if (isEnabled && store.hasLoaded) startTrips(store) else emptyList()
        val live = records.values.map { ActivityTrip(trainNumber = it.info.trainNumber, date = it.info.date, fromCode = it.info.fromCode, toCode = it.info.toCode) }
        val trips = (live + starts).distinctBy { it.tripID }
        if (trips.isEmpty()) {
            serverTripIDs = emptySet()
            remoteStartTripIDs = emptySet()
            registered ?: return
            try {
                api.unregisterLiveUpdates(token = registered)
            } catch (e: CancellationException) {
                throw e
            } catch (e: APIError) {
                if (e.kind != APIError.Kind.notFound) return
            } catch (_: Exception) {
                return // Tried again on the next change.
            }
            prefs.edit().remove(Keys.REGISTERED).remove(Keys.SENT_AT).apply()
            sent = null
            return
        }
        val device = PushCenter.serverDeviceToken
        if (device == null) {
            // The server follows Live Updates only for a registered phone.
            serverTripIDs = emptySet()
            remoteStartTripIDs = emptySet()
            PushCenter.needsSync()
            return
        }
        val body = LiveUpdatesRegistration(trips = trips)
        val now = Instant.now().timeIntervalSince1970
        val fresh = now - prefs.getLong(Keys.SENT_AT, 0L) < 24 * 3600
        if (body == sent && registered == device && fresh) return
        if (registered != null && registered != device) runCatching { api.unregisterLiveUpdates(token = registered) }
        try {
            api.registerLiveUpdates(token = device, registration = body)
            sent = body
            prefs.edit().putString(Keys.REGISTERED, device).putLong(Keys.SENT_AT, now.toLong()).apply()
            val ids = body.trips.map { it.tripID }.toSet()
            serverTripIDs = records.keys.filter { it in ids }.toSet()
            remoteStartTripIDs = starts.map { it.tripID }.filter { it in ids }.toSet()
        } catch (e: CancellationException) {
            throw e
        } catch (e: APIError) {
            if (e.kind == APIError.Kind.notFound) {
                // The server no longer knows this phone: register it again, then this.
                serverTripIDs = emptySet()
                remoteStartTripIDs = emptySet()
                PushCenter.needsSync(force = true)
            }
        } catch (_: Exception) {
            // The server keeps the list it had; tried again on the next change.
        }
    }

    // MARK: The notification

    private fun notificationID(tripID: String): Int = tripID.hashCode()

    private fun showingTripIDs(): Set<String> {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return emptySet()
        val ids = runCatching { manager.activeNotifications.filter { it.tag == TAG }.map { it.id }.toSet() }.getOrDefault(emptySet())
        return records.keys.filter { notificationID(it) in ids }.toSet()
    }

    /** Posts (or updates) the notification. False when it can't be shown. */
    private fun post(tripID: String, record: Record, now: Instant, ending: Boolean = false): Boolean {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            Build.VERSION.SDK_INT >= 33
        ) return false
        val stale = record.staleAt?.let { now.timeIntervalSince1970 > it } ?: false
        val fields = LiveUpdateContent.make(record.info, record.state, now, record.stops, record.near, stale)
        if (!ending && shown[tripID] == fields) return true
        val notification = if (Build.VERSION.SDK_INT >= 36) progressStyle(tripID, record, fields, ending) else compat(tripID, record, fields, ending)
        return try {
            NotificationManagerCompat.from(context).notify(TAG, notificationID(tripID), notification)
            shown[tripID] = fields
            true
        } catch (_: SecurityException) {
            false
        }
    }

    /** Android 16: a promoted ongoing notification with the journey as segments and stops. */
    @SuppressLint("NewApi")
    private fun progressStyle(tripID: String, record: Record, fields: LiveUpdateFields, ending: Boolean): Notification {
        val bounds = listOf(0) + fields.points + LiveUpdateContent.MAX
        val segments = bounds.zipWithNext().filter { (a, b) -> b > a }.map { (a, b) -> Notification.ProgressStyle.Segment(b - a) }
        val style = Notification.ProgressStyle()
            .setStyledByProgress(true)
            .setProgressSegments(segments)
            .setProgressPoints(fields.points.map { Notification.ProgressStyle.Point(it) })
            .setProgress(fields.progress)
            .setProgressTrackerIcon(Icon.createWithResource(context, R.drawable.ic_live_tracker))
        val builder = Notification.Builder(context, NotificationChannels.LIVE)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setContentTitle(fields.title)
            .setContentText(fields.text)
            .setSubText(fields.subText)
            .setStyle(style)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setColor(TrainyPalette.yellow.toInt())
            .setContentIntent(openIntent(record))
            .setDeleteIntent(broadcast(ACTION_DISMISSED, tripID))
        fields.shortCriticalText?.let { builder.setShortCriticalText(it) }
        fields.platform?.let { builder.setLargeIcon(Icon.createWithBitmap(platformBadge(it))) }
        if (ending) {
            builder.setOngoing(false).setAutoCancel(true).setTimeoutAfter(endTimeout(record))
        } else {
            builder.setOngoing(true)
                .addExtras(Bundle().apply { putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true) })
            actions(tripID, record, fields).forEach { builder.addAction(it) }
        }
        return builder.build()
    }

    /** Below Android 16: an ongoing notification with a progress bar. */
    private fun compat(tripID: String, record: Record, fields: LiveUpdateFields, ending: Boolean): Notification {
        val builder = NotificationCompat.Builder(context, NotificationChannels.LIVE)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setContentTitle(fields.title)
            .setContentText(fields.text)
            .setSubText(fields.subText)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setColor(TrainyPalette.yellow.toInt())
            .setContentIntent(openIntent(record))
            .setDeleteIntent(broadcast(ACTION_DISMISSED, tripID))
            .setProgress(LiveUpdateContent.MAX, fields.progress, false)
        fields.platform?.let { builder.setLargeIcon(platformBadge(it)) }
        if (ending) {
            builder.setOngoing(false).setAutoCancel(true).setTimeoutAfter(endTimeout(record))
        } else {
            builder.setOngoing(true)
            builder.addAction(R.drawable.ic_action_share, "Share trip", shareIntent(tripID, record, fields))
            builder.addAction(R.drawable.ic_action_stop, "Stop live updates", broadcast(ACTION_STOP, tripID))
        }
        return builder.build()
    }

    @SuppressLint("NewApi")
    private fun actions(tripID: String, record: Record, fields: LiveUpdateFields): List<Notification.Action> = listOf(
        Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_action_share), "Share trip", shareIntent(tripID, record, fields)).build(),
        Notification.Action.Builder(Icon.createWithResource(context, R.drawable.ic_action_stop), "Stop live updates", broadcast(ACTION_STOP, tripID)).build(),
    )

    /**
     * The server's `dismissalDate` when it ended it; else half an hour after
     * arriving (iOS: dismissal 30 minutes on) and a quarter of an hour otherwise.
     */
    private fun endTimeout(record: Record): Long {
        record.dismissAt?.let { return maxOf(60_000L, ((it - Instant.now().timeIntervalSince1970) * 1000).toLong()) }
        return if (record.state.status == TrainLiveState.Status.arrived) 30 * 60_000L else 15 * 60_000L
    }

    /** `Notification.EXTRA_REQUEST_PROMOTED_ONGOING` (Android 16), not in the API 36 stubs. */
    private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"

    /** Opens the train: `trainy://train/<number>/<date>`, as the widget and iOS Live Activity do. */
    private fun openIntent(record: Record): PendingIntent {
        val url = PushTripRef(trainNumber = record.info.trainNumber, date = record.info.date).url
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url.toString()), context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(context, notificationID(record.info.tripID), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun shareIntent(tripID: String, record: Record, fields: LiveUpdateFields): PendingIntent {
        val info = record.info
        val text = "${fields.subText}, ${info.fromName} to ${info.toName}: ${fields.title} (${fields.text})"
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        val chooser = Intent.createChooser(send, "Share trip").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, notificationID(tripID) xor 0x5A5A, chooser, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun broadcast(action: String, tripID: String): PendingIntent {
        val intent = Intent(context, LiveUpdateReceiver::class.java).setAction(action).putExtra(EXTRA_TRIP, tripID)
        val code = notificationID(tripID) xor action.hashCode()
        return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** The yellow "PF 3" square (Figma 11). */
    private fun platformBadge(platform: String): Bitmap {
        val density = context.resources.displayMetrics.density
        val size = (48 * density).toInt()
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TrainyPalette.yellow.toInt() }
        canvas.drawRoundRect(RectF(0f, 0f, size.toFloat(), size.toFloat()), 12 * density, 12 * density, paint)
        paint.color = TrainyPalette.onYellow.toInt()
        paint.textAlign = Paint.Align.CENTER
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        paint.textSize = 11 * density
        canvas.drawText("PF", size / 2f, size * 0.36f, paint)
        paint.textSize = (if (platform.length > 2) 15 else 22) * density
        canvas.drawText(platform.take(4), size / 2f, size * 0.82f, paint)
        return bitmap
    }

    // MARK: Small helpers

    private fun loadList(key: String): List<String> =
        prefs.getString(key, null)?.let { runCatching { TrainyJson.decodeFromString(ListSerializer(String.serializer()), it) }.getOrNull() }.orEmpty()

    private fun saveList(key: String, value: List<String>) {
        if (!::context.isInitialized) return
        prefs.edit().putString(key, TrainyJson.encodeToString(ListSerializer(String.serializer()), value)).apply()
    }

    /** "Stop live updates" and swipes. */
    internal fun receive(intent: Intent) {
        val tripID = intent.getStringExtra(EXTRA_TRIP) ?: return
        when (intent.action) {
            ACTION_STOP -> stop(tripID)
            ACTION_DISMISSED -> dismissed(tripID)
        }
    }
}

/** The Live Update's "Stop live updates" button and swipe-away. */
class LiveUpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // The app (and so `AppServices.install`) is up before any receiver runs.
        LiveUpdateCenter.receive(intent)
    }
}

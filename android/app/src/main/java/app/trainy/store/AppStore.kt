@file:UseSerializers(InstantSerializer::class)

package app.trainy.store

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.core.APIError
import app.trainy.core.BoardRow
import app.trainy.core.DeviceFriendTrip
import app.trainy.core.FriendAlertLevel
import app.trainy.core.FriendTrip
import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.core.InstantSerializer
import app.trainy.core.LeaderboardEntry
import app.trainy.core.PNRDTO
import app.trainy.core.Passport
import app.trainy.core.PassportLeaderboard
import app.trainy.core.PassportSharing
import app.trainy.core.PastTrip
import app.trainy.core.Punctuality
import app.trainy.core.SampleData
import app.trainy.core.ShareDTO
import app.trainy.core.SharePassportDTO
import app.trainy.core.ShareRequest
import app.trainy.core.SharedTripDTO
import app.trainy.core.StationRef
import app.trainy.core.StatusKind
import app.trainy.core.SyncDataDTO
import app.trainy.core.SyncFriendTrainDTO
import app.trainy.core.SyncShareDTO
import app.trainy.core.SyncTripDTO
import app.trainy.core.TimeInterval
import app.trainy.core.TrainDTO
import app.trainy.core.TrainRef
import app.trainy.core.TrainResult
import app.trainy.core.TrainyAPI
import app.trainy.core.TrainyJson
import app.trainy.core.Trip
import app.trainy.core.TripBuilder
import app.trainy.core.account
import app.trainy.core.addingTimeInterval
import app.trainy.core.characters
import app.trainy.core.deleteAccount
import app.trainy.core.distantFuture
import app.trainy.core.distantPast
import app.trainy.core.hidden
import app.trainy.core.hide
import app.trainy.core.isNumber
import app.trainy.core.prefix
import app.trainy.core.saveData
import app.trainy.core.setEmail
import app.trainy.core.share
import app.trainy.core.signInWithApple
import app.trainy.core.signOut
import app.trainy.core.summary
import app.trainy.core.syncedData
import app.trainy.core.thinnedForSync
import app.trainy.core.timeIntervalSince
import app.trainy.core.tr
import app.trainy.core.trimmingWhitespaces
import app.trainy.core.unhide
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.io.File
import java.net.URI
import java.security.MessageDigest
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

/**
 * The last readings fetched from the server, kept on disk so saved trains
 * and friends still show (as old data) after a relaunch without a connection.
 */
@Serializable
private data class Readings(
    var saved: List<Saved> = emptyList(),
    var friends: List<Friend> = emptyList(),
    var friendTrains: Map<String, TrainDTO> = emptyMap(),
    /**
     * When each reading was fetched, keyed by saved trip id, share code or friend train id.
     * Missing in files written before this was added.
     */
    var fetchedAt: Map<String, Instant>? = null,
) {
    @Serializable
    data class Saved(val id: String, val train: TrainDTO, val pnr: PNRDTO? = null)

    @Serializable
    data class Friend(val code: String, val share: ShareDTO, val trip: SharedTripDTO? = null, val train: TrainDTO? = null)
}

/**
 * Everything the screens show, and the only place that talks to the server.
 * Port of AppStore.swift (`@MainActor @Observable`): every property the
 * screens read is Compose state. Read and change it on the main thread; the
 * `suspend` functions move to the main thread themselves.
 *
 * When the server can't be reached it keeps showing the last data it loaded
 * and tries again about once a minute.
 */
class AppStore(context: Context) {
    private val app: Context = context.applicationContext
    private val defaults = Defaults(Prefs.defaults(app))
    private val keychain = Keychain(app)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** Disk writes, one at a time and in order. */
    @OptIn(ExperimentalCoroutinesApi::class)
    private val disk = Dispatchers.IO.limitedParallelism(1)
    private val listeners = CopyOnWriteArrayList<StoreListener>()
    /**
     * The last readings, shown at launch until fresh ones arrive. In filesDir,
     * not cacheDir: the system may clear the cache, which would leave My Trains
     * empty offline and drop the wake-up alarms of trains without a reading.
     */
    private val readingsFile = File(app.filesDir, "readings.json").also { moveOldReadings(it) }

    /** Builds before readings moved kept them in the cache: moved once. */
    private fun moveOldReadings(file: File) {
        val old = File(app.cacheDir, "readings.json")
        if (!old.exists()) return
        runCatching {
            if (!file.exists() && !old.renameTo(file)) old.copyTo(file)
            old.delete()
        }
    }

    private object Keys {
        const val name = "userName"
        const val notifyPlatform = "notifyPlatform"
        const val notifyDelays = "notifyDelays"
        const val notifyChart = "notifyChart"
        const val notifyArrival = "notifyArrival"
        const val notifyJourney = "notifyJourney"
        const val wakeAlarm = "wakeAlarm"
        const val friendAlertDefault = "friendAlertDefault"
        const val friendAlertLevels = "friendAlertLevels"
        const val hiddenFriends = "hiddenFriendCodes"
        const val followerCodes = "followerCodes"
        const val passportSharing = "passportSharing"
        const val saved = "savedTrips"
        const val shares = "friendShareCodes"
        const val myShare = "myShare"
        const val friendTrains = "friendTrains"
        const val toldFriends = "toldFriendCodes"
        const val removedFriends = "removedFriendCodes"
        const val seenDelays = "seenDelays"
        const val history = "pastTrips"
        const val alerts = "alerts"
        const val dataVersion = "dataVersion"

        // Renamed when the welcome screen was redesigned, so it shows once more.
        const val onboarded = "welcomeSeen"
        const val whatsNewSeen = "whatsNewSeenVersion"
        const val session = "session"
        const val syncedAt = "syncedAt"
        const val syncedHash = "syncedHash"
        const val lastSynced = "lastSynced"
    }

    init {
        // Builds before 1.0 seeded demo trains, friends and journeys from a
        // development server. Clear them once so the app starts empty.
        if (defaults.int(Keys.dataVersion) < 2) {
            for (key in listOf(
                Keys.saved, Keys.shares, Keys.history, Keys.alerts, Keys.name,
                "myShareCodes", "seededSampleTrips", "serverAddress", "useSampleData",
            )) {
                defaults.remove(key)
            }
            defaults.set(2, Keys.dataVersion)
        }
        // (Swift also moves a share kept in UserDefaults by December 2026 builds
        // into the Keychain. No Android build ever kept it there.)
    }

    // MARK: Settings (kept between launches)

    var userName: String by observed(defaults.string(Keys.name) ?: "") { _, new ->
        defaults.set(new, Keys.name)
        scheduleSync()
    }

    /** False until the welcome screen has been seen once. */
    var hasOnboarded: Boolean by observed(defaults.bool(Keys.onboarded)) { _, new -> defaults.set(new, Keys.onboarded) }

    /** The release whose notes the user last saw (see `WhatsNew`); empty before the first. */
    var whatsNewSeen: String
        get() = defaults.string(Keys.whatsNewSeen) ?: ""
        set(value) { defaults.set(value, Keys.whatsNewSeen) }
    var notifyPlatform: Boolean by observed(defaults.bool(Keys.notifyPlatform, true)) { _, new -> setting(new, Keys.notifyPlatform) }
    var notifyDelays: Boolean by observed(defaults.bool(Keys.notifyDelays, true)) { _, new -> setting(new, Keys.notifyDelays) }
    var notifyChart: Boolean by observed(defaults.bool(Keys.notifyChart, true)) { _, new -> setting(new, Keys.notifyChart) }
    var notifyArrival: Boolean by observed(defaults.bool(Keys.notifyArrival, true)) { _, new -> setting(new, Keys.notifyArrival) }

    /** Along the way: leaving the boarding station and the user's stop being next. */
    var notifyJourney: Boolean by observed(defaults.bool(Keys.notifyJourney, false)) { _, new -> setting(new, Keys.notifyJourney) }

    /** An alarm before the user's stop on overnight trains (see `WakeAlarmCenter`). */
    var wakeAlarm: Boolean by observed(defaults.bool(Keys.wakeAlarm, false)) { _, new -> setting(new, Keys.wakeAlarm) }

    /** Alerts about friends' trains, unless a friend has their own setting. */
    var friendAlertDefault: FriendAlertLevel by observed(
        defaults.string(Keys.friendAlertDefault)?.let { FriendAlertLevel.fromRawValue(it) } ?: FriendAlertLevel.arrived,
    ) { _, new ->
        defaults.set(new.rawValue, Keys.friendAlertDefault)
        settingsChanged()
    }

    /** Per friend row (share code, or a train added for a friend): their own alert level. */
    var friendAlertLevels: Map<String, FriendAlertLevel> by observed(
        defaults.data(alertLevelsSerializer, Keys.friendAlertLevels) ?: emptyMap(),
    ) { _, new ->
        defaults.setData(new, alertLevelsSerializer, Keys.friendAlertLevels)
        settingsChanged()
    }
        private set

    /** Friends this phone's trains and Passport are hidden from. */
    var hiddenFriends: Set<String> by observed(defaults.stringArray(Keys.hiddenFriends).orEmpty().toSet()) { _, new ->
        defaults.setStringArray(new, Keys.hiddenFriends)
    }
        private set

    /** Friends who added this phone's code (so sharing goes both ways). */
    var followerCodes: Set<String> by observed(defaults.stringArray(Keys.followerCodes).orEmpty().toSet()) { _, new ->
        defaults.setStringArray(new, Keys.followerCodes)
    }
        private set

    /**
     * Who can open this phone's Passport, and which parts friends see.
     * Kept on this phone; the share sends only what it allows.
     */
    var passportSharing: PassportSharing by observed(
        defaults.data(PassportSharing.serializer(), Keys.passportSharing) ?: PassportSharing.standard,
    ) { old, new ->
        if (new != old) {
            defaults.setData(new, PassportSharing.serializer(), Keys.passportSharing)
            scope.launch { syncShare() }
        }
    }

    // MARK: What the screens read

    var trips: List<Trip> by mutableStateOf(emptyList())
        private set
    var friends: List<FriendTrip> by mutableStateOf(emptyList())
        private set
    var status: ServerStatus by mutableStateOf(ServerStatus.notChecked)
        private set
    var isLoading: Boolean by mutableStateOf(false)
        private set

    /** False until the first attempt to load has finished. */
    var hasLoaded: Boolean by mutableStateOf(false)
        private set
    private var history: List<PastTrip> by mutableStateOf(defaults.data(ListSerializer(PastTrip.serializer()), Keys.history) ?: emptyList())
    private var ownAlerts: List<AppAlert> by mutableStateOf(defaults.data(ListSerializer(AppAlert.serializer()), Keys.alerts) ?: emptyList())

    val initials: String get() = Format.initials(userName)

    /** Finished journeys for the Passport. */
    val pastTrips: List<PastTrip> get() = history

    /**
     * Every train in My Trains, including ones whose data has not loaded, so
     * `trips` missing one does not mean it was removed.
     */
    val savedTripIDs: Set<String> get() = saved.map { it.id }.toSet()

    /**
     * True while some train in My Trains has nothing to show yet: before its
     * first load, or after its request failed with no earlier reading to
     * fall back on. `trips` is then shorter than My Trains, and must not be
     * taken as the whole list (by the share, push registration or widget).
     */
    val tripsIncomplete: Boolean
        get() = saved.any { fetched[it.id] == null && it.id !in unfetchable }

    val alerts: List<AppAlert> get() = ownAlerts

    /** True when the last attempt to reach the server failed. */
    val isOffline: Boolean get() = status is ServerStatus.offline

    /**
     * Set while some of the trains shown could not be refreshed (offline, or
     * the server is up but train requests fail): when the oldest one shown was fetched.
     */
    var staleSince: Instant? by mutableStateOf(null)
        private set

    /**
     * Set when the server answered but some train requests failed, even when
     * nothing was loaded before (so there is no `staleSince`).
     */
    var refreshFailed: Boolean by mutableStateOf(false)
        private set

    // MARK: Private state

    private var saved: MutableList<SavedTrip> = (defaults.data(ListSerializer(SavedTrip.serializer()), Keys.saved) ?: emptyList()).toMutableList()
    private var shareCodes: MutableList<String> = defaults.stringArray(Keys.shares).orEmpty().toMutableList()

    /** Friend codes whose share already knows this phone added it, so their phone adds this one back. */
    private var toldFriends: MutableSet<String> = defaults.stringArray(Keys.toldFriends).orEmpty().toMutableSet()

    /** Friends removed here; they are not added back when they appear among the followers. */
    private var removedFriends: MutableSet<String> = defaults.stringArray(Keys.removedFriends).orEmpty().toMutableSet()

    /** Per saved train: the last arrival delay a live reading showed, in minutes. */
    private var seenDelays: MutableMap<String, Int> = defaults.intDictionary(Keys.seenDelays).orEmpty().toMutableMap()

    /**
     * Set once the user has shared their trains; kept in step with My Trains.
     * Lives in the "secure" store (iOS: the Keychain).
     */
    var myShare: MyShare? by observed(keychain.value(MyShare.serializer(), Keys.myShare)) { _, new ->
        keychain.setValue(new, MyShare.serializer(), Keys.myShare)
        scheduleSync()
    }
        private set

    /** Set while signed in with Apple; everything above then syncs to the account. */
    var session: AccountSession? by observed(keychain.value(AccountSession.serializer(), Keys.session)) { _, new ->
        keychain.setValue(new, AccountSession.serializer(), Keys.session)
    }
        private set


    /** Said once on Profile after the account was signed out from elsewhere. */
    var accountNotice: String? by mutableStateOf(null)

    /** When this phone and the account last agreed. */
    var lastSynced: Instant? by observed(defaults.date(Keys.lastSynced)) { _, new -> defaults.setDate(new, Keys.lastSynced) }
        private set

    private var syncTask: Job? = null
    private var pushing = false
    private var applyingRemote = false
    private var lastPull: Instant = distantPast

    var friendTrains: List<FriendTrain> by mutableStateOf(defaults.data(ListSerializer(FriendTrain.serializer()), Keys.friendTrains) ?: emptyList())
        private set

    private data class Fetched(val train: TrainDTO, val pnr: PNRDTO?)
    private data class Shown(val trip: SharedTripDTO, val train: TrainDTO)
    private data class FriendData(val share: ShareDTO, val shown: Shown?)

    private val fetched = mutableMapOf<String, Fetched>()

    /** Per share code: the share and the train chosen to show (null when none is coming up). */
    private val friendData = mutableMapOf<String, FriendData>()
    private val friendTrainData = mutableMapOf<String, TrainDTO>()

    /** When each reading above was fetched, keyed like the three maps. */
    private val fetchedAt = mutableMapOf<String, Instant>()

    /** Train requests that failed during the current load. */
    private var failedFetches = 0

    /**
     * Saved trains the server says never leave on their date. They can't be
     * shown, and asking again won't help, so they don't hold anything up.
     */
    private val unfetchable = mutableSetOf<String>()
    private var syncingShare = false
    private var lastFetch: Instant = distantPast
    private var lastAttempt: Instant = distantPast
    private var refreshAgain = false

    init {
        // 24 or 12-hour times, km or miles, before any row is built.
        UnitsSettings.setUp(app).apply()
        restoreReadings()
        rebuild()
    }

    // MARK: Listeners (the iOS app's direct calls into its service singletons)

    fun addListener(listener: StoreListener) {
        listeners.addIfAbsent(listener)
    }

    fun removeListener(listener: StoreListener) {
        listeners.remove(listener)
    }

    private fun setting(value: Boolean, key: String) {
        defaults.set(value, key)
        settingsChanged()
    }

    /** iOS: `AppServices.observe` re-ran when an alert switch, the wake alarm or a friend alert level changed. */
    private fun settingsChanged() {
        for (listener in listeners) listener.settingsChanged(this)
    }

    /** Called by [UnitsSettings.update]. iOS: `WidgetCenter.shared.reloadAllTimelines()`. */
    internal fun unitsChanged() {
        for (listener in listeners) listener.unitsChanged(this)
    }

    /**
     * Builds every row again from the data already loaded, for example after
     * Units and Time changed.
     */
    fun reformat() {
        rebuild()
    }

    // MARK: Readings on disk

    /** Shows the last readings until fresh ones arrive. */
    private fun restoreReadings() {
        val readings = runCatching {
            TrainyJson.decodeFromString(Readings.serializer(), readingsFile.readText())
        }.getOrNull() ?: return
        for (item in readings.saved) {
            if (saved.any { it.id == item.id }) fetched[item.id] = Fetched(item.train, item.pnr)
        }
        for (item in readings.friends) {
            if (item.code !in shareCodes) continue
            val shown = if (item.trip != null && item.train != null) Shown(item.trip, item.train) else null
            friendData[item.code] = FriendData(item.share, shown)
        }
        for (item in friendTrains) {
            readings.friendTrains[item.id]?.let { friendTrainData[item.id] = it }
        }
        val written = readingsFile.lastModified().takeIf { it > 0 }?.let { Instant.ofEpochMilli(it) }
        for (key in readingKeys) {
            (readings.fetchedAt?.get(key) ?: written)?.let { fetchedAt[key] = it }
        }
        // Old until the first load says otherwise.
        staleSince = oldestReading()
    }

    /** Keys of everything that can show a reading right now. */
    private val readingKeys: List<String>
        get() = saved.map { it.id } + shareCodes + friendTrains.map { it.id }

    private fun oldestReading(): Instant? = readingKeys.mapNotNull { fetchedAt[it] }.minOrNull()

    private fun saveReadings() {
        val readings = Readings(
            saved = saved.mapNotNull { item -> fetched[item.id]?.let { Readings.Saved(item.id, it.train, it.pnr) } },
            friends = shareCodes.mapNotNull { code ->
                friendData[code]?.let { Readings.Friend(code, it.share, it.shown?.trip, it.shown?.train) }
            },
            friendTrains = friendTrainData.filterKeys { id -> friendTrains.any { it.id == id } },
            fetchedAt = readingKeys.mapNotNull { key -> fetchedAt[key]?.let { key to it } }.toMap(),
        )
        val file = readingsFile
        scope.launch(disk) {
            runCatching {
                val temp = File(file.parentFile, file.name + ".tmp")
                temp.writeText(TrainyJson.encodeToString(Readings.serializer(), readings))
                if (!temp.renameTo(file)) {
                    file.delete()
                    temp.renameTo(file)
                }
            }
        }
    }

    private fun <T> write(value: T, serializer: kotlinx.serialization.KSerializer<T>, key: String) {
        defaults.setData(value, serializer, key)
        scheduleSync()
    }

    private fun writeSaved() = write(saved.toList(), ListSerializer(SavedTrip.serializer()), Keys.saved)
    private fun writeFriendTrains() = write(friendTrains, ListSerializer(FriendTrain.serializer()), Keys.friendTrains)
    private fun writeHistory() = write(history, ListSerializer(PastTrip.serializer()), Keys.history)
    private fun writeAlerts() = write(ownAlerts, ListSerializer(AppAlert.serializer()), Keys.alerts)

    private fun saveShareCodes() {
        defaults.setStringArray(shareCodes, Keys.shares)
        scheduleSync()
    }

    private fun api(timeout: TimeInterval = 12.0): TrainyAPI = TrainyAPI(URI(AppConfig.server), timeout = timeout)

    // MARK: Loading

    /** Checks the server and reloads every saved train and friend. */
    suspend fun refresh(): Unit = onMain {
        // A refresh asked for while one is running (for example when the app
        // comes back to the foreground) runs right after it instead of being lost.
        if (isLoading) {
            refreshAgain = true
            return@onMain
        }
        isLoading = true
        try {
            do {
                refreshAgain = false
                load()
            } while (refreshAgain)
        } finally {
            isLoading = false
        }
        hasLoaded = true
        // iOS: AppServices.observe re-ran on hasLoaded / refreshFailed.
        for (listener in listeners) listener.loadFinished(this)
    }

    private suspend fun load() {
        lastAttempt = Instant.now()
        val api = api()
        if (status !is ServerStatus.online) status = ServerStatus.checking

        try {
            val health = api(timeout = 6.0).health()
            status = ServerStatus.online(provider = health.provider, used = health.budget?.used, limit = health.budget?.limit)
            // Swift: `await checkAppleSignIn()` asks Apple once a launch whether the
            // sign-in was revoked (ASAuthorizationAppleIDProvider.getCredentialState).
            // Android has no such call; a revoked sign-in shows up as a 401 from
            // the server instead, which signs out in pushSync/pullSync.
            // Changes made on another phone, at most every few minutes.
            if (session != null && Instant.now().timeIntervalSince(lastPull) > 300) pullSync()
            readAccountOnce()
            failedFetches = 0
            loadTrips(api)
            linkFriends(api)
            loadFriends(api)
            loadFriendTrains(api)
            lastFetch = Instant.now()
            // The server answered but some trains did not: keep their old
            // readings and say how old, instead of passing them off as current.
            refreshFailed = failedFetches > 0
            staleSince = if (refreshFailed) oldestReading() else null
            rebuild()
            saveReadings()
            syncShare()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            status = ServerStatus.offline((e as? APIError)?.message ?: tr("Trainy can't be reached right now."))
            staleSince = oldestReading()
        }
        // Offline, this still shows whatever was loaded before.
        rebuild()
    }

    /** Called every half minute: keeps countdowns current and refetches when a train is moving. */
    suspend fun tick(): Unit = onMain {
        if (isOffline || refreshFailed || staleSince != null) {
            // Try again about once a minute.
            if (Instant.now().timeIntervalSince(lastAttempt) > 55) refresh()
            return@onMain
        }
        rebuild()
        val moving = trips.any { it.isLive }
        if (Instant.now().timeIntervalSince(lastFetch) > (if (moving) 90.0 else 600.0)) refresh()
    }

    private suspend fun loadTrips(api: TrainyAPI) {
        // Work from a copy: trains can be added or removed while this waits
        // on the network, so positions in `saved` cannot be trusted afterwards.
        for (item in saved.toList()) {
            var pnr = fetched[item.id]?.pnr
            val number = item.pnr
            if (number != null) attempt { api.pnr(number) }?.let { pnr = it }
            val result = fetchTrain(api, number = item.trainNumber, date = item.date)
            val index = saved.indexOfFirst { it.id == item.id }
            if (index < 0) continue
            val train = result.train
            if (train == null) {
                // Trains that will never load don't hold up the share, push or widget.
                when (result) {
                    TrainFetch.notRunning, TrainFetch.notFound -> unfetchable.add(item.id)
                    else -> {}
                }
                continue
            }
            unfetchable.remove(item.id)
            if (train.date != item.date) {
                // The server knows this run under another start date; follow it.
                fetched.remove(item.id)
                fetchedAt.remove(item.id)
                val other = saved.indexOfFirst { it.trainNumber == item.trainNumber && it.date == train.date }
                if (other >= 0) {
                    // Already saved under that date: keep one, and whichever booking there is.
                    if (saved[other].pnr == null && number != null) {
                        saved[other] = saved[other].copy(pnr = number)
                        pnr?.let { fetched[saved[other].id] = Fetched(train, it) }
                    }
                    saved.removeAt(index)
                    continue
                }
                saved[index] = saved[index].copy(date = train.date)
            }
            fetched[saved[index].id] = Fetched(train, pnr)
            fetchedAt[saved[index].id] = Instant.now()
        }
        writeSaved()
    }

    /** What asking for one run of a train came to. */
    private sealed interface TrainFetch {
        data class found(val value: TrainDTO) : TrainFetch

        /** The train doesn't leave on that date; asking again won't help. */
        data object notRunning : TrainFetch

        /**
         * The server doesn't know this train or date (a renumbered train,
         * a date it no longer serves); asking again won't help either.
         */
        data object notFound : TrainFetch
        data object failed : TrainFetch

        val train: TrainDTO? get() = (this as? found)?.value
    }

    /**
     * The run starting on `date`. A saved date is never moved to another
     * run: a train the server can't find under it is a failed refresh, and
     * one that doesn't leave that day is `notRunning`. With `from`, `date` is
     * the day the train leaves that station (a booking's boarding date) and
     * the server finds the run's start date from the timetable. Only with
     * `anyRun` does a miss fall back to the run that is on its way now, or
     * the next one.
     */
    private suspend fun fetchTrain(api: TrainyAPI, number: String, date: String, from: String? = null, anyRun: Boolean = false): TrainFetch {
        val train: TrainDTO? = try {
            api.train(number = number, date = date, from = from)
        } catch (e: CancellationException) {
            throw e
        } catch (e: APIError) {
            val kind = e.kind
            if (anyRun && (kind == APIError.Kind.notFound || kind == APIError.Kind.badRequest || kind == APIError.Kind.notRunning)) {
                attempt { api.train(number = number) }
            } else if (kind == APIError.Kind.notRunning) {
                // A date the train never leaves on: retrying won't help, so it is not a failed refresh.
                return TrainFetch.notRunning
            } else if (kind == APIError.Kind.notFound || kind == APIError.Kind.badRequest) {
                // Not a network problem either, so it mustn't hold up syncing forever.
                return TrainFetch.notFound
            } else {
                null
            }
        } catch (e: Exception) {
            null
        }
        if (train == null) {
            failedFetches += 1
            return TrainFetch.failed
        }
        return TrainFetch.found(train)
    }

    /**
     * Friendship goes both ways. Tells every friend's share that this phone
     * added it (friends added before this existed included), then adds
     * everyone who added this phone's code, except friends removed here.
     */
    private suspend fun linkFriends(api: TrainyAPI) {
        if (!isSignedIn) return
        for (code in shareCodes.toList()) {
            if (code !in toldFriends) tellFriend(code, api)
        }
        val share = myShare ?: return
        val followers = attempt { api.followers(code = share.code, key = share.key) } ?: return
        if (followers.toSet() != followerCodes) followerCodes = followers.toSet()
        // Another phone on the account may have hidden or shown someone.
        val hidden = attempt { api.hidden(share.code, share.key) }
        if (hidden != null && hidden.toSet() != hiddenFriends) hiddenFriends = hidden.toSet()
        var added = false
        for (code in followers) {
            if (code !in shareCodes && code !in removedFriends && code != share.code) {
                shareCodes.add(code)
                // They added this phone's code, so their share already knows.
                toldFriends.add(code)
                added = true
            }
        }
        if (added) saveShareCodes()
        saveFriendLinks()
    }

    /**
     * Lets `code`'s owner know this phone added them, creating this phone's
     * own code first when there is none yet. Best effort: tried again on the
     * next refresh until it works.
     */
    private suspend fun tellFriend(code: String, api: TrainyAPI) {
        if (myShare == null) attempt { myShareCode() }
        val share = myShare ?: return
        attempt {
            api.follow(code = share.code, key = share.key, friend = code)
            toldFriends.add(code)
            saveFriendLinks()
        }
    }

    private fun saveFriendLinks() {
        defaults.setStringArray(toldFriends, Keys.toldFriends)
        defaults.setStringArray(removedFriends, Keys.removedFriends)
    }

    private suspend fun loadFriends(api: TrainyAPI) {
        for (code in shareCodes.toList()) {
            if (code !in shareCodes) continue
            try {
                val share = api.share(code, myShare?.code, myShare?.key)
                val failed = failedFetches
                val shown = shownTrip(share, api)
                if (failedFetches == failed) {
                    friendData[code] = FriendData(share, shown)
                    fetchedAt[code] = Instant.now()
                } else {
                    // A train request failed: keep the last train shown rather than dropping it.
                    friendData[code] = FriendData(share, shown ?: friendData[code]?.shown)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: APIError) {
                if (e.kind == APIError.Kind.notFound) {
                    // The friend stopped sharing, or hasn't used Trainy for weeks.
                    friendData.remove(code)
                    shareCodes.removeAll { it == code }
                } else {
                    failedFetches += 1
                }
            } catch (e: Exception) {
                failedFetches += 1
            }
        }
        saveShareCodes()
    }

    /**
     * The friend's train worth showing: one on its way now, else the next
     * one, else the one that most recently arrived.
     */
    private suspend fun shownTrip(share: ShareDTO, api: TrainyAPI): Shown? {
        val now = Instant.now()
        val choice = TripBuilder.tripsToTry(share.trips, today = IST.isoDay(now))
        var arrived: Shown? = null
        for (trip in choice.recent) {
            val train = fetchTrain(api, number = trip.trainNumber, date = trip.date).train ?: continue
            // Their part of the route: a friend who got off mid-way has arrived while the train runs on.
            if (!TripBuilder.trip(train, trip.fromCode, trip.toCode, null, now).hasArrived) return Shown(trip, train)
            if (arrived == null) arrived = Shown(trip, train)
        }
        val next = choice.next
        if (next != null) {
            val train = fetchTrain(api, number = next.trainNumber, date = next.date).train
            if (train != null) return Shown(next, train)
        }
        return arrived
    }

    private suspend fun loadFriendTrains(api: TrainyAPI) {
        for (item in friendTrains) {
            val train = fetchTrain(api, number = item.trainNumber, date = item.date).train ?: continue
            friendTrainData[item.id] = train
            fetchedAt[item.id] = Instant.now()
        }
    }

    /** Recomputes everything time-dependent from the data already fetched. */
    private fun rebuild() {
        val now = Instant.now()
        val previous = trips.reversed().associateBy { it.id }
        val built = mutableListOf<Pair<Trip, Instant>>()

        for (item in saved.toList()) {
            val data = fetched[item.id] ?: continue
            val trip = TripBuilder.trip(train = data.train, pnr = data.pnr, now = now)
            // Once a run is over the provider may answer with the bare
            // timetable (no live part, every delay 0), so remember the last
            // delay a live reading showed for the Passport.
            val delay = TripBuilder.arrivalDelay(train = data.train, toCode = trip.toCode)
            if (delay != null && seenDelays[item.id] != delay) {
                seenDelays[item.id] = delay
                defaults.setIntDictionary(seenDelays, Keys.seenDelays)
            }
            val ends = TripBuilder.ends(data.train, trip.fromCode, trip.toCode)
            if (belongsInPassport(trip, train = data.train, now = now)) {
                archive(TripBuilder.pastTrip(train = data.train, pnr = data.pnr, now = now, seenDelay = seenDelays[item.id]), savedID = item.id)
                forgetSeenDelay(item.id)
                continue
            }
            previous[trip.id]?.let { noteChanges(from = it, to = trip, now = now) }
            built.add(trip to (ends.origin?.scheduledDeparture ?: ends.origin?.scheduledArrival ?: distantFuture))
        }

        fun rank(trip: Trip): Int = if (trip.isLive) 0 else if (trip.hasArrived) 2 else 1
        trips = built
            .sortedWith(compareBy<Pair<Trip, Instant>>({ rank(it.first) }, { it.second }))
            .map { it.first }
        val today = IST.isoDay(now)
        val shared: List<FriendTrip> = shareCodes.mapNotNull { code ->
            val data = friendData[code] ?: return@mapNotNull null
            val shown = data.shown ?: return@mapNotNull TripBuilder.idleFriend(data.share)
            val more = data.share.trips.count { it != shown.trip && it.date >= today }
            TripBuilder.friend(share = data.share, trip = shown.trip, train = shown.train, now = now, moreTrips = more)
        }
        // Trains added for a friend drop off a day after they arrive.
        val finished = mutableListOf<String>()
        val added: List<FriendTrip> = friendTrains.mapNotNull { item ->
            val train = friendTrainData[item.id] ?: return@mapNotNull null
            val last = TripBuilder.ends(train, item.fromCode, item.toCode).dest
            val end = last?.expectedArrival ?: last?.scheduledArrival ?: last?.expectedDeparture ?: last?.scheduledDeparture
            if (end != null && now.timeIntervalSince(end) > 24 * 3600) {
                finished.add(item.id)
                return@mapNotNull null
            }
            TripBuilder.friend(id = item.rowID, name = item.name, fromCode = item.fromCode, toCode = item.toCode, train = train, now = now)
                .copy(addedByMe = true)
        }
        if (finished.isNotEmpty()) {
            friendTrains = friendTrains.filter { it.id !in finished }
            writeFriendTrains()
        }
        friends = shared + added
        // iOS: AppServices.observe re-ran on `store.trips` / `store.friends` and called
        // PushCenter.storeChanged(), LiveActivityCenter.storeChanged(store),
        // WidgetBridge.storeChanged(store), WakeAlarmCenter.storeChanged(store),
        // CalendarSync.storeChanged(store).
        for (listener in listeners) listener.tripsChanged(this)
    }

    private fun archive(record: PastTrip, savedID: String) {
        if (history.none { it.id == record.id }) {
            history = listOf(record) + history
            writeHistory()
        }
        saved.removeAll { it.id == savedID }
        fetched.remove(savedID)
        writeSaved()
    }

    private fun noteChanges(from: Trip, to: Trip, now: Instant) {
        val old = from
        val new = to
        val found = mutableListOf<AppAlert>()
        if (notifyPlatform) {
            if (new.isLive && old.arrPlatform != new.arrPlatform && old.arrPlatform != "–" && new.arrPlatform != "–") {
                found.add(AppAlert(title = tr("Platform changed"), body = tr("%@ now arrives at %@ on Platform %@, not Platform %@.", new.name, new.toStation, new.arrPlatform, old.arrPlatform), date = now))
            }
            if (!new.isLive && !new.hasArrived && old.depPlatform != new.depPlatform && old.depPlatform != "–" && new.depPlatform != "–") {
                found.add(AppAlert(title = tr("Platform changed"), body = tr("%@ now leaves %@ from Platform %@, not Platform %@.", new.name, new.fromStation, new.depPlatform, old.depPlatform), date = now))
            }
        }
        if (notifyDelays) {
            // One alert when the train becomes late (or later by a whole
            // level), not one for every minute the delay changes.
            val cancelled = new.statusValue == tr("Cancelled")
            if (cancelled && old.statusValue != tr("Cancelled")) {
                found.add(AppAlert(title = tr("Train cancelled"), body = tr("%@ %@ is cancelled.", new.number, new.name), date = now))
            } else if (!cancelled && new.isLive && old.statusKind != new.statusKind && (new.statusKind == StatusKind.warn || new.statusKind == StatusKind.bad)) {
                found.add(AppAlert(title = tr("Running late"), body = "${new.number} ${new.name}: ${new.statusValue}.", date = now))
            }
        }
        if (notifyChart) {
            if (!old.chartPrepared && new.chartPrepared) {
                val body = new.seat?.let { tr("%@ %@. Coach %@, Berth %@.", new.number, new.name, it.coach, it.berth) } ?: "${new.number} ${new.name}."
                found.add(AppAlert(title = tr("Chart prepared"), body = body, date = now))
            } else if (old.statusLabel == tr("Waitlist") && old.statusValue != new.statusValue && !new.isLive) {
                found.add(AppAlert(title = tr("Waitlist moved"), body = "${new.number} ${new.name}: ${old.statusValue} → ${new.statusValue}.", date = now))
            }
        }
        if (notifyArrival && !old.hasArrived && new.hasArrived) {
            found.add(AppAlert(title = tr("Arrived"), body = tr("%@ has reached %@.", new.name, new.toStation), date = now))
        }
        if (found.isEmpty()) return
        ownAlerts = (found + ownAlerts).take(40)
        writeAlerts()
    }

    // MARK: Adding and removing trains

    /** Looks a booking up by PNR without adding it yet. */
    suspend fun find(pnr: String): PendingTrip = onMain {
        val digits = pnr.filter { it.isNumber }
        if (digits.length != 10) throw APIError(APIError.Kind.badRequest, tr("A PNR has 10 digits."))
        val api = api()
        val booking = api.pnr(digits)
        // The booking's date is the day of boarding, which is after the run's
        // start date for a station reached on day 2 or later.
        val boarding = (booking.boarding ?: booking.from).code
        val train = fetchTrain(api, number = booking.trainNumber, date = booking.date, from = boarding, anyRun = true).train
            ?: throw APIError(APIError.Kind.upstreamUnavailable, tr("The booking was found, but the train's schedule could not be loaded. Try again."))
        PendingTrip(
            trip = TripBuilder.trip(train = train, pnr = booking, now = Instant.now()),
            saved = SavedTrip(trainNumber = train.number, date = train.date, pnr = digits),
            train = train,
            pnr = booking,
        )
    }

    /**
     * Looks a train up by number without adding it yet. `date` is the day
     * the train starts its journey; without one it is the run that is on the
     * way now, or else the next one.
     */
    suspend fun find(train: String, date: Instant?): PendingTrip = onMain {
        val digits = train.filter { it.isNumber }
        if (digits.length != 5) throw APIError(APIError.Kind.badRequest, tr("A train number has 5 digits."))
        val found = api().train(number = digits, date = date?.let { IST.isoDay(it) })
        PendingTrip(
            trip = TripBuilder.trip(train = found, pnr = null, now = Instant.now()),
            saved = SavedTrip(trainNumber = found.number, date = found.date, pnr = null),
            train = found,
            pnr = null,
        )
    }

    /** The last data loaded for a saved train (for the live update and widget). */
    fun train(tripID: String): TrainDTO? = fetched[tripID]?.train

    /**
     * True when the train is in My Trains and, for a booking, already has this
     * PNR. A PNR found for a train followed without one is still added.
     */
    fun isFollowing(pending: PendingTrip): Boolean {
        if (trips.none { it.id == pending.trip.id }) return false
        val pnr = pending.saved.pnr ?: return true
        return saved.any { it.id == pending.saved.id && it.pnr == pnr }
    }

    /** True when adding `pending` puts its booking on a train already in My Trains. */
    fun addsBooking(pending: PendingTrip): Boolean =
        pending.saved.pnr != null && !isFollowing(pending) && trips.any { it.id == pending.trip.id }

    /** True when adding `pending` puts it in the Passport rather than My Trains (an old booking). */
    fun goesToPassport(pending: PendingTrip): Boolean {
        val train = pending.train ?: return false
        return belongsInPassport(pending.trip, train = train, now = Instant.now())
    }

    fun add(pending: PendingTrip) {
        val train = pending.train ?: return
        saved.removeAll { it.id == pending.saved.id }
        saved.add(pending.saved)
        fetched[pending.saved.id] = Fetched(train, pending.pnr)
        fetchedAt[pending.saved.id] = Instant.now()
        writeSaved()
        rebuild()
        saveReadings()
        scope.launch { syncShare() }
    }

    private fun forgetSeenDelay(id: String) {
        if (seenDelays.remove(id) == null) return
        defaults.setIntDictionary(seenDelays, Keys.seenDelays)
    }

    fun remove(tripID: String) {
        forgetSeenDelay(tripID)
        saved.removeAll { it.id == tripID }
        fetched.remove(tripID)
        writeSaved()
        rebuild()
        scope.launch { syncShare() }
    }

    // MARK: Screens that load their own list

    suspend fun board(station: String, arrivals: Boolean): Loaded<List<BoardRow>> = onMain {
        try {
            val rows = TripBuilder.board(api().board(station = station, arrivals = arrivals), arrivals = arrivals)
            Loaded(value = rows, message = if (rows.isEmpty()) tr("No trains in the next 4 hours.") else null)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Loaded(value = emptyList(), message = describe(e))
        }
    }

    suspend fun trainsBetween(from: String, to: String, date: Instant): Loaded<List<TrainResult>> = onMain {
        try {
            val list = TripBuilder.results(api().trainsBetween(from = from, to = to, date = IST.isoDay(date)))
            Loaded(value = list, message = if (list.isEmpty()) tr("No direct trains found for that day.") else null)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Loaded(value = emptyList(), message = describe(e))
        }
    }

    suspend fun punctuality(number: String): Loaded<Punctuality?> = onMain {
        try {
            Loaded<Punctuality?>(value = TripBuilder.punctuality(api().punctuality(number = number)))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Loaded<Punctuality?>(value = null, message = describe(e))
        }
    }

    suspend fun searchStations(text: String): List<StationRef> = onMain {
        val local = SampleData.searchStations(text)
        if (text.trimmingWhitespaces().characters().size < 2) return@onMain local
        val found = attempt { api().searchStations(text = text) }
        if (found.isNullOrEmpty()) local else found.map { StationRef(code = it.code, name = it.name) }
    }

    suspend fun searchTrains(text: String): List<TrainRef> = onMain {
        val local = SampleData.searchTrains(text)
        if (text.trimmingWhitespaces().characters().size < 2) return@onMain local
        val found = attempt { api().searchTrains(text = text) }
        if (found.isNullOrEmpty()) local else found.map { TrainRef(number = it.number, name = it.name) }
    }

    // MARK: Friends

    /** True when trips can be shared and friends added (needs the server). */
    val canShare: Boolean get() = !isOffline

    /** Follows a friend's trip from the 6-letter code they sent. Returns their name. */
    suspend fun addFriend(code: String): String = onMain {
        if (!isSignedIn) throw APIError(APIError.Kind.unauthorized, tr("Sign in with Apple to add friends."))
        val clean = code.trim().uppercase()
        if (clean.characters().size != 6) throw APIError(APIError.Kind.badRequest, tr("A share code has 6 characters."))
        if (clean == myShare?.code) throw APIError(APIError.Kind.badRequest, tr("That's your own code. Send it to a friend instead."))
        val api = api()
        val share = api.share(clean, myShare?.code, myShare?.key)
        friendData[clean] = FriendData(share, shownTrip(share, api))
        fetchedAt[clean] = Instant.now()
        if (clean !in shareCodes) shareCodes.add(clean)
        removedFriends.remove(clean)
        saveShareCodes()
        rebuild()
        saveReadings()
        // Their phone adds this one back, so the two of you are friends.
        tellFriend(clean, api)
        share.name
    }

    /** Stops following a friend's code, or forgets a train added for a friend. */
    fun removeFriend(id: String) {
        if (id in shareCodes) {
            // Don't add them back from the followers, take this phone off
            // their list, and take them off this share's list on the server,
            // so another phone on the same account doesn't add them back either.
            removedFriends.add(id)
            toldFriends.remove(id)
            saveFriendLinks()
            val share = myShare
            if (share != null) {
                scope.launch {
                    val api = api()
                    attempt { api.unfollow(code = share.code, key = share.key, friend = id) }
                    attempt { api.removeFollower(code = share.code, key = share.key, follower = id) }
                }
            }
        }
        shareCodes.removeAll { it == id }
        friendData.remove(id)
        if (id in friendAlertLevels) friendAlertLevels = friendAlertLevels - id
        saveShareCodes()
        val item = friendTrains.firstOrNull { it.rowID == id }
        if (item != null) {
            friendTrains = friendTrains.filter { it.id != item.id }
            friendTrainData.remove(item.id)
            writeFriendTrains()
        }
        rebuild()
    }

    /**
     * Follows a train for a friend who doesn't share their own. Shows on the
     * Friends tab under their name; nobody else sees it. False when it was
     * not saved (signed out, for example after the session expired).
     */
    fun addForFriend(pending: PendingTrip, name: String): Boolean {
        val train = pending.train
        if (!isSignedIn || train == null) return false
        val item = FriendTrain(
            name = name.trim().prefix(utf16 = 40),
            trainNumber = pending.saved.trainNumber,
            date = pending.saved.date,
            fromCode = pending.trip.fromCode,
            toCode = pending.trip.toCode,
        )
        friendTrains = friendTrains.filterNot { it.trainNumber == item.trainNumber && it.date == item.date && it.name == item.name } + item
        friendTrainData[item.id] = train
        fetchedAt[item.id] = Instant.now()
        writeFriendTrains()
        rebuild()
        saveReadings()
        return true
    }

    /**
     * What friends who follow this phone's code see: every train in My Trains
     * that hasn't arrived yet.
     */
    private val shareRequest: ShareRequest
        get() {
            val shared = trips.filter { !it.hasArrived }.take(20).map {
                SharedTripDTO(trainNumber = it.number, date = it.journeyDate, fromCode = it.fromCode, toCode = it.toCode)
            }
            // Only what Passport Sharing allows; with Only me, the server's copy is removed.
            val passport = passportSharing.applied(Passport.summary(history))
            return ShareRequest(
                name = userName.trim().prefix(utf16 = 40),
                trips = shared,
                passport = passport,
                removesPassport = passport == null,
            )
        }

    // MARK: Friends' Passports, hiding and alerts

    /** A friend's Passport as their share last showed it to this phone. */
    fun friendPassport(code: String): SharePassportDTO? = friendData[code]?.share?.passport

    /** This phone's own Passport in the same form, for "You vs Aarav". */
    val myPassport: SharePassportDTO get() = Passport.summary(history)

    /** True when `code` also added this phone's code. */
    fun sharesBothWays(code: String): Boolean = code in followerCodes

    /** Friends followed with a code, one per code. */
    val friendsWithCodes: List<FriendTrip>
        get() {
            val seen = mutableSetOf<String>()
            return friends.filter { friend -> friend.shareCode?.let { seen.add(it) } ?: false }
        }

    /**
     * "Friends this year" on the Passport tab: everyone's distance this
     * year, this phone included. Empty until a friend's Passport has come in.
     */
    val leaderboard: List<LeaderboardEntry>
        get() {
            val year = IST.year(Instant.now())
            return PassportLeaderboard.rows(
                me = myPassport.period(year),
                friends = friendsWithCodes.mapNotNull { friend ->
                    friend.shareCode?.let { PassportLeaderboard.Friend(id = it, name = friend.name, passport = friendPassport(it)) }
                },
                year = year,
            )
        }

    /** Hides (or shows again) this phone's trains and Passport from one friend. */
    suspend fun setHidden(hidden: Boolean, friend: String): Unit = onMain {
        if (myShare == null) myShareCode()
        val share = myShare ?: return@onMain
        if (hidden) {
            api().hide(share.code, share.key, friend)
            hiddenFriends = hiddenFriends + friend
        } else {
            api().unhide(share.code, share.key, friend)
            hiddenFriends = hiddenFriends - friend
        }
    }

    /** A friend's own alert level, or null when they follow the default. (Swift `ownAlertLevel(for:)`.) */
    fun ownAlertLevel(id: String): FriendAlertLevel? = friendAlertLevels[id]

    /** What alerts this phone gets about one friend's trains. (Swift `alertLevel(for:)`.) */
    fun alertLevel(id: String): FriendAlertLevel {
        return friendAlertLevels[id] ?: friendAlertDefault
    }

    /** (Swift `setAlertLevel(_:for:)`.) */
    fun setAlertLevel(level: FriendAlertLevel?, id: String) {
        friendAlertLevels = if (level == null) friendAlertLevels - id else friendAlertLevels + (id to level)
    }

    /** Friends' trains the server should send alerts about, each at its level. */
    val deviceFriendTrips: List<DeviceFriendTrip>
        get() {
            // `date` is the day the run starts, and the longest runs take about
            // four days, so a friend boarding mid-way is still on it by then.
            val earliest = IST.isoDay(Instant.now().addingTimeInterval(-4.0 * 24 * 3600))
            val list = mutableListOf<DeviceFriendTrip>()
            for (code in shareCodes) {
                val share = friendData[code]?.share ?: continue
                val level = alertLevel(code)
                if (level == FriendAlertLevel.none) continue
                for (trip in share.trips) {
                    if (trip.date < earliest) continue
                    list.add(DeviceFriendTrip(trainNumber = trip.trainNumber, date = trip.date, fromCode = trip.fromCode, toCode = trip.toCode, name = share.name, friendID = code, level = level))
                }
            }
            for (item in friendTrains) {
                if (item.date < earliest) continue
                val level = alertLevel(item.rowID)
                if (level == FriendAlertLevel.none) continue
                list.add(DeviceFriendTrip(trainNumber = item.trainNumber, date = item.date, fromCode = item.fromCode, toCode = item.toCode, name = item.name, friendID = item.rowID, level = level))
            }
            // Soonest first, so the cap drops trains far in the future, not the ones running now.
            return list.sortedBy { it.date }.take(DeviceFriendTrip.maxTrips)
        }

    /**
     * The code friends enter to follow all of this phone's trains. Created
     * the first time; after that the same code, brought up to date.
     */
    suspend fun myShareCode(): String = onMain {
        myShare?.let { existing ->
            syncShare()
            return@onMain existing.code
        }
        val request = shareRequest
        if (request.name.isEmpty()) {
            throw APIError(APIError.Kind.badRequest, tr("Add your name first, so friends know whose trains these are."))
        }
        val api = api()
        val created = api.createShare(request)
        myShare = MyShare(code = created.code, key = created.key, sent = request, sentAt = Instant.now())
        // A new code starts with no one hidden on the server; carry over who
        // this phone hides from, so a lapsed or restarted share doesn't undo it.
        for (friend in hiddenFriends) {
            if (friend != created.code) attempt { api.hide(created.code, created.key, friend) }
        }
        created.code
    }

    /**
     * Sends My Trains to the server when they changed since the last time,
     * and at least once a week so the share doesn't lapse. Not while some
     * train has no reading yet: friends would see it vanish from the share.
     */
    suspend fun syncShare(): Unit = onMain {
        val share = myShare ?: return@onMain
        if (syncingShare || isOffline || tripsIncomplete) return@onMain
        val request = shareRequest
        val weekOld = Instant.now().timeIntervalSince(share.sentAt ?: distantPast) > 7 * 24 * 3600
        if (!(request != share.sent || weekOld) || request.name.isEmpty()) return@onMain
        syncingShare = true
        try {
            api().updateShare(code = share.code, key = share.key, request = request)
            // Sharing may have been stopped (or the data erased) while this
            // waited; don't bring a deleted code back.
            if (myShare?.code != share.code) return@onMain
            myShare = share.copy(sent = request, sentAt = Instant.now())
        } catch (e: CancellationException) {
            throw e
        } catch (e: APIError) {
            // Lapsed after weeks without use. Friends need the new code.
            if (e.kind == APIError.Kind.notFound && myShare?.code == share.code) myShare = null
        } catch (_: Exception) {
        } finally {
            syncingShare = false
        }
    }

    /** Deletes this phone's share; friends stop seeing its trains. */
    suspend fun stopSharing(): Unit = onMain {
        val share = myShare ?: return@onMain
        try {
            api().deleteShare(code = share.code, key = share.key)
        } catch (e: APIError) {
            if (e.kind != APIError.Kind.notFound) throw e
        }
        myShare = null
    }

    // MARK: Account (Sign in with Apple)

    val isSignedIn: Boolean get() = session != null

    /**
     * The email Trainy replies to for support: typed on Profile, or else the
     * one shared through Sign in with Apple. `null` until the account is read.
     */
    var accountEmail: String? by mutableStateOf(null)
        private set
    private var readAccount = false

    /** Sets (or, when blank, removes) the email Trainy replies to for support. */
    suspend fun setAccountEmail(text: String): Unit = onMain {
        val session = session ?: return@onMain
        val trimmed = text.trim()
        try {
            val account = api().setEmail(trimmed.ifEmpty { null }, token = session.token)
            if (this@AppStore.session?.token != session.token) return@onMain
            accountEmail = account.email
        } catch (e: APIError) {
            when (e.kind) {
                APIError.Kind.unauthorized -> { sessionExpired(); throw e }
                APIError.Kind.badRequest -> throw APIError(APIError.Kind.badRequest, tr("That doesn't look like an email address."))
                else -> throw e
            }
        }
    }

    /** Once a launch: the account's support email, for Profile. */
    private suspend fun readAccountOnce() {
        val session = session ?: return
        if (readAccount) return
        val account = try {
            api().account(token = session.token)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return
        }
        if (this.session?.token != session.token) return
        readAccount = true
        accountEmail = account.email
    }

    /**
     * Signs in with what Apple's web flow returned, then joins this phone's
     * trains with the account's: nothing on either side is lost.
     * Swift `signIn(with: ASAuthorizationAppleIDCredential)`. The Apple user id
     * is the token's `sub`; `givenName` is the first name Apple sends (in the
     * `user` form field) on the very first sign-in only.
     */
    suspend fun signIn(identityToken: String, authorizationCode: String?, givenName: String? = null): Unit = onMain {
        val appleUserID = AppleIdentityToken.subject(identityToken)
            ?: throw APIError(APIError.Kind.unauthorized, tr("Sign in with Apple did not finish. Please try again."))
        val api = api()
        val created = api.signInWithApple(identityToken = identityToken, authorizationCode = authorizationCode)
        // The account's copy must be in hand before this phone is signed in:
        // once it is, the first sync sends this phone's lists, and on a new
        // phone those are empty. Without the copy that would wipe the backup.
        val remote = try {
            api.syncedData(token = created.token)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            attempt { api.signOut(token = created.token) }
            throw APIError(APIError.Kind.offline, tr("Signed in, but your backup could not be loaded. Check your connection and try again."))
        }
        session = AccountSession(token = created.token, accountID = created.account.id, appleUserID = appleUserID)
        accountNotice = null
        accountEmail = created.account.email
        readAccount = true
        // Apple shares the name only on the very first sign-in.
        if (userName.trimmingWhitespaces().isEmpty() && !givenName.isNullOrEmpty()) userName = givenName
        setSynced(updatedAt = null, hash = null)
        apply(SyncDataDTO.merge(local = syncData, remote = remote.data))
        lastPull = Instant.now()
        pushSync()
        refresh()
    }

    /** Signs this phone out. Its trains stay here; the account keeps its copy. */
    suspend fun signOut(): Unit = onMain {
        val session = session ?: return@onMain
        syncTask?.cancel()
        pushSync()
        attempt { api().signOut(token = session.token) }
        endSession()
    }

    /**
     * Deletes the account and everything kept with it on the server,
     * including the share code. This phone's trains stay here.
     */
    suspend fun deleteAccount(): Unit = onMain {
        val session = session ?: return@onMain
        syncTask?.cancel()
        try {
            api().deleteAccount(token = session.token)
        } catch (e: APIError) {
            if (e.kind != APIError.Kind.unauthorized) throw e
        }
        // Signed out first: the token is dead, and the changes below must not
        // try to sync with it (a 401 would say "You were signed out").
        endSession()
        if (myShare != null) {
            // The server deleted the share that was synced; make sure this one goes too.
            attempt { stopSharing() }
        }
        // iOS: `await PushCenter.shared.forgetDevice()`.
        for (listener in listeners) listener.forgetDevice(this@AppStore)
    }

    private fun endSession() {
        syncTask?.cancel()
        session = null
        accountEmail = null
        readAccount = false
        lastSynced = null
        setSynced(updatedAt = null, hash = null)
    }

    /** Called when the server no longer accepts the sign-in. */
    private fun sessionExpired() {
        endSession()
        accountNotice = tr("You were signed out. Sign in again to keep your trains backed up.")
    }

    // Swift `checkAppleSignIn()` is not ported: it asks iOS for the Apple ID
    // credential state (ASAuthorizationAppleIDProvider.getCredentialState),
    // which has no Android equivalent. See `load()`.

    /** Everything that follows the account to a new phone. */
    private val syncData: SyncDataDTO
        get() = SyncDataDTO(
            name = userName.trim().prefix(utf16 = 40),
            savedTrips = saved.map { SyncTripDTO(trainNumber = it.trainNumber, date = it.date, pnr = it.pnr) },
            friendCodes = shareCodes.toList(),
            friendTrains = friendTrains.filter { it.name.isNotEmpty() }.map {
                SyncFriendTrainDTO(id = it.id, name = it.name, trainNumber = it.trainNumber, date = it.date, fromCode = it.fromCode, toCode = it.toCode)
            },
            pastTrips = history.map { it.thinnedForSync() },
            myShare = myShare?.let { SyncShareDTO(code = it.code, key = it.key) },
        ).trimmed()

    /**
     * The account's `updatedAt` and a fingerprint of what was last sent or
     * received, so unchanged data isn't sent again and another phone's
     * changes are noticed.
     */
    private val syncedAt: String? get() = defaults.string(Keys.syncedAt)
    private val syncedHash: String? get() = defaults.string(Keys.syncedHash)

    private fun setSynced(updatedAt: String?, hash: String?) {
        defaults.set(updatedAt, Keys.syncedAt)
        defaults.set(hash, Keys.syncedHash)
    }

    /** Sends this phone's data a moment after the last change. */
    private fun scheduleSync() {
        if (session == null || applyingRemote) return
        syncTask?.cancel()
        syncTask = scope.launch {
            delay(2000)
            pushSync()
        }
    }

    private suspend fun pushSync() {
        if (pushing) return
        pushing = true
        try {
            // Changes made while a save was on its way go in the next round.
            while (true) {
                val session = session ?: return
                val data = syncData
                val hash = fingerprint(data)
                if (hash == syncedHash) return
                try {
                    val saved = api().saveData(data = data, token = session.token)
                    if (this.session?.token != session.token) return
                    setSynced(updatedAt = saved.updatedAt, hash = hash)
                    lastSynced = Instant.now()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: APIError) {
                    if (e.kind == APIError.Kind.unauthorized) sessionExpired()
                    return
                } catch (e: Exception) {
                    return
                }
            }
        } finally {
            pushing = false
        }
    }

    /**
     * Takes in what another phone saved. Unsent changes here are joined with
     * it; otherwise the account's copy is used as it is, so a train removed
     * on the other phone goes here too.
     */
    private suspend fun pullSync() {
        val session = session ?: return
        lastPull = Instant.now()
        try {
            val remote = api().syncedData(token = session.token)
            if (this.session?.token != session.token) return
            val data = remote.data
            if (data != null && remote.updatedAt != syncedAt) {
                val local = syncData
                val unsent = fingerprint(local) != syncedHash
                if (unsent) {
                    apply(SyncDataDTO.merge(local = local, remote = data))
                    setSynced(updatedAt = remote.updatedAt, hash = syncedHash)
                } else {
                    apply(data)
                    setSynced(updatedAt = remote.updatedAt, hash = fingerprint(syncData))
                }
            }
            lastSynced = Instant.now()
            pushSync()
        } catch (e: CancellationException) {
            throw e
        } catch (e: APIError) {
            if (e.kind == APIError.Kind.unauthorized) sessionExpired()
        } catch (_: Exception) {
        }
    }

    /** Replaces this phone's lists with `data`. */
    private fun apply(data: SyncDataDTO) {
        applyingRemote = true
        try {
            if (data.name.isNotEmpty() && data.name != userName) userName = data.name
            // The server's lists are taken as they come, so duplicates are dropped
            // here: two rows with one id would clash when the readings are saved.
            saved = data.savedTrips.map { SavedTrip(trainNumber = it.trainNumber, date = it.date, pnr = it.pnr) }
                .distinctBy { it.id }.toMutableList()
            fetched.keys.retainAll { id -> saved.any { it.id == id } }
            shareCodes = data.friendCodes.distinct().toMutableList()
            friendData.keys.retainAll { it in shareCodes }
            friendTrains = data.friendTrains.map {
                FriendTrain(id = it.id, name = it.name, trainNumber = it.trainNumber, date = it.date, fromCode = it.fromCode, toCode = it.toCode)
            }.distinctBy { it.id }
            friendTrainData.keys.retainAll { id -> friendTrains.any { it.id == id } }
            history = data.pastTrips.distinctBy { it.id }
            val remoteShare = data.myShare
            if (remoteShare?.code != myShare?.code || remoteShare?.key != myShare?.key) {
                myShare = remoteShare?.let { MyShare(code = it.code, key = it.key) }
            }
            writeSaved()
            writeFriendTrains()
            writeHistory()
            defaults.setStringArray(shareCodes, Keys.shares)
            rebuild()
        } finally {
            applyingRemote = false
        }
    }

    // MARK: Housekeeping

    fun clearAlerts() {
        ownAlerts = emptyList()
        writeAlerts()
    }

    /** Forgets every saved train, friend, alert and past trip on this phone. */
    fun resetData() {
        val share = myShare
        if (share != null) {
            // Best effort: friends should stop seeing the trains too.
            scope.launch { attempt { api().deleteShare(code = share.code, key = share.key) } }
        }
        // iOS: `Task { await PushCenter.shared.forgetDevice() }`.
        scope.launch { for (listener in listeners) listener.forgetDevice(this@AppStore) }
        saved = mutableListOf()
        shareCodes = mutableListOf()
        toldFriends = mutableSetOf()
        removedFriends = mutableSetOf()
        seenDelays = mutableMapOf()
        hiddenFriends = emptySet()
        followerCodes = emptySet()
        friendAlertLevels = emptyMap()
        myShare = null
        passportSharing = PassportSharing.standard
        friendTrains = emptyList()
        history = emptyList()
        ownAlerts = emptyList()
        fetched.clear()
        friendData.clear()
        friendTrainData.clear()
        fetchedAt.clear()
        unfetchable.clear()
        failedFetches = 0
        // Nothing left to be old or missing, so no banner stays up.
        staleSince = null
        refreshFailed = false
        for (key in listOf(Keys.saved, Keys.shares, Keys.friendTrains, Keys.history, Keys.alerts, Keys.toldFriends, Keys.removedFriends, Keys.seenDelays)) {
            defaults.remove(key)
        }
        val file = readingsFile
        scope.launch(disk) { file.delete() }
        rebuild()
        // Signed in, the backup is emptied too.
        scheduleSync()
    }

    companion object {
        private val alertLevelsSerializer = MapSerializer(String.serializer(), FriendAlertLevel.serializer())

        /** A train that arrived more than three hours ago leaves My Trains for the Passport. */
        fun belongsInPassport(trip: Trip, train: TrainDTO, now: Instant): Boolean {
            // The traveller's own two stops, not the train's: a ticket for part
            // of the route is over at its own destination.
            val dest = TripBuilder.ends(train, trip.fromCode, trip.toCode).dest
            val end = dest?.expectedArrival ?: dest?.scheduledArrival ?: dest?.expectedDeparture ?: dest?.scheduledDeparture
            if (!trip.hasArrived || end == null) return false
            return now.timeIntervalSince(end) > 3 * 3600
        }

        fun describe(error: Throwable): String = (error as? APIError)?.message ?: tr("Something went wrong. Try again.")

        /** SHA-256 of the data as JSON, in hex. */
        internal fun fingerprint(data: SyncDataDTO): String {
            val json = TrainyJson.encodeToString(SyncDataDTO.serializer(), data)
            return MessageDigest.getInstance("SHA-256").digest(json.toByteArray()).joinToString("") { "%02x".format(it) }
        }
    }
}

/** Swift `try?`: null on failure, but coroutine cancellation still cancels. */
private inline fun <T> attempt(block: () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    null
}

/** Swift `@MainActor`: runs the block on the main thread (at once when already there). */
private suspend inline fun <T> onMain(crossinline block: suspend () -> T): T =
    withContext(Dispatchers.Main.immediate) { block() }

/** A Compose state property with Swift's `didSet` (old and new value), not called for the initial value. */
private fun <T> observed(initial: T, didSet: (old: T, new: T) -> Unit): ReadWriteProperty<Any?, T> =
    object : ReadWriteProperty<Any?, T> {
        private val state = mutableStateOf(initial)
        override fun getValue(thisRef: Any?, property: KProperty<*>): T = state.value
        override fun setValue(thisRef: Any?, property: KProperty<*>, value: T) {
            val old = state.value
            state.value = value
            didSet(old, value)
        }
    }

package app.trainy.store

import android.content.Context
import app.trainy.BuildConfig
import app.trainy.core.PastTrip
import app.trainy.core.TrainyJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.time.Instant
import java.time.temporal.ChronoUnit

/** `1.1 (12)`. Port of `AppVersion` in SettingsServices.swift. */
object AppVersion {
    val version: String get() = BuildConfig.VERSION_NAME
    val build: String get() = BuildConfig.VERSION_CODE.toString()
    val text: String get() = "$version ($build)"
}

/**
 * Everything Trainy keeps about you on this phone, as a JSON file to save
 * or send. Never includes the sign-in token or the share key.
 * Port of `DataExport` in SettingsServices.swift.
 */
object DataExport {
    @Serializable
    private data class Export(
        val exportedAt: String,
        val app: String,
        val name: String,
        val myTrains: List<Train>,
        val pastTrips: List<PastTrip>,
        val friends: List<String>,
        val settings: Settings,
    ) {
        @Serializable
        data class Train(
            val number: String,
            val name: String,
            val date: String,
            val from: String,
            val to: String,
            val pnr: String?,
            val seat: String?,
        )

        @Serializable
        data class Settings(
            val platformAlerts: Boolean,
            val delayAlerts: Boolean,
            val chartAlerts: Boolean,
            val arrivalAlerts: Boolean,
            val alongTheWayAlerts: Boolean,
            val wakeUpAlarm: Boolean,
            val friendAlertsDefault: String,
            /** Friends with their own alert level, by name. */
            val friendAlerts: Map<String, String>,
            /** Friends this phone hides its trains and Passport from, by name. */
            val hiddenFrom: List<String>,
            val liveActivitiesStartByThemselves: Boolean,
            val calendarSync: Boolean,
            val timeFormat: String,
            val distanceUnit: String,
            val signedInWithApple: Boolean,
        )
    }

    private val pretty = Json(TrainyJson) { prettyPrint = true }

    /**
     * Writes the file to the cache folder and returns it. The live-update
     * and calendar switches belong to services the store doesn't own, so the
     * caller passes them (iOS read `LiveActivityCenter.shared.autoStart` and
     * `CalendarSync.shared.isOn`).
     */
    fun write(context: Context, store: AppStore, liveActivitiesStartByThemselves: Boolean, calendarSync: Boolean): File {
        val units = UnitsSettings.shared.units
        val seenFriends = mutableSetOf<String>()
        // Friends by name only: share codes stay out of the file.
        val names = store.friends.reversed().associate { it.id to it.name }
        val friendAlerts = mutableMapOf<String, String>()
        for (friend in store.friends) {
            store.ownAlertLevel(friend.id)?.let { friendAlerts[friend.name] = it.title }
        }
        val export = Export(
            exportedAt = Instant.now().truncatedTo(ChronoUnit.SECONDS).toString(),
            app = "Trainy ${AppVersion.text}",
            name = store.userName,
            myTrains = store.trips.map { trip ->
                Export.Train(
                    number = trip.number, name = trip.name, date = trip.journeyDate,
                    from = "${trip.fromStation} (${trip.fromCode})", to = "${trip.toStation} (${trip.toCode})",
                    pnr = if (trip.hasTicket) trip.pnr else null,
                    seat = trip.seat?.let { "Coach ${it.coach}, Berth ${it.berth}" },
                )
            },
            pastTrips = store.pastTrips,
            friends = store.friends.map { it.name }.filter { it.isNotEmpty() && seenFriends.add(it) },
            settings = Export.Settings(
                platformAlerts = store.notifyPlatform,
                delayAlerts = store.notifyDelays,
                chartAlerts = store.notifyChart,
                arrivalAlerts = store.notifyArrival,
                alongTheWayAlerts = store.notifyJourney,
                wakeUpAlarm = store.wakeAlarm,
                friendAlertsDefault = store.friendAlertDefault.title,
                friendAlerts = friendAlerts,
                hiddenFrom = store.hiddenFriends.mapNotNull { names[it] }.sorted(),
                liveActivitiesStartByThemselves = liveActivitiesStartByThemselves,
                calendarSync = calendarSync,
                timeFormat = units.clock.title,
                distanceUnit = units.distance.short,
                signedInWithApple = store.isSignedIn,
            ),
        )
        val json = sortedKeys(pretty.encodeToJsonElement(Export.serializer(), export))
        val file = File(context.cacheDir, "Trainy data.json")
        file.writeText(pretty.encodeToString(JsonElement.serializer(), json))
        return file
    }

    /** Swift `JSONEncoder.OutputFormatting.sortedKeys`: every object's keys in order, all the way down. */
    internal fun sortedKeys(element: JsonElement): JsonElement = when (element) {
        is JsonObject -> JsonObject(element.entries.sortedBy { it.key }.associate { it.key to sortedKeys(it.value) })
        is JsonArray -> JsonArray(element.map { sortedKeys(it) })
        else -> element
    }
}

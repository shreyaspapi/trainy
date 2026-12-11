@file:OptIn(ExperimentalSerializationApi::class)

package app.trainy.core

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KeepGeneratedSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

// The wire types of FriendPassport.swift, ported early because DTO.swift
// (`ShareDTO.passport`) and Push.swift (`DeviceRegistration.friendTrips`) use
// them. The rest of FriendPassport.swift (`Passport.summary`, the
// `TrainyAPI` share/hide calls) belongs in FriendPassport.kt.
// `String.prefix(utf16:)` lives in Foundation.kt.

/** One period of a Passport: all time, or one calendar year. */
@Serializable
data class PassportPeriodDTO(
    /** `"all"` or a year such as `"2026"`. */
    var key: String,
    var trips: Int,
    var distanceKm: Double,
    var minutes: Int,
    var stations: Int,
    var states: Int,
    var overnight: Int,
    /** Trips that arrived late (delay known and above zero). */
    var delayedTrips: Int,
    /** Minutes lost on those trips. */
    var delayMinutes: Int,
    /** Trips whose delay is known. */
    var knownDelays: Int,
) {
    /** The year this period covers; null for all time. */
    val year: Int? get() = if (key == "all") null else key.toIntOrNull()
}

/**
 * A recent journey on a friend's Passport. Only the month is shared, never
 * the day, PNR, coach or seat.
 */
@Serializable(with = PassportRecentDTO.Serializer::class)
@KeepGeneratedSerializer
data class PassportRecentDTO(
    /** `yyyy-MM`. */
    var month: String,
    var trainNumber: String,
    var trainName: String,
    var fromCode: String,
    var toCode: String,
    /** null when the delay isn't known. */
    var delayMinutes: Int?,
    var cancelled: Boolean,
) {
    // The server wants `null`, not a missing key.
    internal object Serializer : NullsKeptSerializer<PassportRecentDTO>(generatedSerializer(), setOf("delayMinutes"))
}

/** What a share carries of its owner's Passport. */
@Serializable(with = SharePassportDTO.Serializer::class)
@KeepGeneratedSerializer
data class SharePassportDTO(
    var updatedAt: String,
    /** `yyyy-MM-dd` of the first journey. */
    var firstTrip: String?,
    var periods: List<PassportPeriodDTO>,
    /** Stations in the order they were travelled, oldest first. */
    var stationCodes: List<String>,
    var recent: List<PassportRecentDTO>,
    /**
     * True when the owner asked to be left out of friends' leaderboards.
     * Sent only then. The server doesn't keep it yet (it drops fields it
     * doesn't know), so for now friends never receive it; see
     * `ServerFeatures.leaderboardOptOut`.
     */
    var hideFromLeaderboards: Boolean? = null,
) {
    fun period(year: Int?): PassportPeriodDTO? = periods.firstOrNull { it.key == (year?.toString() ?: "all") }

    /** Years with at least one trip, newest first. */
    val years: List<Int> get() = periods.mapNotNull { it.year }.sortedDescending()

    companion object {
        const val maxPeriods = 30
        const val maxStations = 1000
        const val maxRecent = 12
    }

    /** `firstTrip` is always sent (`null` when unknown); `hideFromLeaderboards` only when true. */
    internal object Serializer : NullsKeptSerializer<SharePassportDTO>(generatedSerializer(), setOf("firstTrip")) {
        override fun transformSerialize(element: JsonElement): JsonElement {
            val obj = super.transformSerialize(element) as? JsonObject ?: return element
            val hide = (obj["hideFromLeaderboards"] as? JsonPrimitive)?.booleanOrNull
            return if (hide == true) obj else JsonObject(obj - "hideFromLeaderboards")
        }
    }
}

/** Codes this phone hides its trains and Passport from; only the owner can ask. */
@Serializable
data class ShareHiddenDTO(
    val hidden: List<String>,
)

/** How much to hear about a friend's train. */
@Serializable
enum class FriendAlertLevel {
    none, arrived, basics, everything;

    val title: String
        get() = when (this) {
            none -> "None"
            arrived -> "Just Arrived"
            basics -> "Basics"
            everything -> "Everything"
        }

    val detail: String
        get() = when (this) {
            none -> "No alerts. I'll check their trains in the app."
            arrived -> "Only tell me when they reach."
            basics -> "Big delays, cancellations, departure, 1 hour before arrival and arrival."
            everything -> "Every delay, the platform where they arrive, cancellations, departure and arrival."
        }

    /** SF Symbol name on iOS; the Android UI maps it to its own icon. */
    val symbol: String
        get() = when (this) {
            none -> "bell.slash.fill"
            arrived -> "tram.fill"
            basics -> "bell.fill"
            everything -> "bell.and.waves.left.and.right.fill"
        }

    /** Everything is part of Trainy Pro. */
    val needsPro: Boolean get() = this == everything

    val rawValue: String get() = name

    companion object {
        fun fromRawValue(rawValue: String): FriendAlertLevel? = entries.firstOrNull { it.name == rawValue }
    }
}

/** One friend's train the server watches for this phone. */
@Serializable
@ExposedCopyVisibility
data class DeviceFriendTrip private constructor(
    var trainNumber: String,
    var date: String,
    var fromCode: String,
    var toCode: String,
    var name: String,
    /** The friend's row on this phone (share code, or the id of a train added for them). */
    var friendID: String,
    var level: FriendAlertLevel,
) {
    companion object {
        const val maxTrips = 20

        /** Cuts `name` to 40 and `friendID` to 64 UTF-16 units, as the server allows. */
        operator fun invoke(
            trainNumber: String, date: String, fromCode: String, toCode: String, name: String, friendID: String, level: FriendAlertLevel,
        ): DeviceFriendTrip = DeviceFriendTrip(
            trainNumber = trainNumber, date = date, fromCode = fromCode, toCode = toCode,
            name = name.prefix(utf16 = 40), friendID = friendID.prefix(utf16 = 64), level = level,
        )
    }

}

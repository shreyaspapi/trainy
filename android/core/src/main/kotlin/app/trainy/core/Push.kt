@file:OptIn(ExperimentalSerializationApi::class)

package app.trainy.core

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KeepGeneratedSerializer
import kotlinx.serialization.Serializable
import java.net.URI
import java.net.URISyntaxException

// Push notifications and Live Activity updates come from the Trainy server.
// The app tells it which trains this phone follows and which alerts it wants:
//
//     PUT    /v1/devices/:token                        DeviceRegistration       -> 204
//     DELETE /v1/devices/:token                                                -> 204
//     PUT    /v1/live-activities/:token                LiveActivityRegistration -> 204
//     DELETE /v1/live-activities/:token                                        -> 204
//     PUT    /v1/live-activities/start-tokens/:token   StartTokenRegistration   -> 204
//     DELETE /v1/live-activities/start-tokens/:token                           -> 204
//
// `:token` is the APNs token (device, Live Activity or push-to-start) as
// lowercase hex. Live Activity and push-to-start registrations name the
// phone's device token, which must be registered first.

/** Which APNs gateway the server must use for this phone's tokens. */
@Serializable
enum class PushEnvironment {
    sandbox, production;

    val rawValue: String get() = name
}

/**
 * Where the server sends this phone's pushes: APNs (`ios`) or Firebase Cloud
 * Messaging (`android`). Android only; iOS leaves it out (the server reads a
 * missing value as `ios`).
 */
@Serializable
enum class PushPlatform {
    ios, android;

    val rawValue: String get() = name
}

/** The alerts the phone wants. Mirrors the toggles on the Alerts screen. */
@Serializable
data class DevicePrefs(
    var platform: Boolean,
    var delays: Boolean,
    var chart: Boolean,
    /** 30 minutes before the user's stop, and on arrival. */
    var arrival: Boolean,
    /** Along the way: leaving the boarding station, and the user's stop being next. */
    var journey: Boolean = false,
) {
    val any: Boolean get() = platform || delays || chart || arrival || journey
}

/** One followed train, so the server knows what to watch. */
@Serializable(with = DeviceTrip.Serializer::class)
@KeepGeneratedSerializer
data class DeviceTrip(
    var trainNumber: String,
    /** `yyyy-MM-dd`, the day the train leaves its origin. */
    var date: String,
    var fromCode: String,
    var toCode: String,
    var pnr: String?,
    /**
     * Platform alerts (Pro) are unlocked for this train. The server sends
     * them only when this and `DevicePrefs.platform` are both true; left
     * out, it follows `DevicePrefs.platform`.
     */
    var platform: Boolean? = null,
) {
    // The contract says `"pnr": null` when there is none, not a missing key.
    // `platform` is left out when null.
    internal object Serializer : NullsKeptSerializer<DeviceTrip>(generatedSerializer(), setOf("pnr"))
}

/** Body of `PUT /v1/devices/:token`. */
@Serializable
@ExposedCopyVisibility
data class DeviceRegistration private constructor(
    /** The APNs gateway. Null (left out of the JSON) on Android, where the server has no use for it. */
    var environment: PushEnvironment?,
    var prefs: DevicePrefs,
    var trips: List<DeviceTrip>,
    /** Friends' trains to send alerts about, each at its own level. */
    var friendTrips: List<DeviceFriendTrip>,
    /** `android` on Android, where `:token` is the FCM token; null (left out of the JSON) on iOS. */
    var platform: PushPlatform? = null,
) {
    /** True when the server has something to tell this phone about. */
    val isWorthSending: Boolean get() = (prefs.any && trips.isNotEmpty()) || friendTrips.isNotEmpty()

    companion object {
        const val maxTrips = 20

        /**
         * Keeps at most `maxTrips` trains of each kind, as the server allows.
         * Friends' trains with the level `none` are left out.
         */
        operator fun invoke(
            environment: PushEnvironment?, prefs: DevicePrefs, trips: List<DeviceTrip>, friendTrips: List<DeviceFriendTrip> = emptyList(),
            platform: PushPlatform? = null,
        ): DeviceRegistration = DeviceRegistration(
            environment = environment,
            prefs = prefs,
            trips = trips.take(maxTrips),
            friendTrips = friendTrips.filter { it.level != FriendAlertLevel.none }.take(DeviceFriendTrip.maxTrips),
            platform = platform,
        )
    }
}

/** Body of `PUT /v1/live-activities/:token`. */
@Serializable
data class LiveActivityRegistration(
    var environment: PushEnvironment,
    /** This phone's device token, already registered with `PUT /v1/devices/:token`. */
    var deviceToken: String,
    var trainNumber: String,
    var date: String,
    var fromCode: String,
    var toCode: String,
)

/** One journey whose Live Activity the server may start. */
@Serializable
data class ActivityTrip(
    var trainNumber: String,
    /** `yyyy-MM-dd`, the day the train leaves its origin. */
    var date: String,
    var fromCode: String,
    var toCode: String,
) {
    /** Same id as the app's `Trip.id`. */
    val tripID: String get() = "$trainNumber-$date"
}

/**
 * Body of `PUT /v1/live-activities/start-tokens/:token`: the trips whose Live
 * Activity the server starts by push about 3 hours before departure.
 */
@Serializable
@ExposedCopyVisibility
data class StartTokenRegistration private constructor(
    var environment: PushEnvironment,
    var deviceToken: String,
    var trips: List<ActivityTrip>,
) {
    companion object {
        const val maxTrips = 20

        /** Keeps at most `maxTrips` trains, as the server allows. */
        operator fun invoke(environment: PushEnvironment, deviceToken: String, trips: List<ActivityTrip>): StartTokenRegistration =
            StartTokenRegistration(environment = environment, deviceToken = deviceToken, trips = trips.take(maxTrips))
    }
}

/**
 * Body of `PUT /v1/live-updates/:token` (Android only, `:token` the FCM token
 * of a phone registered with `platform: "android"`): the journeys whose Live
 * Update notification the server keeps current with `kind: "live"` data
 * messages. An empty list stops them all (or `DELETE`).
 */
@Serializable
@ExposedCopyVisibility
data class LiveUpdatesRegistration private constructor(
    var trips: List<ActivityTrip>,
) {
    companion object {
        const val maxTrips = 20

        /** Keeps at most `maxTrips` trains, as the server allows. */
        operator fun invoke(trips: List<ActivityTrip>): LiveUpdatesRegistration = LiveUpdatesRegistration(trips = trips.take(maxTrips))
    }
}

/** The `"trip"` an alert push carries next to `aps`. */
data class PushTripRef(
    val trainNumber: String,
    val date: String,
    /** Set on alerts about a friend's train: the friend's row on this phone. */
    var friendID: String? = null,
) {
    val tripID: String get() = "$trainNumber-$date"

    /**
     * `trainy://train/12951/2026-12-09`, opened from the Live Activity and widget.
     * Anything odd in the number or date is percent-encoded rather than
     * making a link that cannot be built.
     */
    val url: URI
        get() = try {
            URI("trainy://train" + encodePath("/$trainNumber/$date"))
        } catch (_: URISyntaxException) {
            URI("trainy://train")
        }

    companion object {
        /** Swift `init?(userInfo:)`: reads it from a notification's payload. */
        fun fromUserInfo(userInfo: Map<*, *>): PushTripRef? {
            val trip = userInfo["trip"] as? Map<*, *> ?: return null
            val number = trip["trainNumber"] as? String ?: return null
            val date = trip["date"] as? String ?: return null
            val friendID = (userInfo["friend"] as? Map<*, *>)?.get("friendID") as? String
            return PushTripRef(trainNumber = number, date = date, friendID = friendID)
        }

        /** Swift `init?(url:)`. */
        fun fromUrl(url: URI): PushTripRef? {
            if (url.scheme != "trainy" || url.host != "train") return null
            val parts = (url.path ?: "").split("/").filter { it.isNotEmpty() }
            if (parts.size != 2) return null
            return PushTripRef(trainNumber = parts[0], date = parts[1])
        }

        /** Characters Swift's `URLComponents.path` keeps as they are (`.urlPathAllowed`). */
        private const val pathAllowed = "-._~!$&'()*+,;=:@/"

        private fun encodePath(path: String): String {
            val out = StringBuilder()
            for (byte in path.toByteArray(Charsets.UTF_8)) {
                val c = (byte.toInt() and 0xFF)
                val ch = c.toChar()
                if (c < 128 && (ch.isLetterOrDigit() || ch in pathAllowed)) out.append(ch)
                else out.append('%').append("%02X".format(c))
            }
            return out.toString()
        }
    }
}

object PushToken {
    /** Push tokens as the server expects them: lowercase hex. */
    fun hex(data: ByteArray): String = data.joinToString("") { "%02x".format(it.toInt() and 0xFF) }
}

suspend fun TrainyAPI.registerDevice(token: String, registration: DeviceRegistration) =
    sendEmpty("PUT", "v1/devices/$token", registration, DeviceRegistration.serializer())

suspend fun TrainyAPI.unregisterDevice(token: String) =
    sendEmpty("DELETE", "v1/devices/$token")

suspend fun TrainyAPI.registerLiveActivity(token: String, registration: LiveActivityRegistration) =
    sendEmpty("PUT", "v1/live-activities/$token", registration, LiveActivityRegistration.serializer())

suspend fun TrainyAPI.unregisterLiveActivity(token: String) =
    sendEmpty("DELETE", "v1/live-activities/$token")

suspend fun TrainyAPI.registerStartToken(token: String, registration: StartTokenRegistration) =
    sendEmpty("PUT", "v1/live-activities/start-tokens/$token", registration, StartTokenRegistration.serializer())

suspend fun TrainyAPI.unregisterStartToken(token: String) =
    sendEmpty("DELETE", "v1/live-activities/start-tokens/$token")

suspend fun TrainyAPI.registerLiveUpdates(token: String, registration: LiveUpdatesRegistration) =
    sendEmpty("PUT", "v1/live-updates/$token", registration, LiveUpdatesRegistration.serializer())

suspend fun TrainyAPI.unregisterLiveUpdates(token: String) =
    sendEmpty("DELETE", "v1/live-updates/$token")

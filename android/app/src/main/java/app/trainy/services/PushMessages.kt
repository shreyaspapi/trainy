package app.trainy.services

import app.trainy.core.PushTripRef
import app.trainy.core.TrainLiveState
import app.trainy.core.TrainyJson
import app.trainy.core.tr
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer

// What the Trainy server sends Android as FCM data messages (see
// backend/src/push/PushWatcher.ts, `sendAlerts` and `sendLiveUpdate`). Every
// value is a string. No Android types here, so the mapping is unit-tested.
//
// Alert:  kind (AlertKind), title, body, threadId, trainNumber, date,
//         fromCode, toCode, and for a friend's train friendID, friendName.
//         bodyKey + bodyArgs (JSON array of strings): the body as a
//         translation key (localization/sources/core-push.json) and its
//         values; titleKey + titleArgs likewise for a friend's title. Shown
//         in the app's language; title/body when they are missing.
// Live:   kind = "live", event = "update" | "end", state (TrainLiveState
//         JSON), trainNumber, date, fromCode, toCode, timestamp, staleDate,
//         dismissalDate (end only); Unix seconds as strings.
// Check:  kind = "check" (FCM validate_only; never reaches the phone).

/** The notification channels alerts are shown on, one per switch on the Alerts screen. */
enum class AlertChannel(val id: String) {
    platform("alerts-platform"),
    delays("alerts-delays"),
    chart("alerts-chart"),
    arrival("alerts-arrival"),
    journey("alerts-journey"),
    friends("alerts-friends");

    companion object {
        /**
         * The channel for the server's `kind`, following the switch that lets
         * the server send it (`prefs.*` in PushWatcher). Unknown kinds from a
         * newer server go to friends' alerts when about a friend, else to
         * "Along the way".
         */
        fun forKind(kind: String?, friend: Boolean): AlertChannel = when (kind) {
            "platform" -> platform
            "delay", "cancelled" -> delays
            "chart" -> chart
            "approaching", "arrival" -> arrival
            "departed", "nextStop" -> journey
            else -> if (friend || kind?.startsWith("friend") == true) friends else journey
        }
    }
}

/** An alert to show, worked out from the data message. */
data class AlertContent(
    val kind: String,
    val channel: AlertChannel,
    val title: String,
    val body: String,
    /** Alerts about one train (and friend) are grouped, as iOS threads them. */
    val group: String,
    /** The train to open when tapped; null when the message names none. */
    val trip: PushTripRef?,
    /** Same alert kind for the same train replaces the older one (a platform that changed again). */
    val notificationID: Int,
) {
    val tripID: String? get() = trip?.tripID
    val friendID: String? get() = trip?.friendID
}

/** A Live Update push for one journey. */
data class LiveMessage(
    val trainNumber: String,
    val date: String,
    val fromCode: String,
    val toCode: String,
    val ending: Boolean,
    val state: TrainLiveState,
    /** When the server sent it, Unix seconds. */
    val timestamp: Double?,
    /** After this (Unix seconds) the reading is shown as out of date. */
    val staleDate: Double? = null,
    /** `end` only: when to take the notification down, Unix seconds. */
    val dismissalDate: Double? = null,
) {
    val tripID: String get() = "$trainNumber-$date"
}

object PushMessages {
    const val KIND_LIVE = "live"

    /** True for `kind = "live"`. */
    fun isLive(data: Map<String, String>): Boolean = data["kind"] == KIND_LIVE

    /** The alert in `data`, or null when it isn't one (live, check) or has nothing to say. */
    fun alert(data: Map<String, String>): AlertContent? {
        val kind = data["kind"] ?: ""
        if (kind == KIND_LIVE || kind == "check") return null
        val title = (translated(data["titleKey"], data["titleArgs"]) ?: data["title"])?.trim().orEmpty()
        val body = (translated(data["bodyKey"], data["bodyArgs"]) ?: data["body"])?.trim().orEmpty()
        if (title.isEmpty() && body.isEmpty()) return null
        val number = data["trainNumber"]?.takeIf { it.isNotEmpty() }
        val date = data["date"]?.takeIf { it.isNotEmpty() }
        val friendID = data["friendID"]?.takeIf { it.isNotEmpty() }
        val trip = if (number != null && date != null) PushTripRef(trainNumber = number, date = date, friendID = friendID) else null
        val group = data["threadId"]?.takeIf { it.isNotEmpty() }
            ?: listOfNotNull(trip?.tripID, friendID).joinToString(":").ifEmpty { "trainy" }
        return AlertContent(
            kind = kind,
            channel = AlertChannel.forKind(kind, friend = friendID != null),
            title = title,
            body = body,
            group = group,
            trip = trip,
            notificationID = "$group:$kind".hashCode(),
        )
    }

    /**
     * `key` (an English template with `%@`) filled with `args` (a JSON array
     * of strings) in the app's language; null when there is no key or the
     * values can't be read, so the English text is shown instead.
     */
    private fun translated(key: String?, args: String?): String? {
        if (key.isNullOrBlank()) return null
        val values = if (args.isNullOrEmpty()) emptyList() else try {
            TrainyJson.decodeFromString(ListSerializer(String.serializer()), args)
        } catch (_: Exception) {
            return null
        }
        return tr(key, *values.toTypedArray())
    }

    /** The live update in `data`; null when it isn't one or can't be read. */
    fun live(data: Map<String, String>): LiveMessage? {
        if (!isLive(data)) return null
        val number = data["trainNumber"]?.takeIf { it.isNotEmpty() } ?: return null
        val date = data["date"]?.takeIf { it.isNotEmpty() } ?: return null
        val json = data["state"] ?: return null
        val state = try {
            TrainyJson.decodeFromString(TrainLiveState.serializer(), json)
        } catch (_: Exception) {
            return null
        }
        return LiveMessage(
            trainNumber = number,
            date = date,
            fromCode = data["fromCode"].orEmpty(),
            toCode = data["toCode"].orEmpty(),
            ending = data["event"] == "end" || state.isFinished,
            state = state,
            timestamp = data["timestamp"]?.toDoubleOrNull(),
            staleDate = data["staleDate"]?.toDoubleOrNull(),
            dismissalDate = data["dismissalDate"]?.toDoubleOrNull(),
        )
    }
}

@file:UseSerializers(InstantSerializer::class)

package app.trainy.store

import androidx.compose.runtime.staticCompositionLocalOf
import app.trainy.BuildConfig
import app.trainy.core.InstantSerializer
import app.trainy.core.PNRDTO
import app.trainy.core.ShareRequest
import app.trainy.core.TrainDTO
import app.trainy.core.Trip
import app.trainy.core.uuidString
import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import java.util.Base64
import java.util.UUID

// The small types of AppStore.swift, and the composition local the screens
// read the store from.

/** The store, for every screen: `val store = LocalAppStore.current`. */
val LocalAppStore = staticCompositionLocalOf<AppStore> { error("no store") }

object AppConfig {
    /** The Trainy API. Every screen's data comes from here. */
    const val server: String = BuildConfig.SERVER
}

/**
 * A train the user follows. Only this is stored on the phone; everything
 * shown about it is fetched from the server.
 */
@Serializable
data class SavedTrip(
    val trainNumber: String,
    var date: String,
    var pnr: String? = null,
) {
    val id: String get() = "$trainNumber-$date"
}

/**
 * A train the user follows for a friend who doesn't share their own trains.
 * It shows on the Friends tab under the friend's name, not in My Trains.
 */
@Serializable
data class FriendTrain(
    val id: String = UUID.randomUUID().uuidString,
    val name: String,
    val trainNumber: String,
    var date: String,
    val fromCode: String,
    val toCode: String,
) {
    /** Friend rows from shares use the share code as id; these never clash with it. */
    val rowID: String get() = "mine-$id"
}

/** This phone's own share: the code friends enter and the key that updates it. */
@Serializable
data class MyShare(
    val code: String,
    val key: String,
    /** What was last sent, so unchanged trains aren't sent again. */
    var sent: ShareRequest? = null,
    var sentAt: Instant? = null,
)

/** A signed-in Trainy account. Kept in the Keychain ("secure" preferences), never logged. */
@Serializable
data class AccountSession(
    val token: String,
    val accountID: String,
    /** Apple's ID for this person in this app (the identity token's `sub`). */
    val appleUserID: String,
)

/** Something worth telling the user about one of their trains. */
@Serializable
data class AppAlert(
    val id: String = UUID.randomUUID().uuidString,
    val title: String,
    val body: String,
    val date: Instant,
)

/** A train that was looked up and can be added to My Trains. */
data class PendingTrip(
    val trip: Trip,
    val saved: SavedTrip,
    val train: TrainDTO?,
    val pnr: PNRDTO?,
)

/** Swift `enum ServerStatus`; cases keep their Swift names. */
sealed interface ServerStatus {
    data object notChecked : ServerStatus
    data object checking : ServerStatus
    data class online(val provider: String, val used: Int?, val limit: Int?) : ServerStatus
    data class offline(val message: String) : ServerStatus
}

/** A list loaded for one screen, with what to say when it could not be loaded. */
data class Loaded<Value>(
    var value: Value,
    var isSample: Boolean = false,
    var message: String? = null,
)

/**
 * What the store tells the services layer (push, live updates, widget, wake
 * alarm, calendar). On iOS these are direct calls into singletons
 * (`PushCenter.shared`, `AppServices.observe` …); here they go to whoever
 * registered with [AppStore.addListener]. Every method has a no-op default.
 * Called on the main thread.
 */
interface StoreListener {
    /**
     * Trips or friends were rebuilt (after every load, tick, add, remove or
     * sync). iOS `AppServices.observe` re-ran on `store.trips` /
     * `store.friends.count` and then called `PushCenter.storeChanged()`,
     * `LiveActivityCenter.storeChanged(store)`, `WidgetBridge.storeChanged(store)`,
     * `WakeAlarmCenter.storeChanged(store)` and `CalendarSync.storeChanged(store)`.
     */
    fun tripsChanged(store: AppStore) {}

    /**
     * A refresh finished (`hasLoaded` / `refreshFailed` may have changed).
     * iOS: the same `AppServices.observe` re-run.
     */
    fun loadFinished(store: AppStore) {}

    /**
     * An alert switch (`notify*`), `wakeAlarm`, `friendAlertDefault` or a
     * friend's alert level changed. iOS: the same `AppServices.observe` re-run.
     * Pro changes are not reported here: observe `store.purchases.access`.
     */
    fun settingsChanged(store: AppStore) {}

    /** 24/12-hour or km/miles changed. iOS: `WidgetCenter.shared.reloadAllTimelines()` in `UnitsSettings.update`. */
    fun unitsChanged(store: AppStore) {}

    /**
     * Forget this device's push registration (account deleted, data reset).
     * iOS: `await PushCenter.shared.forgetDevice()`.
     */
    suspend fun forgetDevice(store: AppStore) {}
}

/**
 * Reads the Apple user id (`sub`) from a Sign in with Apple identity token.
 * The token is not verified here; the server verifies it when signing in.
 */
object AppleIdentityToken {
    fun subject(identityToken: String): String? {
        val parts = identityToken.split('.')
        if (parts.size < 2) return null
        return try {
            val payload = String(Base64.getUrlDecoder().decode(parts[1].trimEnd('=')), Charsets.UTF_8)
            Json.parseToJsonElement(payload).jsonObject["sub"]?.jsonPrimitive?.content?.takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        }
    }
}

@file:UseSerializers(InstantSerializer::class)

package app.trainy.ui.settings

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import app.trainy.BuildConfig
import app.trainy.core.InstantSerializer
import app.trainy.core.PastTrip
import app.trainy.services.CalendarSync
import app.trainy.services.LiveUpdateCenter
import app.trainy.store.AppStore
import app.trainy.store.UnitsSettings
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import kotlinx.serialization.json.Json
import java.io.OutputStream
import java.time.Instant

// The non-UI parts of SettingsServices.swift that Settings needs: links, the
// app version and the data export. (UnitsSettings lives in the store;
// CalendarSync and LiveUpdateCenter in services.)

/** Addresses used in Settings (iOS `TrainyLinks`). */
object TrainyLinks {
    const val website = "https://trainy.co.in"
    const val privacy = "https://trainy.co.in/privacy"
    const val support = "https://trainy.co.in/support"
    const val coffee = "https://buymeacoffee.com/shreyaspapi"
    const val weatherAttribution = "https://weatherkit.apple.com/legal-attribution.html"
    /** Train data partner; they asked for a "Data by RailRadar" link in the app. */
    const val railRadar = "https://railradar.in"

    const val email = "shreyas@trainy.co.in"
    const val phone = "+91 98345 47140"
    const val whatsApp = "https://wa.me/919834547140"
    const val call = "tel:+919834547140"

    /** Where an invite sends people (iOS: the App Store page). */
    const val playStore = "https://play.google.com/store/apps/details?id=in.co.trainy.app"

    /** The Play Store app at Trainy's page, where "Rate Trainy" and "Write a Review" go. */
    const val playStoreApp = "market://details?id=in.co.trainy.app"
}

/** `1.1.1 (12)` (iOS `AppVersion`). */
object AppVersion {
    val version: String get() = BuildConfig.VERSION_NAME
    val build: String get() = BuildConfig.VERSION_CODE.toString()
    val text: String get() = "$version ($build)"
}

// MARK: Opening things

/** Opens a web link (or any URI) in whatever app handles it; nothing happens when none does. */
fun Context.openLink(url: String) {
    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** Starts writing an email in the user's mail app. */
fun Context.writeEmail(address: String) {
    runCatching { startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$address")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** Opens the dialler with the number filled in (no permission needed). */
fun Context.dial(telURI: String) {
    runCatching { startActivity(Intent(Intent.ACTION_DIAL, Uri.parse(telURI)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** The system share sheet with some text (iOS `ShareLink(item: String)`). */
fun Context.shareText(text: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    runCatching { startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** Trainy's page in the Play Store app, or on the web when there is no Play Store. */
fun Context.openPlayStore() {
    try {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(TrainyLinks.playStoreApp)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        openLink(TrainyLinks.playStore)
    }
}

/** Opens Trainy's page in the system Settings app (iOS `openAppSettings`). */
fun Context.openAppSettings() {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { startActivity(intent) }
}

/**
 * Opens Android's language page for Trainy alone (Android 13+, which lists the
 * languages from `generateLocaleConfig`), or the phone's language settings on
 * older phones.
 */
fun Context.openLanguageSettings() {
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Intent(Settings.ACTION_APP_LOCALE_SETTINGS, Uri.fromParts("package", packageName, null))
    } else {
        Intent(Settings.ACTION_LOCALE_SETTINGS)
    }
    runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { openAppSettings() }
}

// MARK: Export

/**
 * Everything Trainy keeps about you on this phone, as a JSON file to save
 * or send (iOS `DataExport`). Never includes the sign-in token or the share
 * key. On Android the user picks where the file goes (Storage Access
 * Framework), so no temporary file or FileProvider is needed.
 */
object DataExport {
    @Serializable
    private data class File(
        val app: String,
        val exportedAt: Instant,
        val friends: List<String>,
        val myTrains: List<Train>,
        val name: String,
        val pastTrips: List<PastTrip>,
        val settings: FileSettings,
    )

    // Properties in alphabetical order, like the iOS file (`.sortedKeys`).
    @Serializable
    private data class Train(
        val date: String,
        val from: String,
        val name: String,
        val number: String,
        val pnr: String?,
        val seat: String?,
        val to: String,
    )

    @Serializable
    private data class FileSettings(
        val alongTheWayAlerts: Boolean,
        val arrivalAlerts: Boolean,
        val calendarSync: Boolean,
        val chartAlerts: Boolean,
        val delayAlerts: Boolean,
        val distanceUnit: String,
        /** Friends with their own alert level, by name. */
        val friendAlerts: Map<String, String>,
        val friendAlertsDefault: String,
        /** Friends this phone hides its trains and Passport from, by name. */
        val hiddenFrom: List<String>,
        val liveActivitiesStartByThemselves: Boolean,
        val platformAlerts: Boolean,
        val signedInWithApple: Boolean,
        val timeFormat: String,
        val wakeUpAlarm: Boolean,
    )

    @OptIn(ExperimentalSerializationApi::class)
    private val json = Json {
        prettyPrint = true
        prettyPrintIndent = "  "
        encodeDefaults = true
        explicitNulls = false
    }

    /** The export as JSON text. */
    fun json(store: AppStore): String {
        val units = UnitsSettings.shared.units
        // Friends by name only: share codes stay out of the file.
        val names = store.friends.groupBy { it.id }.mapValues { it.value.first().name }
        val friendAlerts = store.friends.mapNotNull { friend ->
            store.ownAlertLevel(friend.id)?.let { friend.name to it.title }
        }.toMap()
        val file = File(
            exportedAt = Instant.now(),
            app = "Trainy ${AppVersion.text}",
            name = store.userName,
            myTrains = store.trips.map { trip ->
                Train(
                    number = trip.number, name = trip.name, date = trip.journeyDate,
                    from = "${trip.fromStation} (${trip.fromCode})", to = "${trip.toStation} (${trip.toCode})",
                    pnr = if (trip.hasTicket) trip.pnr else null,
                    seat = trip.seat?.let { "Coach ${it.coach}, Berth ${it.berth}" },
                )
            },
            pastTrips = store.pastTrips,
            friends = store.friends.map { it.name }.filter { it.isNotEmpty() }.distinct(),
            settings = FileSettings(
                platformAlerts = store.notifyPlatform,
                delayAlerts = store.notifyDelays,
                chartAlerts = store.notifyChart,
                arrivalAlerts = store.notifyArrival,
                alongTheWayAlerts = store.notifyJourney,
                wakeUpAlarm = store.wakeAlarm,
                friendAlertsDefault = store.friendAlertDefault.title,
                friendAlerts = friendAlerts,
                hiddenFrom = store.hiddenFriends.mapNotNull { names[it] }.sorted(),
                liveActivitiesStartByThemselves = LiveUpdateCenter.autoStart,
                calendarSync = CalendarSync.isOn,
                timeFormat = units.clock.title,
                distanceUnit = units.distance.short,
                signedInWithApple = store.isSignedIn,
            ),
        )
        return json.encodeToString(File.serializer(), file)
    }

    /** Writes the export to [output] (a file the user picked). */
    fun write(store: AppStore, output: OutputStream) {
        output.use { it.write(json(store).toByteArray()) }
    }

    /** The file name offered in the save dialog. */
    const val fileName = "Trainy data.json"
}

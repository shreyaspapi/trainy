package app.trainy.services

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.trainy.MainActivity
import app.trainy.R
import app.trainy.core.Trip
import app.trainy.core.WakeAlarm
import app.trainy.core.tr
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.time.Instant
import kotlin.math.abs

/**
 * Rings an alarm before the user's stop on overnight trains. Port of the iOS
 * `WakeAlarmCenter` (AlarmKit): here an exact `AlarmManager.setAlarmClock`
 * alarm that posts a loud notification on an alarm-usage channel. Alarms
 * follow the expected arrival: a train running late moves its alarm too.
 */
class WakeAlarmCenter(private val context: Context) {
    @Serializable
    private data class Planned(val requestCode: Int, val fireEpochSeconds: Long, val title: String)

    private val prefs = context.getSharedPreferences("wakeAlarms", Context.MODE_PRIVATE)
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private val serializer = MapSerializer(String.serializer(), Planned.serializer())
    private var planned: MutableMap<String, Planned> =
        runCatching { Json.decodeFromString(serializer, prefs.getString(KEY, "{}")!!).toMutableMap() }.getOrDefault(mutableMapOf())

    /** Exact alarms need the "Alarms & reminders" permission on Android 12+. */
    val isAuthorized: Boolean
        get() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()

    /** Opens the system page where the user allows alarms (call when the switch is turned on without access). */
    fun requestAccessIntent(): Intent? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarms.canScheduleExactAlarms())
            Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).setData(android.net.Uri.parse("package:" + context.packageName))
        else null

    /**
     * The alarms the trains need right now; nothing when switched off.
     * [unread] are trains in My Trains with no reading yet (so missing from
     * [trips]): their alarms are kept as they are, not cancelled.
     */
    fun storeChanged(enabled: Boolean, trips: List<Trip>, unread: Set<String> = emptySet()) {
        val wanted = mutableMapOf<String, Pair<Instant, String>>()
        val now = Instant.now()
        if (enabled && isAuthorized) {
            for (trip in trips) {
                if (trip.hasArrived || trip.isSample) continue
                val fire = WakeAlarm.fireDate(departure = trip.depTime, arrival = trip.arrTime, now = now) ?: continue
                wanted[trip.id] = fire to WakeAlarm.title(station = trip.toStation)
            }
        }
        for ((tripID, alarm) in planned.toMap()) {
            val next = wanted[tripID]
            if (next != null && abs(next.first.epochSecond - alarm.fireEpochSeconds) < WakeAlarm.tolerance.toLong()) {
                // Planned, but the system forgot it (a restart, an update): set it again.
                // (One already rung is never set again.)
                if (alarm.fireEpochSeconds > now.epochSecond && !isArmed(alarm)) arm(alarm)
                continue
            }
            if (alarm.fireEpochSeconds < now.epochSecond - 3600) { planned.remove(tripID); continue }
            // About to ring: a trip drops out of `wanted` at that point, which must not silence the alarm.
            if (enabled && alarm.fireEpochSeconds < now.epochSecond + 600) continue
            // No reading yet to say otherwise: keep it.
            if (enabled && isAuthorized && tripID in unread) continue
            cancel(alarm)
            planned.remove(tripID)
        }
        for ((tripID, next) in wanted) {
            if (planned.containsKey(tripID)) continue
            val alarm = Planned((tripID.hashCode() and 0x7FFFFFFF), next.first.epochSecond, next.second)
            if (arm(alarm)) planned[tripID] = alarm
        }
        save()
    }

    /**
     * Sets every planned alarm again. A restart clears the system's alarms
     * while [planned] still lists them; called by [WakeAlarmRestorer].
     */
    fun rearm() {
        val now = Instant.now().epochSecond
        for ((tripID, alarm) in planned.toMap()) {
            if (alarm.fireEpochSeconds < now - 3600) { planned.remove(tripID); continue }
            if (alarm.fireEpochSeconds > now && isAuthorized) arm(alarm)
        }
        save()
    }

    private fun arm(alarm: Planned): Boolean = runCatching {
        val show = PendingIntent.getActivity(context, alarm.requestCode, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        alarms.setAlarmClock(AlarmManager.AlarmClockInfo(alarm.fireEpochSeconds * 1000, show), pending(alarm.requestCode, alarm.title))
    }.isSuccess

    private fun cancel(alarm: Planned) {
        val intent = pending(alarm.requestCode, alarm.title)
        alarms.cancel(intent)
        // Gone too, so [isArmed] tells the truth afterwards.
        intent.cancel()
    }

    /** False once the system has dropped the alarm's intent, as a restart does. */
    private fun isArmed(alarm: Planned): Boolean =
        PendingIntent.getBroadcast(
            context, alarm.requestCode, Intent(context, WakeAlarmReceiver::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE,
        ) != null

    private fun save() {
        prefs.edit().putString(KEY, Json.encodeToString(serializer, planned)).apply()
    }

    private fun pending(code: Int, title: String): PendingIntent =
        PendingIntent.getBroadcast(
            context, code,
            Intent(context, WakeAlarmReceiver::class.java).putExtra("title", title),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    companion object {
        private const val KEY = "planned"
        const val CHANNEL = "wake-alarm"

        fun createChannel(context: Context) {
            val channel = NotificationChannel(CHANNEL, tr("Wake-up alarm"), NotificationManager.IMPORTANCE_HIGH).apply {
                description = tr("Rings before your stop on overnight trains")
                setSound(
                    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
                )
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 800, 400, 800, 400, 800)
                setBypassDnd(true)
            }
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }
}

/**
 * Puts the wake-up alarms back after a restart or an app update (both clear
 * the system's alarms), and plans them once exact alarms are allowed.
 */
class WakeAlarmRestorer : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            // AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED (Android 12).
            "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> Unit
            else -> return
        }
        // The app (and so the store, with its saved readings) is up before any receiver runs.
        val app = app.trainy.TrainyApplication.instance
        app.wakeAlarms.rearm()
        val store = app.store
        app.wakeAlarms.storeChanged(store.wakeAlarm, store.trips, store.savedTripIDs - store.trips.map { it.id }.toSet())
    }
}

/** Rings the wake-up alarm: a loud, insistent notification that opens the app. */
class WakeAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra("title") ?: tr("Your stop is coming up")
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val builder = NotificationCompat.Builder(context, WakeAlarmCenter.CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setContentTitle(title)
            .setContentText(tr("Trainy wake-up alarm"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setContentIntent(open)
            .setAutoCancel(true)
        // Android 14+ may not allow full-screen intents (Settings, or Play's
        // policy): then it stays a loud heads-up notification on the alarm channel.
        if (canUseFullScreenIntent(context)) builder.setFullScreenIntent(open, true)
        val notification = builder.build()
        notification.flags = notification.flags or android.app.Notification.FLAG_INSISTENT
        try {
            NotificationManagerCompat.from(context).notify(WAKE_ID, notification)
        } catch (_: SecurityException) {
            // Notifications turned off for Trainy: nothing can ring.
        }
    }

    private companion object {
        const val WAKE_ID = 7001

        fun canUseFullScreenIntent(context: Context): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
                context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    }
}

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

    /** The alarms the trains need right now; nothing when switched off. */
    fun storeChanged(enabled: Boolean, trips: List<Trip>) {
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
            if (next != null && abs(next.first.epochSecond - alarm.fireEpochSeconds) < WakeAlarm.tolerance.toLong()) continue
            if (alarm.fireEpochSeconds < now.epochSecond - 3600) { planned.remove(tripID); continue }
            // About to ring: a trip drops out of `wanted` at that point, which must not silence the alarm.
            if (enabled && alarm.fireEpochSeconds < now.epochSecond + 600) continue
            alarms.cancel(pending(alarm.requestCode, alarm.title))
            planned.remove(tripID)
        }
        for ((tripID, next) in wanted) {
            if (planned.containsKey(tripID)) continue
            val code = (tripID.hashCode() and 0x7FFFFFFF)
            val show = PendingIntent.getActivity(context, code, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            runCatching {
                alarms.setAlarmClock(AlarmManager.AlarmClockInfo(next.first.toEpochMilli(), show), pending(code, next.second))
                planned[tripID] = Planned(code, next.first.epochSecond, next.second)
            }
        }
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
            val channel = NotificationChannel(CHANNEL, "Wake-up alarm", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Rings before your stop on overnight trains"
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

/** Rings the wake-up alarm: a loud, insistent notification that opens the app. */
class WakeAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra("title") ?: "Your stop is coming up"
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(context, WakeAlarmCenter.CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_train)
            .setContentTitle(title)
            .setContentText("Trainy wake-up alarm")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .setAutoCancel(true)
            .build()
        notification.flags = notification.flags or android.app.Notification.FLAG_INSISTENT
        runCatching { NotificationManagerCompat.from(context).notify(WAKE_ID, notification) }
    }

    private companion object { const val WAKE_ID = 7001 }
}

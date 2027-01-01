package app.trainy.services

import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.content.Context
import app.trainy.core.tr

/**
 * The notification channels, made at startup. One per kind of alert the
 * server sends (the switches on the Alerts screen), one for friends' trains,
 * and one for the Live Update of a followed train. The wake-up alarm's own
 * channel is made by [WakeAlarmCenter.createChannel].
 */
object NotificationChannels {
    const val LIVE = "live-updates"
    private const val GROUP_ALERTS = "alerts"

    private data class Spec(val channel: AlertChannel, val name: String, val description: String, val importance: Int)

    // A getter: the names are in the app's current language each time the channels are made.
    private val alerts get() = listOf(
        Spec(AlertChannel.platform, tr("Platform and coach"), tr("Your platform as soon as it's announced or changed, and where your coach stops."), NotificationManager.IMPORTANCE_HIGH),
        Spec(AlertChannel.delays, tr("Delays and cancellations"), tr("When your train runs late, or isn't running."), NotificationManager.IMPORTANCE_HIGH),
        Spec(AlertChannel.chart, tr("Chart prepared"), tr("Your seat or berth once the chart is prepared."), NotificationManager.IMPORTANCE_DEFAULT),
        Spec(AlertChannel.arrival, tr("Arrival"), tr("30 minutes before your stop, and when you arrive."), NotificationManager.IMPORTANCE_HIGH),
        Spec(AlertChannel.journey, tr("Along the way"), tr("When your train leaves, and when your stop is next."), NotificationManager.IMPORTANCE_DEFAULT),
        Spec(AlertChannel.friends, tr("Friends' trains"), tr("Updates about the trains your friends share with you."), NotificationManager.IMPORTANCE_DEFAULT),
    )

    fun createAll(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannelGroup(NotificationChannelGroup(GROUP_ALERTS, tr("Train alerts")))
        manager.createNotificationChannels(
            alerts.map { spec ->
                NotificationChannel(spec.channel.id, spec.name, spec.importance).apply {
                    description = spec.description
                    group = GROUP_ALERTS
                }
            },
        )
        // Updated every few minutes: silent, but not "minimum" (a Live Update
        // on a minimum-importance channel is never promoted).
        manager.createNotificationChannel(
            NotificationChannel(LIVE, tr("Live updates"), NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = tr("Your train's journey as it happens, in the status bar and on the lock screen.")
                setSound(null, null)
                enableVibration(false)
                setShowBadge(false)
            },
        )
    }

    /** False when the user turned the channel off in the system settings. */
    fun isOn(context: Context, id: String): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return false
        val channel = manager.getNotificationChannel(id) ?: return true
        return channel.importance != NotificationManager.IMPORTANCE_NONE
    }
}

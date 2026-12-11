package app.trainy.services

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import app.trainy.MainActivity
import app.trainy.R
import app.trainy.core.TrainyPalette
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Receives the Trainy server's FCM data messages (backend/docs/android-client.md):
 * alerts become notifications on their channel that open the train (or the
 * friend) when tapped, and `kind: "live"` messages go to [LiveUpdateCenter].
 * Port of the iOS `AppDelegate` push handling.
 */
class TrainyMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        PushCenter.tokenChanged(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        if (PushMessages.isLive(data)) {
            val live = PushMessages.live(data) ?: return
            // The centre lives on the main thread; wait for it so the process isn't let go first.
            onMain { LiveUpdateCenter.handle(live) }
            return
        }
        val alert = PushMessages.alert(data) ?: return
        showAlert(this, alert)
    }

    private fun onMain(block: () -> Unit) {
        val done = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            try {
                block()
            } finally {
                done.countDown()
            }
        }
        done.await(8, TimeUnit.SECONDS)
    }

    companion object {
        /** Posts `alert`. Alerts still show while Trainy is open, as on iOS. */
        fun showAlert(context: Context, alert: AlertContent) {
            val manager = NotificationManagerCompat.from(context)
            if (!manager.areNotificationsEnabled()) return
            val open = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            // A friend's alert shows the friend; any other opens its train.
            val friend = alert.friendID
            val trip = alert.tripID
            when {
                friend != null -> open.putExtra(MainActivity.EXTRA_FRIEND_ID, friend)
                trip != null -> open.putExtra(MainActivity.EXTRA_TRIP_ID, trip)
            }
            val tap = PendingIntent.getActivity(
                context, alert.notificationID, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val notification = NotificationCompat.Builder(context, alert.channel.id)
                .setSmallIcon(R.drawable.ic_stat_train)
                .setColor(TrainyPalette.yellow.toInt())
                .setContentTitle(alert.title.ifEmpty { null })
                .setContentText(alert.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(alert.body))
                .setGroup(alert.group)
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(tap)
                .build()
            try {
                manager.notify(alert.notificationID, notification)
            } catch (_: SecurityException) {
                // Permission withdrawn in between: nothing to show.
            }
        }
    }
}

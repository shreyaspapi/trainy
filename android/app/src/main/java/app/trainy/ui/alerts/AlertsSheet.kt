package app.trainy.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.store.AppAlert
import app.trainy.store.LocalAppStore
import app.trainy.services.LiveUpdateCenter
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.ListRow
import app.trainy.ui.components.Overline
import app.trainy.ui.components.PlatformBadge
import app.trainy.ui.components.RowGroup
import app.trainy.ui.components.SettingsNotice
import app.trainy.ui.components.SheetStackHost
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.rememberNotificationAccess
import app.trainy.ui.components.rememberSheetStack
import app.trainy.ui.components.statusColor
import app.trainy.ui.settings.FriendAlertsPage
import app.trainy.ui.settings.MyTrainAlertsPage
import app.trainy.ui.theme.TrainyColors
import java.time.Instant

private enum class AlertsPage {
    root, myTrains, friends;

    val title: String
        get() = when (this) {
            root -> tr("Alerts")
            myTrains -> tr("My Train Alerts")
            friends -> tr("Friends' Trains")
        }
}

/**
 * Alerts (iOS `AlertsView`, Figma 27): changes Trainy noticed on your trains
 * (platform, delay, chart, arrival), a preview of the lock-screen card for
 * the train on its way, and the alert settings.
 *
 * The settings pages (My Trains, Friends' Trains) open inside this page and
 * back returns here. The switches also decide which push notifications the
 * Trainy server sends. Shown as a full-screen dialog, as Figma 27 draws it.
 */
@Composable
fun AlertsSheet(onDismiss: () -> Unit) {
    FullScreenPage(onDismiss = onDismiss) {
        val stack = rememberSheetStack(AlertsPage.root)
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (stack.canPop) {
                    IconButton(onClick = { stack.pop() }) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, tr("Back")) }
                } else {
                    IconButton(onClick = onDismiss) { Icon(Icons.Rounded.Close, tr("Close")) }
                }
                Spacer(Modifier.width(8.dp))
                Text(stack.top.title, style = MaterialTheme.typography.titleLarge)
            }
            Box(Modifier.weight(1f).padding(horizontal = 16.dp).navigationBarsPadding()) {
                SheetStackHost(stack) { page ->
                    when (page) {
                        AlertsPage.root -> AlertsHome(onOpen = { stack.push(it) })
                        AlertsPage.myTrains -> MyTrainAlertsPage()
                        AlertsPage.friends -> FriendAlertsPage()
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertsHome(onOpen: (AlertsPage) -> Unit) {
    val store = LocalAppStore.current
    val notifications = rememberNotificationAccess()
    // The live updates service's own switch (iOS `LiveActivityCenter.autoStart`).
    val liveTrip = store.trips.firstOrNull { it.isLive }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (liveTrip != null) {
            Overline(tr("Lock screen preview"), modifier = Modifier.padding(top = 8.dp))
            LockScreenPreview(liveTrip)
        }

        Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Overline(tr("Recent"), modifier = Modifier.weight(1f))
            if (store.alerts.isNotEmpty()) TextButton(onClick = { store.clearAlerts() }) { Text(tr("Clear")) }
        }
        if (store.alerts.isEmpty()) {
            TrainyCard(shape = RoundedCornerShape(20.dp)) {
                Text(tr("Nothing yet"), style = MaterialTheme.typography.titleMedium)
                Text(
                    tr("When a platform changes, a train runs late, a chart is prepared or you arrive, it is listed here."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            Column(Modifier.clip(RoundedCornerShape(20.dp)), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                for (alert in store.alerts) AlertRow(alert)
            }
        }

        Overline(tr("Settings"), modifier = Modifier.padding(top = 16.dp))
        RowGroup {
            ListRow(title = tr("My Trains"), icon = Icons.Rounded.Train, onClick = { onOpen(AlertsPage.myTrains) })
            ListRow(title = tr("Friends' Trains"), icon = Icons.Rounded.Group, value = store.friendAlertDefault.title, onClick = { onOpen(AlertsPage.friends) })
        }

        Overline(tr("Live updates"), modifier = Modifier.padding(top = 16.dp))
        RowGroup {
            ListRow(
                title = tr("Show a Live Update a few hours before my train leaves"),
                icon = Icons.Rounded.PhoneAndroid,
                trailing = { Switch(checked = LiveUpdateCenter.autoStart, onCheckedChange = { LiveUpdateCenter.autoStart = it }) },
            )
        }
        Text(
            tr("Trainy sends these as notifications, even when the app is closed."),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp),
        )

        if (notifications.isDenied) {
            SettingsNotice(
                title = tr("Notifications are off"),
                message = tr("Turn on notifications for Trainy in Settings to get these alerts while the app is closed."),
                onClick = { notifications.openSettings() },
            )
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun AlertRow(alert: AppAlert) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().background(colors.surfaceContainer).padding(14.dp), verticalAlignment = Alignment.Top) {
        TrainTile(38)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(alert.title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                Text(age(alert.date), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
            Text(alert.body, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        }
    }
}

/** The yellow rounded square with a train, as on the Live Update card. */
@Composable
private fun TrainTile(size: Int) {
    Box(
        Modifier.size(size.dp).clip(RoundedCornerShape((size / 4).dp)).background(TrainyColors.Yellow),
        contentAlignment = Alignment.Center,
    ) { Icon(Icons.Rounded.Train, null, tint = TrainyColors.OnYellow, modifier = Modifier.size((size * 0.55f).dp)) }
}

/** "now", "5m ago", "2h ago", "Yesterday", "3d ago". */
internal fun age(date: Instant, now: Instant = Instant.now()): String {
    val seconds = now.epochSecond - date.epochSecond
    return when {
        seconds < 60 -> tr("now")
        seconds < 3600 -> tr("%lldm ago", seconds / 60)
        seconds < 86_400 -> tr("%lldh ago", seconds / 3600)
        seconds < 172_800 -> tr("Yesterday")
        else -> tr("%lldd ago", seconds / 86_400)
    }
}

/**
 * The lock-screen card for the train on its way (iOS `summaryCard`, Figma
 * 27): countdown to arrival, the arrival platform and progress along the route.
 */
@Composable
private fun LockScreenPreview(trip: Trip) {
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(colors.surfaceContainer).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TrainTile(22)
            Spacer(Modifier.width(8.dp))
            Text(
                "${trip.number} · ${trip.name}",
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(trip.statusValue, style = MaterialTheme.typography.labelLarge, color = statusColor(trip.statusKind))
        }
        Row(verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text(tr("Arriving at %@ in", trip.toStation), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 1)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(trip.countdownBig, fontSize = 42.sp, fontWeight = FontWeight.Bold, lineHeight = 44.sp)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "${trip.countdownSmall.lowercase()} · ${trip.arr}",
                        style = MaterialTheme.typography.titleMedium,
                        color = colors.onSurfaceVariant,
                        maxLines = 1,
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                }
            }
            PlatformBadge(trip.arrPlatform, size = 52.dp)
        }
        LinearProgressIndicator(progress = { trip.progress.toFloat().coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth())
        Row {
            Text("${trip.fromCode} ${trip.dep}", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant, modifier = Modifier.weight(1f))
            Text("${trip.toCode} ${trip.arr}", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
    }
}

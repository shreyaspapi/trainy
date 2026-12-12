package app.trainy.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ScreenLockPortrait
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import app.trainy.core.Trip
import app.trainy.core.WidgetTrain
import app.trainy.core.timeIntervalSince1970
import app.trainy.services.LiveUpdateCenter
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.ProTag
import app.trainy.ui.components.rememberNotificationAccess
import app.trainy.ui.theme.TrainyColors
import java.time.Instant

/** Why a Live Update did not start, with the right advice for each. */
private enum class StartProblem(val title: String, val message: String) {
    disabled("Live updates are off", "Turn on notifications for Trainy, and its Live updates channel, in Settings. Then try again."),
    failed("Couldn't go live", "The live update could not be started just now. Try again in a moment."),
}

/**
 * "Live on lock screen" in a train's panel (iOS `LiveActivityControl`): starts
 * or stops this train's Live Update by hand. Too early to go live, the switch
 * sets it to start by itself when departure is near. Pro; opens Trainy Pro
 * when locked.
 */
@Composable
internal fun LiveUpdateControl(trip: Trip, onPro: () -> Unit) {
    if (trip.hasArrived || trip.statusValue == "Cancelled") return
    val store = LocalAppStore.current
    val center = LiveUpdateCenter
    val notifications = rememberNotificationAccess()
    var problem by rememberSaveable { mutableStateOf<StartProblem?>(null) }

    val locked = !store.hasPro(trip.id)
    val active = center.isActive(trip.id)
    val planned = center.isPlanned(trip.id)
    // Departure too far off to go live yet.
    val farOff = !trip.isLive && store.train(trip.id)?.let { train ->
        val now = Instant.now()
        val item = WidgetTrain.make(train = train, fromCode = trip.fromCode, toCode = trip.toCode, now = now)
        item.departure - now.timeIntervalSince1970 > LiveUpdateCenter.lead
    } == true
    val on = active || (farOff && planned)

    // Says only what will happen: the server's part only once it has confirmed it.
    val note = when {
        active && center.followedByServer(trip.id) -> "Updates as the train moves, even with Trainy closed."
        active -> "Updates as the train moves while Trainy is open."
        farOff && planned && !center.isEnabled -> "Live updates are off for Trainy in Settings."
        farOff && planned && center.startsRemotely(trip.id) -> "Goes live by itself about 3 hours before departure."
        farOff && planned -> "Goes live if you open Trainy in the 3 hours before departure."
        else -> "Follow this train from your status bar and lock screen."
    }

    fun toggle() {
        when {
            locked -> onPro()
            active -> center.stop(trip.id)
            // Too early to go live; the server (or the app, if open) starts it when due.
            farOff -> if (planned) center.cancelPlan(trip.id) else center.plan(trip.id)
            else -> {
                val train = store.train(trip.id)
                if (train != null && center.start(trip, train)) return
                when {
                    center.isEnabled -> problem = StartProblem.failed
                    // Never asked yet: the permission dialog, then the switch again.
                    !notifications.isEnabled && !notifications.isDenied -> notifications.ask()
                    else -> problem = StartProblem.disabled
                }
            }
        }
    }

    val shape = RoundedCornerShape(20.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .then(
                if (locked) Modifier.clickable(role = Role.Button, onClickLabel = "Open Trainy Pro", onClick = ::toggle)
                else Modifier.toggleable(value = on, role = Role.Switch, onValueChange = { toggle() })
            )
            .semantics { if (locked) stateDescription = "Trainy Pro" }
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.ScreenLockPortrait, null, tint = TrainyColors.Yellow, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text("Live on lock screen", style = MaterialTheme.typography.titleMedium)
            Text(note, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        if (locked) ProTag() else Switch(checked = on, onCheckedChange = null)
    }

    problem?.let { shown ->
        AlertDialog(
            onDismissRequest = { problem = null },
            title = { Text(shown.title) },
            text = { Text(shown.message) },
            confirmButton = {
                if (shown == StartProblem.disabled) {
                    TextButton(onClick = { problem = null; notifications.openSettings() }) { Text("Open Settings") }
                } else {
                    TextButton(onClick = { problem = null }) { Text("OK") }
                }
            },
            dismissButton = if (shown == StartProblem.disabled) ({ TextButton(onClick = { problem = null }) { Text("Not now") } }) else null,
        )
    }
}

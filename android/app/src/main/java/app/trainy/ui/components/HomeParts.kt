package app.trainy.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.SyncProblem
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.trainy.core.Trip
import app.trainy.store.LocalAppStore
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import kotlin.math.PI
import kotlin.math.sin

// Shared pieces of the Home & train screens (iOS HomeView.swift, ProGate.swift,
// SwipeToDelete.swift and the Trip helpers of TrainDetailView.swift).

// MARK: Trip helpers

/** The station whose board matters right now: where you get off once moving, where you board before that. */
val Trip.boardStationCode: String get() = if (isLive) toCode else fromCode
val Trip.boardStationName: String get() = if (isLive) toStation else fromStation

/** The rake without the locomotive. */
val Trip.coaches: List<String> get() = formation.filter { it != "ENG" }

/**
 * Your coach's place in the rake counted from the engine (1 is right behind
 * it), the same wherever it is shown.
 */
val Trip.coachPosition: Int?
    get() {
        val coach = seat?.coach ?: return null
        val index = coaches.indexOf(coach)
        return if (index >= 0) index + 1 else null
    }

// MARK: Progress

/**
 * The wavy live progress line (Figma 01/02): a wave up to where the train is,
 * a flat track after it and a stop dot at the end, like the M3 expressive
 * wavy linear indicator.
 */
@Composable
fun WavyProgress(progress: Float, modifier: Modifier = Modifier) {
    val wave = MaterialTheme.colorScheme.primary
    val track = MaterialTheme.colorScheme.secondaryContainer
    val value = progress.coerceIn(0f, 1f)
    Canvas(
        modifier
            .fillMaxWidth()
            .height(12.dp)
            .semantics { progressBarRangeInfo = ProgressBarRangeInfo(value, 0f..1f) },
    ) {
        val stroke = 4.dp.toPx()
        val gap = 6.dp.toPx()
        val amplitude = 3.dp.toPx()
        val wavelength = 22.dp.toPx()
        val mid = size.height / 2
        val waveEnd = (size.width * value).coerceAtLeast(stroke)

        val path = Path().apply {
            moveTo(stroke / 2, mid)
            var x = stroke / 2
            val step = 1.dp.toPx()
            while (x < waveEnd - stroke / 2) {
                x = (x + step).coerceAtMost(waveEnd - stroke / 2)
                lineTo(x, mid + amplitude * sin(2 * PI * x / wavelength).toFloat())
            }
        }
        drawPath(path, wave, style = Stroke(width = stroke, cap = StrokeCap.Round))

        val trackStart = waveEnd + gap
        val dot = stroke / 2
        if (trackStart < size.width - dot * 2) {
            drawLine(track, Offset(trackStart, mid), Offset(size.width - dot, mid), strokeWidth = stroke, cap = StrokeCap.Round)
        }
        // The stop indicator at the end of the line.
        drawCircle(wave, radius = dot, center = Offset(size.width - dot, mid))
    }
}

// MARK: Pro

/**
 * Stands in for a locked Pro section: what it is, one line on what it
 * gives, and a button that opens Trainy Pro.
 */
@Composable
fun ProTeaser(icon: ImageVector, title: String, detail: String, onClick: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, TrainyColors.Yellow.copy(alpha = 0.25f), shape)
            .clickable(onClickLabel = "Open Trainy Pro", onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = "$title, Trainy Pro. $detail" }
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(36.dp).clip(RoundedCornerShape(10.dp)).background(TrainyColors.Yellow),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(20.dp)) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.width(6.dp))
                Icon(Icons.Rounded.Lock, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        Text(
            "Pro",
            modifier = Modifier.clip(CircleShape).background(TrainyColors.Yellow).padding(horizontal = 12.dp, vertical = 6.dp),
            color = TrainyColors.OnYellow,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Bold,
        )
    }
}

// MARK: Banners and empty lists

/**
 * Shown when the trains on screen are old or missing: offline, or the server
 * is up but some trains could not be loaded. Says how old the oldest reading
 * is. Tapping it tries again. (Figma 26 look.)
 */
@Composable
fun StaleBanner(modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    if (!(store.isOffline || store.refreshFailed || store.staleSince != null)) return
    val scope = rememberCoroutineScope()
    val prefix = if (store.isOffline) "Offline" else "Couldn't refresh"
    val since = store.staleSince
    val message = if (since == null) {
        if (store.isOffline) "$prefix · showing the last update" else "Couldn't load your trains"
    } else {
        val age = ageText(since)
        if (age == "now") "$prefix · updated just now" else "$prefix · last update $age"
    }
    Banner(
        icon = if (store.isOffline) Icons.Rounded.WifiOff else Icons.Rounded.SyncProblem,
        message = message,
        action = "Retry",
        modifier = modifier,
        onClick = { scope.launch { store.refresh() } },
    )
}

/** Shown when nothing was ever loaded and Trainy can't be reached. */
@Composable
fun OfflineBanner(retry: () -> Unit, modifier: Modifier = Modifier) {
    Banner(Icons.Rounded.WifiOff, "Offline · showing the last update", "Retry", modifier, onClick = retry)
}

/** The tonal one-line banner of Figma 26: icon, message, a text action on the right. */
@Composable
fun Banner(
    icon: ImageVector,
    message: String,
    action: String,
    modifier: Modifier = Modifier,
    iconTint: Color = TrainyColors.Late,
    onClick: () -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.secondaryContainer)
            .clickable(onClickLabel = action, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = iconTint, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSecondaryContainer, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Text(action, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
    }
}

/** Shown where a list would be when there is nothing in it yet. */
@Composable
fun EmptyState(
    icon: ImageVector,
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    actionTitle: String? = null,
    action: (() -> Unit)? = null,
) {
    Column(
        modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(32.dp))
        Text(title, style = MaterialTheme.typography.titleMedium)
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        if (actionTitle != null && action != null) {
            Button(onClick = action, modifier = Modifier.padding(top = 4.dp)) { Text(actionTitle) }
        }
    }
}

/** "now", "5m ago", "3h ago", "Yesterday", "4d ago" (iOS `AlertsView.age(of:)`). */
fun ageText(date: Instant, now: Instant = Instant.now()): String {
    val seconds = Duration.between(date, now).seconds
    return when {
        seconds < 60 -> "now"
        seconds < 3600 -> "${seconds / 60}m ago"
        seconds < 86_400 -> "${seconds / 3600}h ago"
        seconds < 172_800 -> "Yesterday"
        else -> "${seconds / 86_400}d ago"
    }
}

// MARK: Swipe to remove

/**
 * Swipe a row towards the start to remove it (Figma 22): the row slides away
 * over a red "Remove" panel. A swipe past the threshold asks [onRemove]; the
 * row springs back, so the caller can confirm first and the row only goes
 * when the list drops it. Also offered as an accessibility action.
 */
@Composable
fun SwipeToRemove(
    label: String,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
    shape: RoundedCornerShape = RoundedCornerShape(16.dp),
    content: @Composable () -> Unit,
) {
    val state = rememberSwipeToDismissBoxState()
    LaunchedEffect(state.currentValue) {
        if (state.currentValue == SwipeToDismissBoxValue.EndToStart) {
            onRemove()
            state.reset()
        }
    }
    SwipeToDismissBox(
        state = state,
        enableDismissFromStartToEnd = false,
        modifier = modifier.semantics {
            customActions = listOf(CustomAccessibilityAction(label) { onRemove(); true })
        },
        backgroundContent = {
            if (state.dismissDirection == SwipeToDismissBoxValue.EndToStart) {
                Box(Modifier.fillMaxSize().clearAndSetSemantics {}, contentAlignment = Alignment.CenterEnd) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(start = 8.dp)
                            .clip(shape)
                            .background(MaterialTheme.colorScheme.errorContainer)
                            .padding(end = 24.dp),
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(Icons.Rounded.Delete, null, tint = MaterialTheme.colorScheme.onErrorContainer)
                            Text("Remove", color = MaterialTheme.colorScheme.onErrorContainer, style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
        },
    ) { content() }
}

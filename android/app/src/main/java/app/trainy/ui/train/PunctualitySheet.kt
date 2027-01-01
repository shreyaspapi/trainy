package app.trainy.ui.train

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.Punctuality
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.FitText
import app.trainy.ui.components.InlineMessage
import app.trainy.ui.components.LoadingRow
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TileRow
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.theme.TrainyColors

/**
 * How late this train usually runs (Figma 17), port of `PunctualityView`:
 * the average delay at your destination, delay by station, the last runs and
 * any disruptions. Loads from the server when it opens; says why when it can't.
 */
@Composable
fun PunctualitySheet(trip: Trip, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    var data by remember { mutableStateOf<Punctuality?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var isSample by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var reloads by remember { mutableIntStateOf(0) }

    LaunchedEffect(trip.number, reloads) {
        loading = true
        val result = store.punctuality(number = trip.number)
        data = result.value
        message = result.message
        isSample = result.isSample
        loading = false
    }

    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(tr("Punctuality"), onClose = close, subtitle = tr("%@ %@ · Recent runs", trip.number, trip.name))
        val loaded = data
        when {
            loaded != null -> PunctualityContent(trip, loaded, isSample)
            loading -> LoadingRow(tr("Loading delay history…"))
            else -> InlineMessage(message ?: tr("No delay history for this train yet."), retry = { reloads++ })
        }
    }
}

@Composable
private fun PunctualityContent(trip: Trip, data: Punctuality, isSample: Boolean) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val maxDelay = maxOf(1, data.stations.maxOfOrNull { it.minutes } ?: 1)
    val slowest = data.stations.maxByOrNull { it.minutes }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (isSample) {
            Text(
                tr("Sample figures. Connect to the Trainy server for this train's real history."),
                style = MaterialTheme.typography.bodySmall,
                color = muted,
            )
        }

        TrainyCard {
            Text(tr("Average arrival delay at %@", trip.toStation), style = MaterialTheme.typography.bodyMedium, color = muted)
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("${data.averageDelay}", fontSize = 52.sp, lineHeight = 56.sp, modifier = Modifier.alignByBaseline())
                Text(
                    if (data.averageDelay == 0) tr("min · on time") else tr("min late"),
                    style = MaterialTheme.typography.titleLarge,
                    color = muted,
                    modifier = Modifier.alignByBaseline(),
                )
            }
        }

        TileRow(
            tr("On time") to (data.onTimePercent?.let { "$it%" } ?: "–"),
            tr("Runs shown") to "${data.lastRuns.size}",
            tr("Slowest stop") to (slowest?.name ?: "–"),
        )

        if (data.stations.isNotEmpty()) {
            TrainyCard {
                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(tr("Average delay by station"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        Text(tr("on arrival"), style = MaterialTheme.typography.bodyMedium, color = muted)
                    }
                    for (item in data.stations) {
                        Row(
                            Modifier.clearAndSetSemantics { contentDescription = tr("%@, %lld minutes late on average", item.name, item.minutes) },
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            FitText(item.name, MaterialTheme.typography.bodyMedium, minScale = 0.8f, modifier = Modifier.width(110.dp))
                            BoxWithConstraints(Modifier.weight(1f).height(18.dp), contentAlignment = Alignment.CenterStart) {
                                val width = maxOf(6.dp, maxWidth * (item.minutes.toFloat() / maxDelay))
                                Box(Modifier.width(width).height(8.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                            }
                            Text(
                                tr("%lld min", item.minutes),
                                style = MaterialTheme.typography.bodyMedium,
                                color = muted,
                                textAlign = TextAlign.End,
                                modifier = Modifier.width(58.dp),
                            )
                        }
                    }
                }
            }
        }

        if (data.lastRuns.isNotEmpty()) {
            TrainyCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(tr("Last %lld runs", data.lastRuns.size), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        FitText(tr("minutes late at destination"), MaterialTheme.typography.bodyMedium, color = muted, minScale = 0.8f)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        for (run in data.lastRuns) {
                            Column(
                                Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                                    .padding(vertical = 8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(1.dp),
                            ) {
                                FitText(
                                    run.delay,
                                    MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                    color = if (isVeryLate(run.delay)) TrainyColors.Late else MaterialTheme.colorScheme.onSurface,
                                )
                                Text(run.day, style = MaterialTheme.typography.labelSmall, color = muted, maxLines = 1)
                            }
                        }
                    }
                }
            }
        }

        if (data.disruptions.isEmpty()) {
            Disruption(tr("No disruptions reported"), tr("Cancellations and diversions show up here."), calm = true)
        } else {
            for (item in data.disruptions) {
                Disruption(item.title, item.detail, calm = item.title.lowercase().startsWith("no "))
            }
        }
    }
}

/** A run 15 or more minutes late is drawn in the late colour (Figma 17: "+22", "+31"). */
private fun isVeryLate(delay: String): Boolean =
    delay.filter { it.isDigit() }.toIntOrNull()?.let { it >= 15 && !delay.startsWith("-") } ?: false

@Composable
private fun Disruption(title: String, detail: String, calm: Boolean) {
    TrainyCard {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                if (calm) Icons.Rounded.CheckCircle else Icons.Rounded.Warning,
                contentDescription = null,
                tint = if (calm) TrainyColors.OnTime else TrainyColors.Late,
                modifier = Modifier.size(26.dp),
            )
            Column {
                Text(title, style = MaterialTheme.typography.bodyLarge)
                Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

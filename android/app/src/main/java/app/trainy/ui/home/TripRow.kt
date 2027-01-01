package app.trainy.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.SouthEast
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import app.trainy.core.StatusKind
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.ui.components.WavyProgress
import app.trainy.ui.components.statusColor
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.theme.TrainyType

/**
 * One followed train in My Trains (Figma 01, train-row): the countdown on the
 * left; train, status, the two cities and both ends on the right; and, while
 * the train runs, the wavy progress line with where it is and the next stop.
 *
 * Draws no background, so the list (and widgets, the foldable cover) can put
 * it on their own card.
 */
@Composable
fun TripRow(trip: Trip, modifier: Modifier = Modifier) {
    val accent = if (trip.statusKind == StatusKind.warn || trip.statusKind == StatusKind.bad) TrainyColors.Late else TrainyColors.OnTime
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(modifier.fillMaxWidth().padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.width(72.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(trip.countdownBig, style = TrainyType.countdown, maxLines = 1)
            Text(trip.countdownSmall.uppercase(), style = TrainyType.overline, color = secondary, maxLines = 1)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Train, null, tint = secondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    "${trip.number} · ${trip.shortName}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = secondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(4.dp))
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = secondary)) { append(trip.statusLabel) }
                        append(" ")
                        withStyle(SpanStyle(color = statusColor(trip.statusKind), fontWeight = FontWeight.Medium)) { append(trip.statusValue) }
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                )
            }
            Text(
                "${trip.fromCity} → ${trip.toCity}",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                EndpointLabel(departing = true, code = trip.fromCode, time = trip.dep, color = accent)
                EndpointLabel(departing = false, code = trip.toCode, time = trip.arr, color = accent)
            }
            if (trip.isLive) {
                WavyProgress(trip.progress.toFloat(), Modifier.padding(top = 6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Spacer(Modifier.size(6.dp).clip(CircleShape).background(TrainyColors.OnTime))
                    Spacer(Modifier.width(5.dp))
                    Text(
                        if (trip.liveText.isEmpty()) tr("LIVE") else tr("LIVE · %@", trip.liveText),
                        style = MaterialTheme.typography.labelMedium,
                        color = TrainyColors.OnTime,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Text(trip.nextText, style = MaterialTheme.typography.bodySmall, color = secondary, maxLines = 1)
                }
            }
        }
    }
}

/** "↗ MMCT 17:00": one end of a trip, the arrow and time in the status accent. */
@Composable
internal fun EndpointLabel(departing: Boolean, code: String, time: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(if (departing) Icons.Rounded.NorthEast else Icons.Rounded.SouthEast, null, tint = color, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(code, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
        Spacer(Modifier.width(5.dp))
        Text(time, style = MaterialTheme.typography.bodyLarge, color = color)
    }
}

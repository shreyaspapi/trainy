package app.trainy.ui.train

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.selection.toggleable
import app.trainy.core.Trip
import app.trainy.core.rounded
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.Pill
import app.trainy.ui.components.ProgressBar
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TileRow
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.statusColor
import app.trainy.ui.theme.TrainyColors

/**
 * The PNR's ticket (Figma 15), port of `TicketView`: the journey with the
 * chart state, the chance a waitlisted ticket confirms, each passenger's
 * booked and current status, fare, and the switch for status alerts.
 */
@Composable
fun TicketSheet(trip: Trip, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(tr("Ticket"), onClose = close, subtitle = tr("PNR %@", trip.pnr))
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TrainyCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Train, contentDescription = null, tint = muted, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "${trip.number} · ${trip.name}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = muted,
                            maxLines = 1,
                            modifier = Modifier.weight(1f),
                        )
                        Pill(
                            if (trip.chartPrepared) tr("Chart prepared") else tr("Chart not prepared"),
                            color = if (trip.chartPrepared) TrainyColors.OnTime else TrainyColors.Late,
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Endpoint(trip.fromCode, trip.fromStation, "${trip.depDay} ${trip.dep}", Alignment.Start, Modifier.weight(1f))
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Icon(Icons.Rounded.Train, contentDescription = null, tint = TrainyColors.Route, modifier = Modifier.size(20.dp))
                            Text(trip.duration, style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold))
                            Text(trip.distance, style = MaterialTheme.typography.labelSmall, color = muted)
                        }
                        Endpoint(trip.toCode, trip.toStation, "${trip.arrDay} ${trip.arr}", Alignment.End, Modifier.weight(1f))
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Text(
                        trip.seat?.let { "${trip.date} · ${it.className}" } ?: trip.date,
                        style = MaterialTheme.typography.bodySmall,
                        color = muted,
                    )
                }
            }

            trip.confirmChance?.let { chance ->
                val likely = chance >= 0.6
                val color = if (likely) TrainyColors.OnTime else TrainyColors.Late
                TrainyCard {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(tr("Confirmation chance"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                            Text(
                                "${(chance * 100).rounded().toInt()}%",
                                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
                                color = color,
                            )
                        }
                        ProgressBar(chance, color = color)
                        Text(
                            if (likely) tr("Likely to confirm before the chart is prepared") else tr("May not confirm. Consider a backup"),
                            style = MaterialTheme.typography.bodySmall,
                            color = muted,
                        )
                    }
                }
            }

            if (trip.passengers.isNotEmpty()) {
                TrainyCard(contentPadding = PaddingValues(0.dp)) {
                    trip.passengers.forEachIndexed { index, passenger ->
                        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(passenger.name, style = MaterialTheme.typography.bodyLarge)
                                Text(passenger.booked, style = MaterialTheme.typography.bodySmall, color = muted)
                            }
                            Pill(passenger.current, color = statusColor(passenger.kind))
                        }
                        if (index < trip.passengers.lastIndex) {
                            HorizontalDivider(Modifier.padding(start = 16.dp), color = MaterialTheme.colorScheme.outlineVariant)
                        }
                    }
                }
            }

            TileRow(tr("Fare") to trip.fare, tr("Boarding") to trip.fromCode, tr("Platform") to trip.depPlatform)

            TrainyCard {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .toggleable(value = store.notifyChart, role = Role.Switch, onValueChange = { store.notifyChart = it }),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("Status alerts"), style = MaterialTheme.typography.bodyLarge)
                        Text(tr("Waitlist moves, chart, coach & berth"), style = MaterialTheme.typography.bodySmall, color = muted)
                    }
                    Switch(checked = store.notifyChart, onCheckedChange = null)
                }
            }
        }
    }
}

/** One end of the journey: big station code, station name, day and time. */
@Composable
private fun Endpoint(code: String, name: String, time: String, alignment: Alignment.Horizontal, modifier: Modifier = Modifier) {
    val align = if (alignment == Alignment.End) TextAlign.End else TextAlign.Start
    Column(modifier, horizontalAlignment = alignment, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(code, style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold), textAlign = align)
        Text(name, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, textAlign = align)
        Text(time, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), textAlign = align)
    }
}

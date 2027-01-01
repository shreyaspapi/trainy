package app.trainy.ui.train

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.trainy.core.Seat
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.ui.components.BayView
import app.trainy.ui.components.CoachStrip
import app.trainy.ui.components.FitText
import app.trainy.ui.components.Overline
import app.trainy.ui.components.PlatformHero
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TileRow
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.coachPosition
import app.trainy.ui.components.coaches
import app.trainy.ui.components.isSeatingClass
import app.trainy.ui.components.statusColor
import app.trainy.ui.panel.LocalPanelLayout

/**
 * Platform number, where to stand, and the berth inside its bay (Figma 04),
 * port of `BoardingView`. Before the train leaves it is about boarding at your
 * station; once it is live, about arriving at your destination.
 *
 * On a wide window (an unfolded foldable, Figma 69) that station's live board
 * sits in a second column beside it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BoardingSheet(trip: Trip, onDismiss: () -> Unit) {
    val arriving = trip.isLive
    val station = if (arriving) trip.toStation else trip.fromStation
    val stationCode = if (arriving) trip.toCode else trip.fromCode
    val wide = LocalPanelLayout.current.isSide

    TrainySheet(onDismiss = onDismiss, sheetMaxWidth = if (wide) 1040.dp else BottomSheetDefaults.SheetMaxWidth) { close ->
        SheetHeader(
            title = if (arriving) tr("Arriving") else tr("Boarding"),
            onClose = close,
            subtitle = "${trip.number} ${trip.name} · $station",
        )
        if (wide) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                BoardingContent(trip, Modifier.weight(1f))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Overline(if (arriving) tr("%@ · Arrivals", station) else tr("%@ · Departures", station), Modifier.padding(top = 4.dp))
                    StationBoardContent(stationCode, initialMode = if (arriving) 1 else 0, showsModes = false)
                }
            }
        } else {
            BoardingContent(trip)
        }
    }
}

@Composable
private fun BoardingContent(trip: Trip, modifier: Modifier = Modifier) {
    val arriving = trip.isLive
    val station = if (arriving) trip.toStation else trip.fromStation
    val platform = if (arriving) trip.arrPlatform else trip.depPlatform
    val muted = MaterialTheme.colorScheme.onSurfaceVariant

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TrainyCard {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                PlatformHero(platform)
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    FitText(trip.headline, MaterialTheme.typography.titleLarge, minScale = 0.8f)
                    Text(
                        "${if (arriving) trip.arr else trip.dep} · ${if (arriving) trip.statusValue else tr("Scheduled")}",
                        style = MaterialTheme.typography.bodyLarge,
                        color = if (arriving) statusColor(trip.statusKind) else muted,
                    )
                    FitText(
                        if (platform == "–") tr("Platform not announced yet") else tr("%@ · Platform %@", station, platform),
                        MaterialTheme.typography.bodyMedium,
                        color = muted,
                        minScale = 0.8f,
                    )
                }
            }
        }

        TrainyCard {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("Where to stand"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    trip.coachPosition?.let { position ->
                        Text(
                            tr("Coach %lld of %lld from engine", position, trip.coaches.size),
                            style = MaterialTheme.typography.bodyMedium,
                            color = muted,
                        )
                    }
                }
                if (trip.formation.isEmpty()) {
                    Text(tr("The coach order for this train is not available yet."), style = MaterialTheme.typography.bodySmall, color = muted)
                } else {
                    CoachStrip(trip.formation, highlight = trip.seat?.coach)
                }
            }
        }

        val seat = trip.seat
        if (seat != null) SeatCards(seat) else {
            TrainyCard {
                Text(tr("Seat not assigned yet"), style = MaterialTheme.typography.titleMedium)
                Text(
                    tr("Your coach and berth appear here once the ticket is confirmed or the chart is prepared."),
                    style = MaterialTheme.typography.bodySmall,
                    color = muted,
                )
            }
        }

        Text(
            tr("Platforms can change. Trainy adds an alert when yours does."),
            style = MaterialTheme.typography.bodyMedium,
            color = muted,
        )
    }
}

/** Coach, berth and class, then the bay around a berth (sleeper classes) or the seat (chair cars). */
@Composable
private fun SeatCards(seat: Seat) {
    val seated = isSeatingClass(seat.classCode)
    val accent = MaterialTheme.colorScheme.primary
    TileRow(tr("Coach") to seat.coach, (if (seated) tr("Seat") else tr("Berth")) to "${seat.berth}", tr("Class") to seat.className)
    if (!seated) {
        TrainyCard {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(tr("Your bay"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Text(
                        if (seat.berthType.isEmpty()) tr("Berth %lld", seat.berth) else tr("Berth %lld · %@", seat.berth, seat.berthType),
                        style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                        color = accent,
                    )
                }
                BayView(seat)
            }
        }
    } else if (seat.berthType.isNotEmpty()) {
        // Chair cars have seats in rows, not bays: nothing to draw.
        TrainyCard {
            Text(tr("Your seat"), style = MaterialTheme.typography.titleMedium)
            Text(
                tr("Seat %lld · %@", seat.berth, seat.berthType),
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                color = accent,
            )
        }
    }
}

package app.trainy.ui.train

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.trainy.core.Format
import app.trainy.core.Passing
import app.trainy.core.PassingState
import app.trainy.core.PassingStation
import app.trainy.core.Stop
import app.trainy.core.StopState
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.ui.components.CoachStrip
import app.trainy.ui.components.FitText
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TileRow
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.coaches
import app.trainy.ui.components.statusColor
import app.trainy.ui.theme.TrainyColors

/**
 * The whole journey of a train (Figma 03, 19, 20), port of `JourneyTimelineView`.
 *
 * Three tabs: the timeline of stops, with the stations the train runs through
 * without stopping folded into "N stations without a stop" between them (tap
 * to list them) and the train's live position on the leg it is running; the
 * coach order with your seat; and the trip's figures.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JourneyTimelineSheet(trip: Trip, onDismiss: () -> Unit) {
    var section by rememberSaveable { mutableIntStateOf(0) }
    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(tr("Journey"), onClose = close, subtitle = "${trip.number} · ${trip.name}")
        PrimaryTabRow(
            selectedTabIndex = section,
            containerColor = Color.Transparent,
            divider = { HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant) },
        ) {
            listOf(tr("Timeline"), tr("Coaches"), tr("Details")).forEachIndexed { index, title ->
                Tab(
                    selected = section == index,
                    onClick = { section = index },
                    text = { Text(title) },
                    selectedContentColor = MaterialTheme.colorScheme.primary,
                    unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.height(16.dp))
        when (section) {
            0 -> Timeline(trip)
            1 -> Coaches(trip)
            else -> Details(trip)
        }
    }
}

// MARK: Tabs

@Composable
private fun Timeline(trip: Trip) {
    /** Indexes of the stops whose stations without a stop are shown in full. */
    var openGroups by remember(trip.id) { mutableStateOf(emptySet<Int>()) }
    Column(Modifier.fillMaxWidth().animateContentSize(spring(stiffness = 600f))) {
        trip.stops.forEachIndexed { index, stop ->
            StopRow(stop, isFirst = index == 0, isLast = index == trip.stops.lastIndex)
            val onThisLeg = trip.isLive && stop.state == StopState.departed &&
                index + 1 < trip.stops.size && trip.stops[index + 1].state == StopState.next
            val rows = Passing.rows(stop.passing, expanded = index in openGroups, showsLive = onThisLeg)
            for (row in rows) {
                when (row) {
                    is Passing.Row.toggle -> PassingToggleRow(
                        count = row.count,
                        expanded = row.expanded,
                        done = stop.state == StopState.departed,
                        onClick = { openGroups = if (row.expanded) openGroups - index else openGroups + index },
                    )
                    is Passing.Row.station -> PassingStationRow(stop.passing[row.index], highlighted = row.highlighted)
                    Passing.Row.livePosition -> LivePositionRow(
                        if (trip.speed == "–") trip.liveText else "${trip.liveText} · ${trip.speed}",
                    )
                }
            }
        }
    }
}

@Composable
private fun Coaches(trip: Trip) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        TrainyCard {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(tr("Coach order"), style = MaterialTheme.typography.titleMedium)
                if (trip.formation.isEmpty()) {
                    Text(
                        tr("The coach order for this train is not available yet."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    CoachStrip(trip.formation, highlight = trip.seat?.coach)
                }
                Text(
                    tr("Engine at the front. Order is the same at every station unless the train reverses."),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        trip.seat?.let { seat ->
            TileRow(tr("Coach") to seat.coach, tr("Berth") to "${seat.berth}", tr("Class") to seat.className)
        }
    }
}

@Composable
private fun Details(trip: Trip) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        TileRow(tr("Distance") to trip.distance, tr("Duration") to trip.duration)
        TileRow(tr("Stops") to "${trip.stops.size}", tr("Coaches") to if (trip.formation.isEmpty()) "–" else "${trip.coaches.size}")
        TileRow(tr("Departs") to "${trip.fromCode} ${trip.dep}", tr("Arrives") to "${trip.toCode} ${trip.arr}")
    }
}

// MARK: Rows

private val TimeWidth = 62.dp
private val RailWidth = 20.dp
private val RowGap = 12.dp

/** The line colour of a covered part of the route, and of one still ahead. */
@Composable
private fun railColor(done: Boolean): Color =
    if (done) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.3f)

/**
 * The 2dp timeline line down the middle of a [RailWidth] column: [top] down to
 * [split], [bottom] below it. Transparent draws nothing (first and last stop).
 */
private fun Modifier.rail(top: Color, bottom: Color, split: Dp? = null): Modifier = drawBehind {
    val x = size.width / 2
    val width = 2.dp.toPx()
    val at = split?.toPx() ?: (size.height / 2)
    if (top != Color.Transparent) drawLine(top, Offset(x, 0f), Offset(x, at), width)
    if (bottom != Color.Transparent) drawLine(bottom, Offset(x, at), Offset(x, size.height), width)
}

/** A stop: time and delay, the dot on the line, name with code, platform and distance, and when it is due. */
@Composable
private fun StopRow(stop: Stop, isFirst: Boolean, isLast: Boolean) {
    val done = stop.state == StopState.departed
    Row(Modifier.fillMaxWidth().height(62.dp), horizontalArrangement = Arrangement.spacedBy(RowGap)) {
        Column(Modifier.width(TimeWidth), horizontalAlignment = Alignment.End) {
            // "12:25 am" when 12-hour times are picked: shrink rather than cut.
            FitText(stop.time, MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum", textAlign = TextAlign.End))
            FitText(stop.delay, MaterialTheme.typography.bodySmall.copy(textAlign = TextAlign.End), color = statusColor(stop.delayKind))
        }
        Box(
            Modifier
                .width(RailWidth)
                .fillMaxHeight()
                .rail(
                    top = if (isFirst) Color.Transparent else railColor(done),
                    bottom = if (isLast) Color.Transparent else railColor(done),
                    split = 11.dp,
                ),
            contentAlignment = Alignment.TopCenter,
        ) { StopDot(stop.state, Modifier.padding(top = 5.dp)) }
        Column(Modifier.weight(1f)) {
            FitText(stop.name, MaterialTheme.typography.titleMedium, minScale = 0.8f)
            FitText(
                tr("%@ · Platform %@ · %@", stop.code, stop.platform, Format.km(stop.km)),
                MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                minScale = 0.8f,
            )
        }
        Text(stop.eta, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

/** Filled for a stop the train has left, a blue ring for the next one, a grey ring for the rest (Figma 03). */
@Composable
private fun StopDot(state: StopState, modifier: Modifier = Modifier) {
    val base = modifier.size(12.dp).clip(CircleShape)
    when (state) {
        StopState.departed -> Box(base.background(MaterialTheme.colorScheme.primary))
        StopState.next -> Box(base.background(MaterialTheme.colorScheme.surfaceContainerLow).border(2.dp, MaterialTheme.colorScheme.primary, CircleShape))
        StopState.upcoming -> Box(
            base.background(MaterialTheme.colorScheme.surfaceContainerLow)
                .border(2.dp, MaterialTheme.colorScheme.onSurface.copy(alpha = 0.55f), CircleShape),
        )
    }
}

/**
 * "12 stations without a stop", between two stops. Tapping it lists them.
 * @param done True when the train has left the stop above, so this part of the line is covered.
 */
@Composable
private fun PassingToggleRow(count: Int, expanded: Boolean, done: Boolean, onClick: () -> Unit) {
    val turn by animateFloatAsState(if (expanded) 180f else 0f, label = "chevron")
    val summary = Passing.summary(count)
    Row(Modifier.fillMaxWidth().height(44.dp), horizontalArrangement = Arrangement.spacedBy(RowGap), verticalAlignment = Alignment.CenterVertically) {
        Spacer(Modifier.width(TimeWidth))
        Box(Modifier.width(RailWidth).fillMaxHeight().rail(railColor(done), railColor(done)))
        Row(
            Modifier
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                .clickable(role = Role.Button, onClickLabel = if (expanded) tr("Hide these stations") else tr("Show these stations"), onClick = onClick)
                .semantics(mergeDescendants = true) {
                    contentDescription = summary
                    stateDescription = if (expanded) tr("Shown") else tr("Hidden")
                }
                .padding(start = 12.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Icon(
                Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp).rotate(turn),
            )
        }
    }
}

/**
 * A station the train runs through without stopping: smaller and quieter than
 * a stop. The next one is highlighted while the train is on its way to it.
 */
@Composable
private fun PassingStationRow(station: PassingStation, highlighted: Boolean) {
    val done = station.state == PassingState.passed
    val height = if (highlighted) 44.dp else 30.dp
    Row(
        Modifier.fillMaxWidth().height(height).semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(RowGap),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            station.time,
            style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
            color = if (highlighted) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
            modifier = Modifier.width(TimeWidth),
        )
        Box(Modifier.width(RailWidth).fillMaxHeight().rail(railColor(done), railColor(done)), contentAlignment = Alignment.Center) {
            if (highlighted) {
                Box(Modifier.size(9.dp).clip(CircleShape).background(TrainyColors.Yellow))
            } else {
                val dot = if (done) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.45f)
                Box(Modifier.size(6.dp).clip(CircleShape).background(dot))
            }
        }
        Column(Modifier.weight(1f)) {
            FitText(
                station.name,
                if (highlighted) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
                color = if (highlighted) TrainyColors.Yellow else MaterialTheme.colorScheme.onSurfaceVariant,
                minScale = 0.8f,
            )
            if (highlighted) {
                Text(tr("Next station · no stop"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Text(
            if (done) tr("Passed") else tr("Passes"),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** Where the train is now: a yellow train on the line, covered above and ahead below. */
@Composable
private fun LivePositionRow(text: String) {
    Row(
        Modifier.fillMaxWidth().height(48.dp).semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(RowGap),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(TimeWidth))
        Box(
            Modifier.width(RailWidth).fillMaxHeight().rail(railColor(true), railColor(false)),
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(26.dp).clip(CircleShape).background(TrainyColors.Yellow), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Train, contentDescription = null, tint = TrainyColors.OnYellow, modifier = Modifier.size(16.dp))
            }
        }
        Column(Modifier.weight(1f)) {
            FitText(text, MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = TrainyColors.Yellow, minScale = 0.8f)
            Text(tr("Live position"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

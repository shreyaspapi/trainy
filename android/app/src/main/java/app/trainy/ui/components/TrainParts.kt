package app.trainy.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.BoardRow
import app.trainy.core.IST
import app.trainy.core.Seat
import app.trainy.core.TrainResult
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.theme.TrainyColors
import app.trainy.core.tr
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant

// Pieces shared by the train detail sheets (journey, boarding, ticket,
// punctuality, station board) and reused by the train panel, search and
// alerts. Ports of the building blocks in Theme.swift, CoachStrip/BayView,
// and the follow prompt of StationBoardView.swift. `Trip.coaches` and
// `Trip.coachPosition` live in HomeParts.kt; `shareText` in PassportParts.kt.

// MARK: Text

/**
 * One line of text that shrinks (down to [minScale] of its size) rather than
 * being cut, like SwiftUI's `lineLimit(1).minimumScaleFactor(…)`.
 */
@Composable
fun FitText(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    minScale: Float = 0.7f,
) {
    val resolved = style.copy(
        color = when {
            color != Color.Unspecified -> color
            style.color != Color.Unspecified -> style.color
            else -> LocalContentColor.current
        },
    )
    val max = resolved.fontSize.takeIf { it.isSp } ?: 16.sp
    BasicText(
        text = text,
        modifier = modifier,
        style = resolved,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        autoSize = TextAutoSize.StepBased(minFontSize = (max.value * minScale).sp, maxFontSize = max, stepSize = 0.5.sp),
    )
}

// MARK: Building blocks (Theme.swift)

/** A small labelled value in its own card ("Coach B4", "Fare ₹2,385"). Use several in a row with `Modifier.weight(1f)`. */
@Composable
fun Tile(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        FitText(value, MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum"))
    }
}

/** A row of [Tile]s sharing the width equally. */
@Composable
fun TileRow(vararg tiles: Pair<String, String>, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for ((label, value) in tiles) Tile(label, value, Modifier.weight(1f))
    }
}

/** A short coloured status tag ("Chart not prepared", "WL 12", "CNF"). */
@Composable
fun Pill(text: String, color: Color, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(color.copy(alpha = 0.2f))
            .padding(horizontal = 9.dp, vertical = 3.dp),
        color = color,
        style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
        maxLines = 1,
    )
}

/** A rounded progress bar on a faint track; [value] is 0…1. */
@Composable
fun ProgressBar(value: Double, modifier: Modifier = Modifier, color: Color = TrainyColors.Route) {
    Box(
        modifier
            .fillMaxWidth()
            .height(6.dp)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.14f)),
    ) {
        Box(
            Modifier
                .fillMaxHeight()
                .fillMaxWidth(value.coerceIn(0.0, 1.0).toFloat())
                .clip(CircleShape)
                .background(color),
        )
    }
}

/** The big yellow platform square of the Boarding sheet: "PLATFORM" over the number. */
@Composable
fun PlatformHero(number: String, modifier: Modifier = Modifier, size: Dp = 96.dp) {
    Column(
        modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.23f))
            .background(TrainyColors.Yellow)
            .clearAndSetSemantics { contentDescription = tr("Platform %@", number) },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            tr("PLATFORM"),
            color = TrainyColors.OnYellowSoft,
            fontSize = (size.value * 0.115f).sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.5.sp,
            lineHeight = (size.value * 0.13f).sp,
        )
        FitText(
            number,
            TextStyle(fontSize = (size.value * 0.56f).sp, fontWeight = FontWeight.Bold, lineHeight = (size.value * 0.6f).sp),
            color = TrainyColors.OnYellow,
            minScale = 0.5f,
            modifier = Modifier.padding(horizontal = 6.dp),
        )
    }
}

// MARK: Loading and messages

/** A spinner with a line of text, where a list is still loading. */
@Composable
fun LoadingRow(text: String, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().padding(vertical = 28.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** A plain explanation where a list would be, with a way to try again. */
@Composable
fun InlineMessage(text: String, modifier: Modifier = Modifier, retry: (() -> Unit)? = null) {
    Column(
        modifier.fillMaxWidth().padding(vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (retry != null) FilledTonalButton(onClick = retry) { Text(tr("Try again")) }
    }
}

// MARK: Coaches

/**
 * The class a coach code stands for, as Indian Railways letters them:
 * H first AC, A second AC, B third AC, M AC economy, S sleeper, C chair car,
 * E executive chair, D second sitting, G Garib Rath (3-tier AC), GS general.
 */
fun coachClass(code: String): String {
    val c = code.uppercase()
    when (c) {
        "ENG", "LOCO" -> return tr("Loco")
        "PC", "WCB" -> return tr("Pantry")
        "LPR", "EOG" -> return tr("Power")
        "VP", "VPH" -> return tr("Parcel")
        "SLR", "SLRD", "LSLRD" -> return tr("Guard")
        "GEN", "UR" -> return tr("Gen")
    }
    // Whole codes above, then the class letter the number follows.
    return when {
        c.startsWith("GS") || c.startsWith("UR") -> tr("Gen")
        c.startsWith("HA") -> "1A/2A"
        c.startsWith("HB") -> "1A/3A"
        c.startsWith("AB") -> "2A/3A"
        c.startsWith("H") -> "1A"
        c.startsWith("A") -> "2A"
        c.startsWith("B") -> "3A"
        c.startsWith("M") -> "3E"
        c.startsWith("G") -> "3A"
        c.startsWith("S") -> "SL"
        c.startsWith("C") -> "CC"
        c.startsWith("E") -> "EC"
        c.startsWith("D") -> "2S"
        else -> ""
    }
}

/**
 * The whole train at a glance (engine first, your coach in yellow), plus a
 * scrollable close-up of the coaches that opens centred on yours.
 */
@Composable
fun CoachStrip(formation: List<String>, highlight: String?, modifier: Modifier = Modifier) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth().height(10.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            formation.forEachIndexed { index, code ->
                val fill = when {
                    code == highlight -> TrainyColors.Yellow
                    index == 0 -> MaterialTheme.colorScheme.onSurface.copy(alpha = 0.85f)
                    else -> MaterialTheme.colorScheme.onSurface.copy(alpha = 0.2f)
                }
                Box(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(fill))
            }
        }
        Row(Modifier.fillMaxWidth()) {
            Text(tr("Engine · front"), style = MaterialTheme.typography.labelSmall, color = muted, modifier = Modifier.weight(1f))
            Text(tr("Rear"), style = MaterialTheme.typography.labelSmall, color = muted)
        }

        // Close-up, scrolled so your coach sits in the middle.
        val scroll = rememberScrollState()
        val density = LocalDensity.current
        var viewport by remember { mutableIntStateOf(0) }
        val cell = 50.dp
        val gap = 4.dp
        LaunchedEffect(highlight, viewport, formation) {
            val index = formation.indexOf(highlight)
            if (index < 0 || viewport == 0) return@LaunchedEffect
            val start = with(density) { ((cell + gap) * index).roundToPx() }
            val half = with(density) { (viewport - cell.roundToPx()) / 2 }
            scroll.scrollTo(start - half)
        }
        Row(
            Modifier
                .fillMaxWidth()
                .onSizeChanged { viewport = it.width }
                .horizontalScroll(scroll),
            horizontalArrangement = Arrangement.spacedBy(gap),
        ) {
            formation.forEach { code ->
                val mine = code == highlight
                Column(
                    Modifier
                        .size(cell, 52.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text(
                        code,
                        style = MaterialTheme.typography.titleSmall,
                        color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                    )
                    Text(
                        if (mine) tr("You") else coachClass(code),
                        style = MaterialTheme.typography.labelSmall,
                        color = if (mine) MaterialTheme.colorScheme.onPrimary else muted,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

/**
 * The berths around yours, laid out the way the class's bays are:
 * three tiers with side berths (SL, 3A, 3E), two tiers with side berths
 * (2A), or closed coupés and cabins with no side berths (1A).
 */
@Composable
fun BayView(seat: Seat, modifier: Modifier = Modifier) {
    val columns = bayColumns(seat)
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (column in columns) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((number, type) in column) BayCell(number, type, mine = number == seat.berth)
            }
        }
        // 1A has two columns: keep the cells the same width as in other classes.
        if (columns.size < 3) Spacer(Modifier.weight((3 - columns.size).toFloat()))
    }
}

/** Classes with seats in rows (chair cars and sitting), which have no bays. */
fun isSeatingClass(classCode: String): Boolean =
    classCode.uppercase() in setOf("CC", "EC", "2S", "FC", "VC", "VS")

private fun bayColumns(seat: Seat): List<List<Pair<Int, String>>> = when (seat.classCode.uppercase()) {
    "3A", "3E", "SL" -> {
        val base = ((seat.berth - 1) / 8) * 8
        listOf(
            listOf(base + 3 to tr("Upper"), base + 2 to tr("Middle"), base + 1 to tr("Lower")),
            listOf(base + 6 to tr("Upper"), base + 5 to tr("Middle"), base + 4 to tr("Lower")),
            listOf(base + 8 to tr("Side U"), base + 7 to tr("Side L")),
        )
    }
    "1A" -> {
        // Coupés of 2 and cabins of 4, numbered along the coach; no side berths.
        val base = ((seat.berth - 1) / 4) * 4
        listOf(
            listOf(base + 2 to tr("Upper"), base + 1 to tr("Lower")),
            listOf(base + 4 to tr("Upper"), base + 3 to tr("Lower")),
        )
    }
    else -> {
        val base = ((seat.berth - 1) / 6) * 6
        listOf(
            listOf(base + 2 to tr("Upper"), base + 1 to tr("Lower")),
            listOf(base + 4 to tr("Upper"), base + 3 to tr("Lower")),
            listOf(base + 6 to tr("Side U"), base + 5 to tr("Side L")),
        )
    }
}

@Composable
private fun BayCell(number: Int, type: String, mine: Boolean) {
    val content = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("$number", style = MaterialTheme.typography.titleSmall, color = content)
        Spacer(Modifier.width(6.dp))
        FitText(
            type,
            MaterialTheme.typography.bodySmall,
            color = if (mine) content else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
    }
}

// MARK: Following a train from a list

/**
 * A train picked from a board or from search results, waiting for the
 * user to confirm that it should be added to My Trains.
 *
 * @property date The day the train starts its journey; null means the run that
 *   is on the way now (a train on a board may have set off yesterday).
 * @property action Title of the confirm button; null when the train cannot be followed.
 */
data class FollowPrompt(
    val number: String,
    val name: String,
    val detail: String,
    val date: Instant? = null,
    val action: String? = tr("Follow in My Trains"),
) {
    companion object {
        /** A row of a station board; a cancelled train cannot be followed. */
        operator fun invoke(row: BoardRow) = FollowPrompt(
            number = row.number,
            name = row.name,
            detail = "${row.time} · ${row.place} · ${row.status}",
            action = if (row.cancelled) null else tr("Follow in My Trains"),
        )

        /**
         * A search result on [date]. A train reaching the station on day 2
         * started the day before: follow that run, not the one starting on the picked day.
         */
        operator fun invoke(result: TrainResult, date: Instant, dayTitle: String) = FollowPrompt(
            number = result.number,
            name = result.name,
            detail = "${result.times} · ${result.duration}",
            date = result.startDate?.let { IST.date(it) } ?: date,
            action = tr("Follow on %@", dayTitle),
        )
    }
}

/**
 * Port of SwiftUI's `.followPrompt($prompt)`: asks in a dialog whether to
 * follow the train, then says what happened in a second one, so neither can
 * end up scrolled out of view. Place it once next to the list that sets [prompt].
 */
@Composable
fun FollowPromptDialog(prompt: FollowPrompt?, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    var outcome by remember { mutableStateOf<Pair<String, String>?>(null) }

    suspend fun follow(item: FollowPrompt) {
        val result = try {
            val pending = store.find(train = item.number, date = item.date)
            if (store.isFollowing(pending)) {
                tr("Already in My Trains") to tr("You are already following %@.", item.name)
            } else {
                store.add(pending)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                tr("Added to My Trains") to tr("%@ %@ now shows on the My Trains tab.", item.number, item.name)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            tr("Could not add the train") to AppStore.describe(e)
        }
        // Let the first dialog finish closing before the next one opens.
        delay(400)
        outcome = result
    }

    if (prompt != null) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text("${prompt.number} ${prompt.name}") },
            text = { Text(prompt.detail) },
            confirmButton = {
                val action = prompt.action
                if (action != null) {
                    TextButton(onClick = {
                        onDismiss()
                        scope.launch { follow(prompt) }
                    }) { Text(action) }
                }
            },
            dismissButton = { TextButton(onClick = onDismiss) { Text(tr("Close")) } },
        )
    }
    outcome?.let { (title, text) ->
        AlertDialog(
            onDismissRequest = { outcome = null },
            title = { Text(title) },
            text = { Text(text) },
            confirmButton = { TextButton(onClick = { outcome = null }) { Text(tr("OK")) } },
        )
    }
}

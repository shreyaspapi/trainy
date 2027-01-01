package app.trainy.ui.train

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.trainy.core.BoardRow
import app.trainy.core.SampleData
import app.trainy.core.distantPast
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.FitText
import app.trainy.ui.components.FollowPrompt
import app.trainy.ui.components.FollowPromptDialog
import app.trainy.ui.components.InlineMessage
import app.trainy.ui.components.LoadingRow
import app.trainy.ui.components.PlatformBadge
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.statusColor
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * A station's live board for the next 4 hours (Figma 05), port of `StationBoardView`.
 * [name] may be empty; the built-in station list names the code then.
 */
@Composable
fun StationBoardSheet(code: String, name: String, onDismiss: () -> Unit) {
    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(
            title = name.ifEmpty { SampleData.stationName(code) },
            onClose = close,
            subtitle = tr("%@ · Live board · Next 4 hours", code),
        )
        StationBoardContent(code)
    }
}

/** Which trains a board lists. */
private val BoardModes get() = listOf(tr("Departures"), tr("Arrivals"), tr("All"))

/**
 * Departures and arrivals at one station. Tapping a train offers to follow it.
 * Reused by search and the Stations panel, and beside the Boarding sheet on a foldable.
 *
 * @param initialMode 0 departures, 1 arrivals, 2 both, by when they are due.
 * @param showsModes False hides the Departures / Arrivals / All chips (the side column of Figma 69).
 */
@Composable
fun StationBoardContent(
    code: String,
    modifier: Modifier = Modifier,
    initialMode: Int = 0,
    showsModes: Boolean = true,
) {
    val store = LocalAppStore.current
    var mode by rememberSaveable(code) { mutableIntStateOf(initialMode) }
    var rows by remember(code) { mutableStateOf(emptyList<BoardRow>()) }
    var message by remember { mutableStateOf<String?>(null) }
    var isSample by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var reloads by remember { mutableIntStateOf(0) }
    var prompt by remember { mutableStateOf<FollowPrompt?>(null) }

    // Restarted when another station or tab is picked, which cancels the load in flight.
    LaunchedEffect(code, mode, reloads) {
        loading = true
        var combined = emptyList<BoardRow>()
        var note: String? = null
        var sample = false
        for (arrivals in if (mode == 2) listOf(false, true) else listOf(mode == 1)) {
            val result = store.board(station = code, arrivals = arrivals)
            combined = combined + result.value
            note = note ?: result.message
            sample = sample || result.isSample
        }
        currentCoroutineContext().ensureActive()
        // By when they are due, not by the clock text: a 4-hour window can
        // cross midnight, where "00:15" would sort before "22:45".
        if (mode == 2) combined = combined.sortedBy { it.scheduledTime ?: distantPast }
        rows = combined
        message = if (combined.isEmpty()) note else null
        isSample = sample
        loading = false
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (showsModes) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                BoardModes.forEachIndexed { index, title ->
                    val selected = mode == index
                    FilterChip(
                        selected = selected,
                        onClick = { mode = index },
                        label = { Text(title) },
                        leadingIcon = if (selected) {
                            { Icon(Icons.Rounded.Check, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                        } else {
                            null
                        },
                    )
                }
            }
        }
        when {
            loading && rows.isEmpty() -> LoadingRow(tr("Loading the board…"))
            rows.isEmpty() -> InlineMessage(message ?: tr("No trains to show."), retry = { reloads++ })
            else -> {
                if (isSample) {
                    Text(
                        tr("Sample board. Connect to the Trainy server for the live one."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Column {
                    rows.forEachIndexed { index, row ->
                        BoardRowView(row, onClick = { prompt = FollowPrompt(row) })
                        if (index < rows.lastIndex) {
                            HorizontalDivider(Modifier.padding(start = 72.dp), color = MaterialTheme.colorScheme.outlineVariant)
                        }
                    }
                }
            }
        }
    }
    FollowPromptDialog(prompt, onDismiss = { prompt = null })
}

/** One train on a board: time, name, number and the other end, status, platform. */
@Composable
fun BoardRowView(row: BoardRow, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FitText(
            row.time,
            MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum"),
            color = if (row.cancelled) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.width(60.dp),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            FitText(row.name, MaterialTheme.typography.titleMedium, minScale = 0.8f)
            Text(
                "${row.number} · ${row.place}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
            FitText(
                row.status,
                MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                color = statusColor(row.kind),
                minScale = 0.8f,
            )
        }
        PlatformBadge(row.platform, hot = row.hot)
    }
}

package app.trainy.ui.search

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.trainy.core.BoardRow
import app.trainy.core.IST
import app.trainy.core.SampleData
import app.trainy.core.StationRef
import app.trainy.core.TrainResult
import app.trainy.core.tr
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.SheetHeader
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant

// Small pieces shared by Search, Add train, Stations and Alerts.

/** A spinner with a line of text where a list is loading (iOS `LoadingRow`). */
@Composable
internal fun LoadingRow(text: String) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 28.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
        Spacer(Modifier.width(10.dp))
        Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** A plain explanation where a list would be, with a way to try again (iOS `InlineMessage`). */
@Composable
internal fun InlineMessage(text: String, retry: (() -> Unit)? = null) {
    Column(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (retry != null) {
            Spacer(Modifier.size(10.dp))
            FilledTonalButton(onClick = retry) { Text(tr("Try again")) }
        }
    }
}

/**
 * The rounded search field used across these screens: a leading magnifier,
 * the text, a clear button while there is text, then optional [trailing] icons.
 */
@Composable
internal fun PillField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Search,
    monospaced: Boolean = false,
    leading: ImageVector? = Icons.Rounded.Search,
    onSubmit: () -> Unit = {},
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = MaterialTheme.colorScheme
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(RoundedCornerShape(28.dp))
            .background(colors.surfaceContainerHigh)
            .padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leading != null) {
            Icon(leading, null, tint = colors.onSurfaceVariant)
            Spacer(Modifier.width(12.dp))
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) {
                Text(placeholder, style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant, maxLines = 1)
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = MaterialTheme.typography.bodyLarge.copy(
                    color = colors.onSurface,
                    fontFamily = if (monospaced) FontFamily.Monospace else MaterialTheme.typography.bodyLarge.fontFamily,
                ),
                cursorBrush = SolidColor(colors.primary),
                keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = imeAction, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onAny = { onSubmit() }),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = placeholder },
            )
        }
        if (value.isNotEmpty()) {
            IconButton(onClick = { onValueChange("") }) {
                Icon(Icons.Rounded.Cancel, tr("Clear"), tint = colors.onSurfaceVariant)
            }
        }
        trailing?.invoke()
        if (value.isEmpty() && trailing == null) Spacer(Modifier.width(12.dp))
    }
}

/** A list of rows drawn as stacked cards with thin gaps (Figma 06). */
@Composable
internal fun RowStack(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)),
        verticalArrangement = Arrangement.spacedBy(2.dp),
        content = content,
    )
}

/**
 * One search row: a tonal circle with an icon, a title and a detail line.
 * [hint] marks the row the keyboard's Go key opens; [trailing] replaces it.
 */
@Composable
internal fun SearchRow(
    icon: ImageVector,
    title: String,
    detail: String,
    onClick: () -> Unit,
    titlePrefix: String? = null,
    hint: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.surfaceContainer)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(40.dp).clip(CircleShape).background(colors.secondaryContainer),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, null, tint = colors.onSecondaryContainer, modifier = Modifier.size(22.dp)) }
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (titlePrefix != null) {
                    Text(titlePrefix, style = MaterialTheme.typography.titleMedium, color = colors.primary, maxLines = 1)
                    Spacer(Modifier.width(8.dp))
                }
                Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (trailing != null) {
            Spacer(Modifier.width(8.dp))
            trailing()
        } else if (hint) {
            // The keyboard's Go key opens this row.
            Box(
                Modifier
                    .border(1.dp, colors.outline, RoundedCornerShape(50))
                    .padding(horizontal = 12.dp, vertical = 4.dp)
            ) { Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, tint = colors.onSurfaceVariant, modifier = Modifier.size(16.dp)) }
        }
    }
}

/** A row in a plain list of stations: name, then the code. */
@Composable
internal fun StationListRow(station: StationRef, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).padding(horizontal = 4.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(station.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(station.code, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * A searchable list of stations (iOS `StationList`): the field asks the store
 * after a short pause in typing, and the built-in list shows before that.
 */
@Composable
internal fun StationList(onPick: (StationRef) -> Unit, debounceMillis: Long = 200) {
    val store = LocalAppStore.current
    var text by remember { mutableStateOf("") }
    var stations by remember { mutableStateOf(SampleData.stations) }
    LaunchedEffect(text) {
        delay(debounceMillis)
        stations = store.searchStations(text)
    }
    Column {
        PillField(value = text, onValueChange = { text = it }, placeholder = tr("Station name or code"))
        Spacer(Modifier.size(8.dp))
        if (stations.isEmpty() && text.isNotBlank()) {
            InlineMessage(tr("No stations match “%@”.", text))
        }
        stations.forEachIndexed { index, station ->
            StationListRow(station) { onPick(station) }
            if (index != stations.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

/** iOS `StationPicker`: a sheet to choose one station, closed once one is picked. */
@Composable
internal fun StationPickerSheet(title: String, onPick: (StationRef) -> Unit, onDismiss: () -> Unit) {
    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(title = title, onClose = close)
        StationList(onPick = { onPick(it); close() }, debounceMillis = 250)
    }
}

// MARK: Following a train from a list

/**
 * A train picked from a board or from route results, waiting for the user to
 * confirm that it should be added to My Trains (iOS `FollowPrompt`).
 *
 * @param date the day the train starts its journey; null means the run on its way now.
 * @param action title of the confirm button; null when the train cannot be followed.
 */
internal data class FollowPrompt(
    val number: String,
    val name: String,
    val detail: String,
    val date: Instant? = null,
    val action: String? = tr("Follow in My Trains"),
) {
    companion object {
        fun of(row: BoardRow) = FollowPrompt(
            number = row.number,
            name = row.name,
            detail = "${row.time} · ${row.place} · ${row.status}",
            action = if (row.cancelled) null else tr("Follow in My Trains"),
        )

        /**
         * A train reaching the station on day 2 started the day before: follow
         * that run (`startDate`), not the one starting on the picked day.
         */
        fun of(result: TrainResult, date: Instant, dayTitle: String) = FollowPrompt(
            number = result.number,
            name = result.name,
            detail = "${result.times} · ${result.duration}",
            date = result.startDate?.let { IST.date(it) } ?: date,
            action = tr("Follow on %@", dayTitle),
        )
    }
}

/**
 * Asks in the middle of the screen whether to follow [prompt]'s train, then
 * says what happened, so neither can end up scrolled out of view.
 */
@Composable
internal fun FollowPromptDialogs(prompt: FollowPrompt?, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    var outcome by remember { mutableStateOf<Pair<String, String>?>(null) }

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
                        scope.launch {
                            val result = try {
                                val pending = store.find(train = prompt.number, date = prompt.date)
                                if (store.isFollowing(pending)) {
                                    tr("Already in My Trains") to tr("You are already following %@.", prompt.name)
                                } else {
                                    store.add(pending)
                                    haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                                    tr("Added to My Trains") to tr("%@ %@ now shows on the My Trains tab.", prompt.number, prompt.name)
                                }
                            } catch (e: kotlinx.coroutines.CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                tr("Could not add the train") to AppStore.describe(e)
                            }
                            outcome = result
                        }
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

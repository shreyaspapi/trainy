package app.trainy.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.SouthEast
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.FriendTrip
import app.trainy.core.StatusKind
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.map.color
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

// MARK: FriendTrip helpers

/** "Aarav" from "Aarav Mehta". */
val FriendTrip.firstName: String get() = name.split(" ").firstOrNull { it.isNotEmpty() } ?: name

/** Real friends: followed with a code, or trains added for them. Not samples. */
val FriendTrip.isReal: Boolean get() = shareCode != null || addedByMe

// MARK: Friend row

/**
 * One friend on the Friends tab (Figma 07): avatar, name and status, their
 * train, where they board and get off, and what else is coming up. The
 * avatar gets a ring while the map is zoomed to this friend.
 */
@Composable
fun FriendRow(friend: FriendTrip, modifier: Modifier = Modifier, selected: Boolean = false) {
    val accent = if (friend.kind == StatusKind.warn || friend.kind == StatusKind.bad) TrainyColors.Late else TrainyColors.OnTime
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(friend.initials, friend.color(), size = 48.dp, ring = selected)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(friend.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text(friend.status, style = MaterialTheme.typography.labelLarge, color = statusColor(friend.kind), maxLines = 1)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Train, null, tint = muted, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(friend.train, style = MaterialTheme.typography.bodyMedium, color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (friend.route.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    EndpointLabel(departing = true, code = friend.fromCode, time = friend.dep, color = accent)
                    EndpointLabel(departing = false, code = friend.toCode, time = friend.arr, color = accent)
                }
            }
            if (friend.moreTrips > 0 || friend.addedByMe) {
                val more = when {
                    friend.moreTrips == 1 -> "1 more train coming up"
                    friend.moreTrips > 1 -> "${friend.moreTrips} more trains coming up"
                    else -> null
                }
                Text(
                    listOfNotNull(more, if (friend.addedByMe) "Added by you" else null).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = muted,
                )
            }
        }
    }
}

/** ↗ NDLS 16:55 / ↘ MMCT 08:35. */
@Composable
private fun EndpointLabel(departing: Boolean, code: String, time: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(if (departing) Icons.Rounded.NorthEast else Icons.Rounded.SouthEast, null, tint = color, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(code, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(6.dp))
        Text(time, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = color)
    }
}

// MARK: Grouped choices and rows

/**
 * Rows drawn as one rounded block with thin gaps between them (Figma 38–40):
 * each child paints its own `surfaceContainer` background.
 */
@Composable
fun FriendGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)), verticalArrangement = Arrangement.spacedBy(3.dp), content = content)
}

/** Small primary-coloured label above a [FriendGroup] ("Your trains", "For Aarav"). */
@Composable
fun FriendGroupLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = modifier.padding(start = 16.dp, top = 20.dp, bottom = 8.dp))
}

/**
 * A radio card inside a [FriendGroup] (iOS `LevelCard`): icon, title, grey
 * detail and a radio button. The chosen card is tinted. A [locked] card shows
 * a lock instead of the radio button (Pro only); [pro] adds the PRO tag.
 */
@Composable
fun FriendChoiceCard(
    icon: ImageVector,
    title: String,
    detail: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    pro: Boolean = false,
    locked: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier
            .fillMaxWidth()
            .background(if (selected) scheme.secondaryContainer else scheme.surfaceContainer)
            .selectable(selected = selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .padding(start = 16.dp, end = 8.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = if (selected) scheme.primary else scheme.onSurfaceVariant, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.bodyLarge, color = if (selected) scheme.primary else scheme.onSurface)
                if (pro) {
                    Spacer(Modifier.width(8.dp))
                    ProTag()
                }
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
        }
        Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
            if (locked) Icon(Icons.Rounded.Lock, "Trainy Pro", tint = scheme.onSurfaceVariant)
            else RadioButton(selected = selected, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = scheme.primary))
        }
    }
}

// MARK: Small pieces

/** A quiet note in a card with an info icon (iOS `InlineMessage`). */
@Composable
fun FriendNote(text: String, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Info, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Grey footnote under a group (iOS `SettingsFootnote`). */
@Composable
fun FriendFootnote(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier.padding(horizontal = 16.dp, vertical = 8.dp))
}

/** Text in a filled button, with a small spinner while [working]. */
@Composable
fun WorkingLabel(text: String, working: Boolean, icon: ImageVector? = null) {
    if (working) {
        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = LocalContentColor.current)
        Spacer(Modifier.width(10.dp))
    } else if (icon != null) {
        Icon(icon, null, modifier = Modifier.size(ButtonDefaults.IconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
    }
    Text(text)
}

// MARK: My code

/**
 * Your personal share code, the trains it shows, a way to send it and a way
 * to stop (iOS `MyCodeCard`). Used from the Friends tab's Share sheet.
 *
 * Without a code yet it asks for your first name (when the profile has none)
 * and creates one. The typed name is kept here until the code exists, then
 * saved as the profile name. Opening it with a code brings the share up to
 * date on the server.
 */
@Composable
fun MyCodeCard(modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var code by rememberSaveable { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var confirmStop by remember { mutableStateOf(false) }
    var draftName by rememberSaveable { mutableStateOf("") }

    val shared = store.trips.filter { !it.hasArrived }
    val storedName = store.userName.trim()
    val name = storedName.ifEmpty { draftName.trim() }
    val shown = code ?: store.myShare?.code

    fun create() {
        if (working || name.isEmpty() || !store.canShare) return
        scope.launch {
            working = true
            message = null
            if (storedName.isEmpty()) store.userName = name
            try {
                code = store.myShareCode()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                message = AppStore.describe(e)
            } finally {
                working = false
            }
        }
    }

    LaunchedEffect(Unit) { if (store.myShare != null) store.syncShare() }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("My code", style = MaterialTheme.typography.headlineMedium)

        if (shown != null) {
            SelectionContainer {
                Text(
                    shown,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 40.sp,
                    letterSpacing = 6.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(MaterialTheme.colorScheme.surfaceContainer)
                        .padding(vertical = 14.dp)
                        .clearAndSetSemantics { contentDescription = "Your share code ${shown.toList().joinToString(" ")}" },
                )
            }
            Button(
                onClick = { shareText(context, "Follow my trains on Trainy: open Friends, tap Add Friend and enter $shown.") },
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { WorkingLabel("Send to a friend", working = false, icon = Icons.AutoMirrored.Rounded.Send) }
        } else {
            Text(
                "Friends who enter your code see every train in My Trains, including ones you add later. Your PNR and seat stay private.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (storedName.isEmpty() || draftName.isNotEmpty()) {
                OutlinedTextField(
                    value = draftName,
                    onValueChange = { draftName = it },
                    label = { Text("Your first name") },
                    singleLine = true,
                    shape = RoundedCornerShape(28.dp),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { create() }),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Button(
                onClick = { create() },
                enabled = !working && name.isNotEmpty() && store.canShare,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { WorkingLabel(if (working) "Creating code…" else "Create my code", working) }
        }

        if (!store.canShare) FriendNote("Sharing needs an internet connection. Try again once you're back online.")
        message?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late) }

        Overline(
            if (shared.isEmpty()) "No trains to show yet" else "Friends see ${if (shared.size == 1) "1 train" else "${shared.size} trains"}",
            modifier = Modifier.padding(top = 6.dp),
        )
        if (shared.isEmpty()) {
            Text("Add a train to My Trains and it shows up for your friends.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        for (trip in shared) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics(mergeDescendants = true) {}) {
                Icon(Icons.Rounded.Train, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(12.dp))
                Column {
                    Text("${trip.fromCity} to ${trip.toCity}", style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        "${trip.number} ${trip.name} · ${trip.date}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        if (store.myShare != null) {
            TextButton(
                onClick = { confirmStop = true },
                colors = ButtonDefaults.textButtonColors(contentColor = TrainyColors.Cancelled),
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            ) { Text("Stop sharing") }
        }
    }

    if (confirmStop) {
        AlertDialog(
            onDismissRequest = { confirmStop = false },
            title = { Text("Stop sharing your trains?") },
            text = { Text("Friends with your code will no longer see your trains. Sharing again gives you a new code.") },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmStop = false
                        scope.launch {
                            try {
                                store.stopSharing()
                                code = null
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                message = AppStore.describe(e)
                            }
                        }
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = TrainyColors.Cancelled),
                ) { Text("Stop sharing") }
            },
            dismissButton = { TextButton(onClick = { confirmStop = false }) { Text("Cancel") } },
        )
    }
}

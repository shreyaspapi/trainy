package app.trainy.ui.train

import android.content.ClipData
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.Trip
import app.trainy.core.trimmingWhitespaces
import app.trainy.core.tr
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.shareText
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Sends this train's status as text, or your share code so friends can follow
 * all your trains (Figma 18), port of `ShareTripView`. Sharing goes through
 * Android's share sheet. Without a code yet, it asks for your first name (when
 * the store has none) and creates one.
 */
@Composable
fun ShareTripSheet(trip: Trip, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val context = LocalContext.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val muted = MaterialTheme.colorScheme.onSurfaceVariant

    var code by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }
    // Typed here and kept until the code is created: binding the field to
    // the store would make it disappear after the first letter.
    var draftName by rememberSaveable { mutableStateOf("") }

    val summary = tr("%@ %@, %@ to %@. %@.", trip.number, trip.name, trip.fromCity, trip.toCity, trip.headline)
    val storedName = store.userName.trimmingWhitespaces()
    val name = storedName.ifEmpty { draftName.trimmingWhitespaces() }

    fun create() {
        if (working || name.isEmpty()) return
        working = true
        message = null
        scope.launch {
            try {
                if (storedName.isEmpty()) store.userName = name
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

    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(tr("Share trip"), onClose = close, subtitle = "${trip.number} ${trip.name} · ${trip.fromCode} → ${trip.toCode}")
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TrainyCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(tr("Send the status"), style = MaterialTheme.typography.titleMedium)
                    Text(summary, style = MaterialTheme.typography.bodyMedium, color = muted)
                    FilledTonalButton(
                        onClick = { shareText(context, summary) },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
                    ) {
                        Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                        Text(tr("Share as text"), Modifier.padding(start = ButtonDefaults.IconSpacing), style = MaterialTheme.typography.titleSmall)
                    }
                }
            }

            TrainyCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(tr("Let friends follow live"), style = MaterialTheme.typography.titleMedium)
                    Text(
                        tr("Friends type your code in their Friends tab and see this train, and the rest of My Trains, move on their map."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = muted,
                    )
                    val shown = code ?: store.myShare?.code
                    if (shown != null) {
                        Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                            SelectionContainer {
                                Text(
                                    shown,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 40.sp,
                                    letterSpacing = 6.sp,
                                    modifier = Modifier.clearAndSetSemantics { contentDescription = tr("Share code %@", shown.toList().joinToString(" ")) },
                                )
                            }
                            IconButton(onClick = {
                                scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Trainy share code", shown))) }
                            }) { Icon(Icons.Rounded.ContentCopy, contentDescription = tr("Copy code"), tint = muted) }
                        }
                        Button(
                            onClick = {
                                shareText(context, tr("Follow my trains on Trainy: open Friends, tap Add Friend and enter %@. %@", shown, summary))
                            },
                            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                            Text(tr("Send code"), Modifier.padding(start = ButtonDefaults.IconSpacing), style = MaterialTheme.typography.titleSmall)
                        }
                    } else {
                        if (storedName.isEmpty() || draftName.isNotEmpty()) {
                            TextField(
                                value = draftName,
                                onValueChange = { draftName = it },
                                placeholder = { Text(tr("Your first name")) },
                                singleLine = true,
                                shape = RoundedCornerShape(28.dp),
                                colors = TextFieldDefaults.colors(
                                    focusedIndicatorColor = Color.Transparent,
                                    unfocusedIndicatorColor = Color.Transparent,
                                    focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                                    unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                                ),
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { create() }),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        Button(
                            onClick = { create() },
                            enabled = !working && name.isNotEmpty(),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
                        ) {
                            if (working) {
                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = LocalContentColor.current)
                            }
                            Text(
                                if (working) tr("Creating code…") else tr("Create my code"),
                                Modifier.padding(start = if (working) ButtonDefaults.IconSpacing else 0.dp),
                                style = MaterialTheme.typography.titleSmall,
                            )
                        }
                    }
                    message?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late) }
                }
            }
        }
    }
}

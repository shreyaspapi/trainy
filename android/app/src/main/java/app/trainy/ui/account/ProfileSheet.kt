package app.trainy.ui.account

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import app.trainy.store.LocalAppStore
import app.trainy.store.ServerStatus
import app.trainy.ui.components.SettingsGroup
import app.trainy.ui.components.SettingsRow
import app.trainy.ui.components.SheetTopBar
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.settings.AppVersion
import app.trainy.ui.settings.SettingsSheet
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.launch

/**
 * Opened from the avatar (Figma 56, 57; iOS `ProfileView`): your name, Trainy
 * Pro, the account, where the data comes from, and housekeeping.
 */
@Composable
fun ProfileSheet(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    var confirmReset by rememberSaveable { mutableStateOf(false) }
    var showPro by rememberSaveable { mutableStateOf(false) }
    var showSettings by rememberSaveable { mutableStateOf(false) }

    TrainySheet(onDismiss = onDismiss) { close ->
        SheetTopBar("Profile", onClose = close)
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TrainyCard(shape = RoundedCornerShape(20.dp)) {
                Text("Your name", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(8.dp))
                TextField(
                    value = store.userName,
                    onValueChange = { store.userName = it },
                    placeholder = { Text("Add your name") },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyLarge,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
                    shape = RoundedCornerShape(12.dp),
                    colors = TextFieldDefaults.colors(
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                        focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    "Friends see this name when you share a trip.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            ProCard(isMember = store.isProMember, onClick = { showPro = true })

            // The same Settings the Friends tab's menu opens, so it can be found from every tab.
            SettingsGroup {
                SettingsRow(
                    "Settings",
                    icon = Icons.Rounded.Settings,
                    detail = "Alerts, live updates, widgets and help",
                    onClick = { showSettings = true },
                )
            }

            AccountCard()

            TrainyCard(shape = RoundedCornerShape(20.dp)) {
                Text("Train data", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(12.dp))
                StatusRow(store.status)
                if (store.isOffline) {
                    Spacer(Modifier.height(12.dp))
                    Button(
                        onClick = { scope.launch { store.refresh() } },
                        enabled = !store.isLoading,
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) {
                        if (store.isLoading) {
                            CircularProgressIndicator(Modifier.size(18.dp), color = LocalContentColor.current, strokeWidth = 2.dp)
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(if (store.isLoading) "Trying…" else "Try again")
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatTile("${store.trips.size}", "Trains", Modifier.weight(1f))
                StatTile("${store.friends.size}", "Friends", Modifier.weight(1f))
                StatTile("${store.pastTrips.size}", "Past trips", Modifier.weight(1f))
            }

            EraseButton(onClick = { confirmReset = true })

            Text(
                "Trainy ${AppVersion.version} · Times are Indian Standard Time.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }
    }

    if (confirmReset) EraseDataDialog(onDismiss = { confirmReset = false })
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
    if (showSettings) SettingsSheet(onDismiss = { showSettings = false })
}

/** Trainy Pro on Profile: a yellow-tinted card with the sparkles badge. */
@Composable
private fun ProCard(isMember: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(TrainyColors.Yellow.copy(alpha = 0.1f))
            .border(1.dp, TrainyColors.Yellow.copy(alpha = 0.35f), shape)
            .clickable(onClick = onClick)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(11.dp)).background(TrainyColors.Yellow), contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.AutoAwesome, null, tint = TrainyColors.OnYellow)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text("Trainy Pro", style = MaterialTheme.typography.titleMedium)
            Text(
                if (isMember) "You're a member. Thank you." else "Platform alerts, delay forecasts and more",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Whether train data is live, with what it means. */
@Composable
private fun StatusRow(status: ServerStatus) {
    val (icon: ImageVector, color: Color, title: String, detail: String) = when (status) {
        ServerStatus.notChecked, ServerStatus.checking ->
            StatusInfo(Icons.Rounded.Sync, MaterialTheme.colorScheme.onSurfaceVariant, "Connecting…", "Getting the latest from Indian Railways.")
        is ServerStatus.online ->
            StatusInfo(Icons.Rounded.CheckCircle, TrainyColors.OnTime, "Live", "Running status, platforms and PNRs update automatically.")
        is ServerStatus.offline ->
            StatusInfo(Icons.Rounded.WifiOff, TrainyColors.Late, "Offline", "${status.message} Showing the last update meanwhile.")
    }
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, null, tint = color, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(14.dp))
        Column {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private data class StatusInfo(val icon: ImageVector, val color: Color, val title: String, val detail: String)

/** "3 Trains": one count on this phone. */
@Composable
private fun StatTile(value: String, label: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Text(value, style = MaterialTheme.typography.headlineSmall)
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

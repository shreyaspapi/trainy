package app.trainy.ui.components

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.trainy.core.FriendAlertLevel
import app.trainy.services.PushCenter
import app.trainy.store.Prefs
import app.trainy.ui.theme.TrainyColors

// The building blocks of Settings, Profile and the alert pages (iOS
// SettingsView.swift and AlertSettingsViews.swift). Friends, Alerts and the
// weather sheet reuse ProBanner, LevelCard and SettingsNotice, as on iOS.

// MARK: Bars and text

/**
 * The title row of a sheet page (Figma 10, 28): a close ✕ or a back arrow on
 * the left, then the title.
 */
@Composable
fun SheetTopBar(title: String, modifier: Modifier = Modifier, onClose: (() -> Unit)? = null, onBack: (() -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(top = 4.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        when {
            onBack != null -> IconButton(onClick = onBack, modifier = Modifier.semantics { contentDescription = "Back" }) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, null)
            }
            onClose != null -> IconButton(onClick = onClose, modifier = Modifier.semantics { contentDescription = "Close" }) {
                Icon(Icons.Rounded.Close, null)
            }
        }
        Spacer(Modifier.width(8.dp))
        Text(title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
    }
}

/** Grey intro under a page title. */
@Composable
fun PageIntro(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier.padding(bottom = 4.dp))
}

/** Grey small print under a card (iOS `SettingsFootnote`). */
@Composable
fun SettingsFootnote(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier.padding(horizontal = 4.dp))
}

// MARK: Grouped rows

/**
 * Rows under a small primary-coloured heading, drawn as one rounded group
 * with 2dp gaps between the rows (Figma 10). Put [SettingsRow]s inside.
 */
@Composable
fun SettingsGroup(title: String? = null, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth()) {
        if (title != null) SettingsSectionLabel(title)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)),
            verticalArrangement = Arrangement.spacedBy(2.dp),
            content = content,
        )
    }
}

/** The small primary-coloured heading over a group ("Alerts", "Account"). */
@Composable
fun SettingsSectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.padding(start = 16.dp, top = 12.dp, bottom = 8.dp),
    )
}

/** What sits at the end of a [SettingsRow]. */
enum class RowAccessory { chevron, external, none }

/**
 * One row of a [SettingsGroup]: icon, title, optional grey detail line,
 * optional value on the right and a chevron (iOS `SettingsRowLabel`).
 */
@Composable
fun SettingsRow(
    title: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    iconTint: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    detail: String? = null,
    value: String? = null,
    valueColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    titleColor: Color = MaterialTheme.colorScheme.onSurface,
    accessory: RowAccessory = RowAccessory.chevron,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(4.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .heightIn(min = 56.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = iconTint, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(16.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = titleColor)
            if (detail != null) Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (value != null) {
            Spacer(Modifier.width(8.dp))
            Text(value, style = MaterialTheme.typography.labelLarge, color = valueColor, maxLines = 1)
        }
        when {
            trailing != null -> { Spacer(Modifier.width(12.dp)); trailing() }
            onClick == null -> Unit
            accessory == RowAccessory.chevron -> Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            accessory == RowAccessory.external -> Icon(Icons.AutoMirrored.Rounded.OpenInNew, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 8.dp).size(18.dp))
            else -> Unit
        }
    }
}

/** A [SettingsRow] with a switch; tapping anywhere on the row flips it. */
@Composable
fun SwitchRow(
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    iconTint: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    detail: String? = null,
    enabled: Boolean = true,
) {
    SettingsRow(
        title = title,
        modifier = modifier,
        icon = icon,
        iconTint = iconTint,
        detail = detail,
        onClick = if (enabled) ({ onCheckedChange(!checked) }) else null,
        trailing = { Switch(checked = checked, onCheckedChange = onCheckedChange, enabled = enabled) },
    )
}

/** "Trains followed … 3": a label with a grey value, inside a card. */
@Composable
fun ValueLine(label: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// MARK: Pro and level cards

/** "Get Trainy Pro" strip at the top of a page (Figma 28: yellow tint, PRO tag, chevron). */
@Composable
fun ProBanner(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(18.dp)
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(TrainyColors.Yellow.copy(alpha = 0.12f))
            .border(1.dp, TrainyColors.Yellow.copy(alpha = 0.45f), shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ProTag()
        Spacer(Modifier.width(12.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = TrainyColors.Yellow, modifier = Modifier.weight(1f))
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = TrainyColors.Yellow)
    }
}

/**
 * A radio card: icon in a circle, title, grey detail and a check when chosen
 * (iOS `LevelCard`). [locked] shows a lock instead of the radio; the caller
 * opens Trainy Pro from [onClick] then.
 */
@Composable
fun LevelCard(
    icon: ImageVector,
    title: String,
    detail: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    pro: Boolean = false,
    locked: Boolean = false,
) {
    val shape = RoundedCornerShape(20.dp)
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.5.dp, if (selected) TrainyColors.Yellow.copy(alpha = 0.7f) else Color.Transparent, shape)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(14.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            icon, null,
            tint = if (selected) TrainyColors.OnYellow else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier
                .size(36.dp)
                .clip(CircleShape)
                .background(if (selected) TrainyColors.Yellow else Color.White.copy(alpha = 0.1f))
                .padding(8.dp),
        )
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                if (pro) { Spacer(Modifier.width(6.dp)); ProTag() }
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        Icon(
            when {
                locked -> Icons.Rounded.Lock
                selected -> Icons.Rounded.CheckCircle
                else -> Icons.Rounded.RadioButtonUnchecked
            },
            null,
            tint = if (selected) TrainyColors.Yellow else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The Material icon for a friend alert level (iOS `FriendAlertLevel.symbol`). */
val FriendAlertLevel.icon: ImageVector
    get() = when (this) {
        FriendAlertLevel.none -> Icons.Rounded.NotificationsOff
        FriendAlertLevel.arrived -> Icons.Rounded.Train
        FriendAlertLevel.basics -> Icons.Rounded.Notifications
        FriendAlertLevel.everything -> Icons.Rounded.NotificationsActive
    }

/** A tappable card saying something is switched off in the system settings (iOS `SettingsNotice`). */
@Composable
fun SettingsNotice(title: String, message: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    TrainyCard(modifier, onClick = onClick, shape = RoundedCornerShape(20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Warning, null, tint = TrainyColors.Late, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = TrainyColors.Late)
        }
        Spacer(Modifier.size(4.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.size(6.dp))
        Text("Open Settings", style = MaterialTheme.typography.labelLarge, color = TrainyColors.Yellow)
    }
}

// MARK: Notification permission

/**
 * Android's side of iOS `PushCenter.authorization` / `askPermission()`:
 * whether Trainy may post notifications, asking once for
 * POST_NOTIFICATIONS (Android 13+) and re-checking when the app comes back
 * from the system settings.
 */
@Stable
class NotificationAccess internal constructor(private val context: Context) {
    internal var launch: (() -> Unit)? = null

    var isEnabled by mutableStateOf(check())
        private set

    private var asked by mutableStateOf(wasAsked(context))

    /** Notifications are off and asking again won't show a dialog: only the system settings can help. */
    val isDenied: Boolean get() = !isEnabled && (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || asked)

    /** Asks for permission the first time (iOS: only while "not determined"). */
    fun ask() {
        if (isEnabled || asked || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        launch?.invoke()
    }

    /** Opens Trainy's notification settings. */
    fun openSettings() {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }

    internal fun refresh() {
        isEnabled = check()
        // The prompt may have been shown elsewhere meanwhile (MainActivity, when a train was added).
        asked = wasAsked(context)
        // Keeps the push registration in step (iOS `PushCenter.authorization`).
        PushCenter.refreshAuthorization()
    }

    internal fun answered() {
        asked = true
        markAsked(context)
        isEnabled = check()
        PushCenter.permissionAsked()
    }

    private fun check() = NotificationManagerCompat.from(context).areNotificationsEnabled()

    companion object {
        private const val ASKED = "notificationPermissionAsked"

        /** Whether Trainy has shown the system's notification prompt before, from anywhere in the app. */
        fun wasAsked(context: Context): Boolean = Prefs.defaults(context).getBoolean(ASKED, false)

        fun markAsked(context: Context) = Prefs.defaults(context).edit().putBoolean(ASKED, true).apply()
    }
}

@Composable
fun rememberNotificationAccess(): NotificationAccess {
    val context = LocalContext.current
    val access = remember { NotificationAccess(context.applicationContext) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { access.answered() }
    access.launch = { launcher.launch(Manifest.permission.POST_NOTIFICATIONS) }
    LifecycleResumeEffect(access) {
        access.refresh()
        onPauseOrDispose { }
    }
    return access
}

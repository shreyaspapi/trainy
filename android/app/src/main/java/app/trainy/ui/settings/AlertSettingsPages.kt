package app.trainy.ui.settings

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Undo
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Route
import androidx.compose.material.icons.rounded.Signpost
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.trainy.TrainyApplication
import app.trainy.core.FriendAlertLevel
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.LevelCard
import app.trainy.ui.components.NotificationAccess
import app.trainy.ui.components.PageIntro
import app.trainy.ui.components.ProBanner
import app.trainy.ui.components.ProTag
import app.trainy.ui.components.SettingsFootnote
import app.trainy.ui.components.SettingsNotice
import app.trainy.ui.components.icon
import app.trainy.ui.components.rememberNotificationAccess
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.theme.TrainyColors

// Port of AlertSettingsViews.swift: Settings › Alerts › My Trains and
// Friends' Trains, and one friend's alerts (opened from Manage Friends).

/**
 * The scrolling body of a Settings page (iOS `SettingsPageScaffold` without
 * the title, which the sheet's top bar shows): grey intro, then cards.
 */
@Composable
internal fun SettingsPage(intro: String? = null, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (intro != null) PageIntro(intro)
        content()
        Spacer(Modifier.height(16.dp))
    }
}

// MARK: My Train Alerts

/**
 * Settings › Alerts › My Trains (Figma 28): which notifications Trainy sends
 * about the user's own trains, and the wake-up alarm before their stop.
 * Turning a switch on asks for notification permission the first time
 * (iOS `PushCenter` asks when a switch goes on).
 */
@Composable
fun MyTrainAlertsPage(modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val notifications = rememberNotificationAccess()
    val alarm = rememberWakeAlarmSwitch(store, notifications)
    var showPro by rememberSaveable { mutableStateOf(false) }
    val pro = store.isProMember
    fun turned(on: Boolean, set: (Boolean) -> Unit) {
        set(on)
        if (on) notifications.ask()
    }

    SettingsPage(intro = "Pick the alerts you get for your trains.", modifier = modifier) {
        if (!pro) ProBanner("Know your platform the moment it's announced, and more…", onClick = { showPro = true })

        AlertToggleCard(
            icon = Icons.Rounded.Notifications,
            tint = MaterialTheme.colorScheme.primary,
            title = "Basics",
            detail = "Delays, cancellations and the chart being prepared.",
            checked = store.notifyDelays || store.notifyChart,
            onCheckedChange = { on -> turned(on) { store.notifyDelays = it; store.notifyChart = it } },
        )
        AlertToggleCard(
            icon = Icons.Rounded.Signpost,
            tint = TrainyColors.Yellow,
            title = "Platform and Coach",
            detail = "Your platform as soon as it's announced or changed, and where your coach stops.",
            checked = store.notifyPlatform,
            onCheckedChange = { on -> turned(on) { store.notifyPlatform = it } },
            locked = !pro,
            onLocked = { showPro = true },
        )
        AlertToggleCard(
            icon = Icons.Rounded.Route,
            tint = Color(0xFFC6A8FF),
            title = "Along the Way",
            detail = "When your train leaves and when it starts losing or making up time on the way.",
            checked = store.notifyJourney,
            onCheckedChange = { on -> turned(on) { store.notifyJourney = it } },
        )
        AlertToggleCard(
            icon = Icons.Rounded.Flag,
            tint = TrainyColors.Late,
            title = "Arrival",
            detail = "30 minutes before your stop, and when you arrive.",
            checked = store.notifyArrival,
            onCheckedChange = { on -> turned(on) { store.notifyArrival = it } },
        )
        AlertToggleCard(
            icon = Icons.Rounded.Alarm,
            tint = TrainyColors.OnTime,
            title = "Wake-up Alarm",
            detail = "An alarm 45 minutes before your stop on overnight trains. It rings even on silent and moves if the train runs late.",
            checked = store.wakeAlarm,
            onCheckedChange = alarm::set,
        )

        if (notifications.isDenied) {
            SettingsNotice(
                title = "Notifications are off",
                message = "Turn on notifications for Trainy in Settings to get these alerts while the app is closed.",
                onClick = notifications::openSettings,
            )
        }
        if (alarm.showDenied) {
            SettingsNotice(
                title = "Alarms are off",
                message = "Allow Trainy to set alarms and reminders in Settings to use the wake-up alarm.",
                onClick = alarm::openSettings,
            )
        }
    }
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/**
 * The wake-up alarm switch on Android (iOS asks AlarmKit): turning it on
 * needs exact alarms ("Alarms & reminders", Android 12+). Without them the
 * system page opens; coming back, the switch stays on only if it was allowed.
 */
@Stable
internal class WakeAlarmSwitch(private val store: AppStore, private val notifications: NotificationAccess) {
    internal var launch: (() -> Unit)? = null

    /** The user was asked and said no (iOS `alarmDenied`). */
    var denied by mutableStateOf(false)
        internal set

    /** Exact alarms are allowed right now; re-checked on every resume. */
    var authorized by mutableStateOf(center.isAuthorized)
        private set

    /** Show "Alarms are off": refused just now, or switched on but taken away since. */
    val showDenied: Boolean get() = denied || (store.wakeAlarm && !authorized)

    fun set(on: Boolean) {
        if (!on) {
            store.wakeAlarm = false
            return
        }
        // The alarm rings through a notification.
        notifications.ask()
        if (center.isAuthorized) {
            store.wakeAlarm = true
            denied = false
        } else {
            launch?.invoke()
        }
    }

    fun openSettings() {
        launch?.invoke()
    }

    internal fun answered() {
        refresh()
        store.wakeAlarm = authorized
        denied = !authorized
    }

    internal fun refresh() {
        authorized = center.isAuthorized
    }

    private val center get() = TrainyApplication.instance.wakeAlarms
}

@Composable
internal fun rememberWakeAlarmSwitch(store: AppStore, notifications: NotificationAccess): WakeAlarmSwitch {
    val switch = remember(store, notifications) { WakeAlarmSwitch(store, notifications) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { switch.answered() }
    switch.launch = {
        val intent = TrainyApplication.instance.wakeAlarms.requestAccessIntent()
        if (intent != null) launcher.launch(intent) else switch.answered()
    }
    LifecycleResumeEffect(switch) {
        switch.refresh()
        onPauseOrDispose { }
    }
    return switch
}

/**
 * A card with an icon, a switch and what the switch does (iOS
 * `AlertToggleCard`, Figma 28). When locked the switch becomes a lock
 * button that opens Trainy Pro.
 */
@Composable
internal fun AlertToggleCard(
    icon: ImageVector,
    tint: Color,
    title: String,
    detail: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    locked: Boolean = false,
    onLocked: () -> Unit = {},
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                if (locked) { Spacer(Modifier.width(6.dp)); ProTag() }
            }
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(12.dp))
        if (locked) {
            FilledTonalIconButton(onClick = onLocked, modifier = Modifier.semantics { contentDescription = "$title comes with Trainy Pro" }) {
                Icon(Icons.Rounded.Lock, null, modifier = Modifier.size(18.dp))
            }
        } else {
            Switch(checked = checked, onCheckedChange = onCheckedChange)
        }
    }
}

// MARK: Friends' alerts

/**
 * Settings › Alerts › Friends' Trains: the alerts every friend gets unless
 * they have their own.
 */
@Composable
fun FriendAlertsPage(modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val notifications = rememberNotificationAccess()
    var showPro by rememberSaveable { mutableStateOf(false) }
    SettingsPage(
        intro = "Pick the alerts you get about friends' trains.\nChange it for one friend in Manage Friends.",
        modifier = modifier,
    ) {
        if (!store.isProMember) ProBanner("The platform where they arrive, every delay, and more…", onClick = { showPro = true })
        FriendLevelPicker(selected = store.friendAlertDefault, isPro = store.isProMember, onPro = { showPro = true }) { level ->
            store.friendAlertDefault = level
            if (level != FriendAlertLevel.none) notifications.ask()
        }
        SettingsFootnote("Everything is part of Trainy Pro. Without it, friends set to Everything get the basics.")
    }
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/** The title for [FriendAlertLevelPage]'s top bar: "Aditi's Alerts". */
fun friendAlertLevelTitle(name: String): String = "${firstName(name)}'s Alerts"

private fun firstName(name: String) = name.split(" ").firstOrNull { it.isNotEmpty() } ?: name

/**
 * One friend's alerts: the default, or a level of their own (iOS
 * `FriendAlertLevelView`, pushed from Manage Friends). Content only; the
 * caller's sheet draws the top bar with [friendAlertLevelTitle].
 */
@Composable
fun FriendAlertLevelPage(friendID: String, name: String, modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val notifications = rememberNotificationAccess()
    var showPro by rememberSaveable { mutableStateOf(false) }
    val own = store.ownAlertLevel(friendID)
    val first = firstName(name)
    SettingsPage(intro = "What Trainy tells you about $first's trains.", modifier = modifier) {
        LevelCard(
            icon = Icons.AutoMirrored.Rounded.Undo,
            title = "Use My Default",
            detail = "Same as your other friends: ${store.friendAlertDefault.title}.",
            selected = own == null,
            onClick = { store.setAlertLevel(null, friendID) },
        )
        FriendLevelPicker(selected = own, isPro = store.isProMember, onPro = { showPro = true }) { level ->
            store.setAlertLevel(level, friendID)
            if (level != FriendAlertLevel.none) notifications.ask()
        }
    }
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/** The four friend alert levels as radio cards; Everything opens Trainy Pro when locked. */
@Composable
internal fun FriendLevelPicker(
    selected: FriendAlertLevel?,
    isPro: Boolean,
    onPro: () -> Unit,
    onSelect: (FriendAlertLevel) -> Unit,
) {
    for (level in FriendAlertLevel.entries) {
        val locked = level.needsPro && !isPro
        LevelCard(
            icon = level.icon,
            title = level.title,
            detail = level.detail,
            selected = selected == level,
            pro = level.needsPro,
            locked = locked,
            onClick = { if (locked) onPro() else onSelect(level) },
        )
    }
}

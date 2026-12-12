package app.trainy.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.HelpOutline
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Coffee
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.Widgets
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.trainy.services.CalendarSync
import app.trainy.services.LiveUpdateCenter
import app.trainy.store.LocalAppStore
import app.trainy.store.UnitsSettings
import app.trainy.ui.components.RowAccessory
import app.trainy.ui.components.SettingsGroup
import app.trainy.ui.components.SettingsRow
import app.trainy.ui.components.SheetStack
import app.trainy.ui.components.SheetStackHost
import app.trainy.ui.components.rememberSheetStack
import app.trainy.ui.components.SheetTopBar
import app.trainy.ui.components.SwitchRow
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.rememberNotificationAccess
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.theme.TrainyColors

/** The pages Settings opens (iOS `SettingsRoute`), with their titles. */
enum class SettingsRoute(val title: String) {
    root("Settings"),
    myTrainAlerts("My Train Alerts"),
    friendAlerts("Friends' Train Alerts"),
    calendar("Calendar Sync"),
    ticket("Add from a Ticket"),
    liveUpdates("Live Updates"),
    homeScreen("Home Screen Widgets"),
    units("Units and Time"),
    importPast("Import Past Trips"),
    account("Account Data"),
    faq("FAQ"),
    contact("Contact Us"),
    whatsNew("What's New"),
    about("About"),
}

/**
 * Settings (Figma 10), opened as a sheet from Profile and from the Friends tab's menu. Pages
 * push inside the sheet ([SheetStack]); back pops a page before it closes
 * the sheet. [start] opens straight at a page (its back arrow still leads to
 * the list).
 */
@Composable
fun SettingsSheet(onDismiss: () -> Unit, start: SettingsRoute = SettingsRoute.root) {
    val stack = if (start == SettingsRoute.root) rememberSheetStack(SettingsRoute.root) else rememberSheetStack(SettingsRoute.root, start)
    TrainySheet(onDismiss = onDismiss, scrollable = false) { close ->
        Box(Modifier.fillMaxSize()) {
            SheetStackHost(stack) { route ->
                Column(Modifier.fillMaxSize()) {
                    if (route == SettingsRoute.root) SheetTopBar(route.title, onClose = close)
                    else SheetTopBar(route.title, onBack = stack::pop)
                    SettingsPageFor(route, stack)
                }
            }
        }
    }
}

@Composable
private fun SettingsPageFor(route: SettingsRoute, stack: SheetStack<SettingsRoute>) {
    when (route) {
        SettingsRoute.root -> SettingsList(open = stack::push)
        SettingsRoute.myTrainAlerts -> MyTrainAlertsPage()
        SettingsRoute.friendAlerts -> FriendAlertsPage()
        SettingsRoute.calendar -> CalendarSyncPage()
        SettingsRoute.ticket -> TicketImportPage()
        SettingsRoute.liveUpdates -> LiveUpdatesPage()
        SettingsRoute.homeScreen -> HomeScreenWidgetsPage()
        SettingsRoute.units -> UnitsPage()
        SettingsRoute.importPast -> ImportPastTripsPage()
        SettingsRoute.account -> AccountDataPage()
        SettingsRoute.faq -> FAQPage()
        SettingsRoute.contact -> ContactPage()
        SettingsRoute.whatsNew -> WhatsNewPage()
        SettingsRoute.about -> AboutPage()
    }
}

/** The list of everything in Settings. */
@Composable
private fun SettingsList(open: (SettingsRoute) -> Unit) {
    val store = LocalAppStore.current
    val context = LocalContext.current
    val notifications = rememberNotificationAccess()
    val alarm = rememberWakeAlarmSwitch(store, notifications)
    var showPro by rememberSaveable { mutableStateOf(false) }

    SettingsPage {
        ProRow(isMember = store.isProMember, onClick = { showPro = true })

        SettingsGroup(title = "Alerts") {
            SettingsRow("My trains", icon = Icons.Rounded.Notifications, detail = "Departures, platforms, delays and arrivals", onClick = { open(SettingsRoute.myTrainAlerts) })
            SettingsRow(
                "Friends' trains",
                icon = Icons.Rounded.Group,
                value = store.friendAlertDefault.title,
                valueColor = MaterialTheme.colorScheme.primary,
                accessory = RowAccessory.none,
                onClick = { open(SettingsRoute.friendAlerts) },
            )
            SwitchRow(
                "Wake-up alarm",
                checked = store.wakeAlarm,
                onCheckedChange = alarm::set,
                icon = Icons.Rounded.Alarm,
                detail = "Before your stop, even on silent",
            )
        }

        SettingsGroup(title = "Automations") {
            SettingsRow("Calendar sync", icon = Icons.Rounded.CalendarMonth, detail = "Add trips to your calendar", value = if (CalendarSync.isOn) "On" else "Off", onClick = { open(SettingsRoute.calendar) })
            SettingsRow("Add from a ticket", icon = Icons.Rounded.ConfirmationNumber, detail = "Paste an IRCTC SMS or email to add its trains", onClick = { open(SettingsRoute.ticket) })
        }

        SettingsGroup(title = "Extensions") {
            SettingsRow(
                "Live updates",
                icon = Icons.Rounded.Bolt,
                detail = "Journey progress in the status bar and on the lock screen",
                value = if (LiveUpdateCenter.autoStart) "On" else "Off",
                onClick = { open(SettingsRoute.liveUpdates) },
            )
            SettingsRow("Home screen widgets", icon = Icons.Rounded.Widgets, detail = "Live train, next trip and My Trains", onClick = { open(SettingsRoute.homeScreen) })
        }

        SettingsGroup(title = "Customise") {
            SettingsRow("Units and time", icon = Icons.Rounded.Schedule, detail = UnitsSettings.shared.units.summary, onClick = { open(SettingsRoute.units) })
        }

        SettingsGroup(title = "Manage") {
            SettingsRow("Import past trips", icon = Icons.Rounded.History, detail = "Journeys from before you had Trainy", onClick = { open(SettingsRoute.importPast) })
            SettingsRow("Account data", icon = Icons.Rounded.Lock, detail = "Export or erase your data", onClick = { open(SettingsRoute.account) })
        }

        SettingsGroup(title = "Help centre") {
            SettingsRow("FAQ", icon = Icons.AutoMirrored.Rounded.HelpOutline, onClick = { open(SettingsRoute.faq) })
            SettingsRow("Contact us", icon = Icons.Rounded.Mail, onClick = { open(SettingsRoute.contact) })
            SettingsRow("What's new", icon = Icons.Rounded.AutoAwesome, onClick = { open(SettingsRoute.whatsNew) })
        }

        SettingsGroup(title = "More") {
            SettingsRow("Buy Me a Coffee", icon = Icons.Rounded.Coffee, iconTint = Coffee, accessory = RowAccessory.external, onClick = { context.openLink(TrainyLinks.coffee) })
            SettingsRow("Invite family", icon = Icons.Rounded.FamilyRestroom, accessory = RowAccessory.none, onClick = { context.shareText(inviteMessage(store.myShare?.code)) })
            SettingsRow("Rate Trainy", icon = Icons.Rounded.StarOutline, detail = "On Google Play", accessory = RowAccessory.external, onClick = { context.openPlayStore() })
            SettingsRow("About", icon = Icons.Rounded.Info, detail = "Version ${AppVersion.version} · Android", onClick = { open(SettingsRoute.about) })
        }

        Text(
            "Chai at every station, Trainy on every journey.",
            style = MaterialTheme.typography.bodySmall,
            fontStyle = FontStyle.Italic,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        )
    }
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/**
 * What Invite Family shares: the app's link and, when there is one, the code
 * to add you as a friend.
 */
private fun inviteMessage(code: String?): String {
    var text = "I use Trainy to follow my trains live in India. Get it here: ${TrainyLinks.playStore}"
    if (code != null) text += "\nThen open Friends, tap Add Friend and enter my code $code."
    return text
}

/** The Trainy Pro card at the top of Settings (Figma 10: yellow badge, title, chevron). */
@Composable
private fun ProRow(isMember: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(24.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .clickable(onClick = onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(TrainyColors.Yellow),
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Rounded.WorkspacePremium, null, tint = TrainyColors.OnYellow) }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text("Trainy Pro", style = MaterialTheme.typography.titleMedium)
            Text(
                if (isMember) "You're a member. Thank you." else "Passes for every traveller",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

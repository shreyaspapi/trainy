package app.trainy.ui.settings

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.FileDownload
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import app.trainy.core.ClockStyle
import app.trainy.core.DistanceUnit
import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.services.CalendarSync
import app.trainy.services.LiveUpdateCenter
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.store.UnitsSettings
import app.trainy.ui.account.AccountCard
import app.trainy.ui.account.EraseDataDialog
import app.trainy.ui.components.RowAccessory
import app.trainy.ui.components.SettingsFootnote
import app.trainy.ui.components.SettingsGroup
import app.trainy.ui.components.SettingsNotice
import app.trainy.ui.components.SettingsSectionLabel
import app.trainy.ui.components.SettingsRow
import app.trainy.ui.components.SwitchRow
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.ValueLine
import app.trainy.ui.components.rememberNotificationAccess
import app.trainy.ui.search.AddTrainSheet
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant

// The pages under Automations, Extensions, Customise and Manage in Settings
// (SettingsPages.swift). Help Centre and More are in SettingsHelpPages.kt.

private val cardShape = RoundedCornerShape(20.dp)

// MARK: Calendar Sync

/**
 * Adds each upcoming train in My Trains to the calendar ([CalendarSync]).
 * Turning it on asks for calendar access first (Android has no write-only
 * access like iOS, so it is READ/WRITE_CALENDAR); refused, the switch stays
 * off and a card explains how to allow it.
 */
@Composable
fun CalendarSyncPage() {
    val store = LocalAppStore.current
    val context = LocalContext.current
    val sync = CalendarSync
    var refused by rememberSaveable { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        sync.turnOn(store)
        refused = !sync.canWrite
    }
    LifecycleResumeEffect(Unit) {
        sync.refreshAccess()
        onPauseOrDispose { }
    }

    SettingsPage(intro = "Adds each upcoming train in My Trains to your calendar, with the PNR and coach when Trainy knows them.") {
        SettingsGroup {
            SwitchRow(
                title = "Add my trains to Calendar",
                checked = sync.isOn,
                onCheckedChange = { on ->
                    when {
                        !on -> sync.turnOff()
                        sync.canWrite -> sync.turnOn(store)
                        else -> ask.launch(sync.permissions)
                    }
                },
            )
            if (sync.isOn) SettingsRow("Trains added", value = "${sync.addedCount}")
        }

        sync.problem?.let { problem ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Error, null, tint = TrainyColors.Late, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(problem, style = MaterialTheme.typography.bodySmall, color = TrainyColors.Late)
            }
        }

        if ((refused && !sync.canWrite) || (sync.isOn && !sync.canWrite)) {
            SettingsNotice(
                title = "Calendar access is off",
                message = "Allow Trainy to use your calendar in Settings › Apps › Trainy › Permissions.",
                onClick = context::openAppSettings,
            )
        }

        SettingsFootnote("Times are the timetable times when a train is added. Trainy can't move an event later if the train runs late, so check Trainy on the day.")
        SettingsFootnote("Trainy only adds events; it never reads what's in your calendar. Events already added stay if you turn this off; delete them in your calendar.")
    }
}

// MARK: Add from a Ticket

private sealed interface TicketOutcome {
    data object Working : TicketOutcome
    data class Done(val title: String, val note: String) : TicketOutcome
    data class Failed(val message: String) : TicketOutcome
}

/**
 * Paste an IRCTC SMS or e-ticket email; every PNR in it can be looked up and
 * added, as Add Train does. Finished journeys go to the Passport.
 */
@Composable
fun TicketImportPage() {
    val store = LocalAppStore.current
    val clipboard = LocalClipboard.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    var text by rememberSaveable { mutableStateOf("") }
    val results = remember { mutableStateMapOf<String, TicketOutcome>() }
    val pnrs = remember(text) { app.trainy.core.TicketText.pnrs(text) }
    val waiting = pnrs.filter { results[it] == null || results[it] is TicketOutcome.Failed }

    fun add(pnr: String) {
        results[pnr] = TicketOutcome.Working
        scope.launch { results[pnr] = lookUp(store, pnr) }
    }

    SettingsPage(intro = "Paste the SMS or e-ticket email from IRCTC. Trainy finds the PNRs in it and adds each train.") {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FilledTonalButton(onClick = {
                scope.launch {
                    val pasted = clipboard.getClipEntry()?.clipData?.let { clip ->
                        (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).text?.toString() }.joinToString("\n")
                    }
                    if (!pasted.isNullOrEmpty()) text = pasted
                }
            }) {
                Icon(Icons.Rounded.ContentPaste, null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Paste")
            }
            Spacer(Modifier.weight(1f))
            if (text.isNotEmpty()) TextButton(onClick = { text = ""; results.clear() }) { Text("Clear") }
        }

        TextField(
            value = text,
            onValueChange = { text = it },
            placeholder = { Text("Or paste or type the ticket here") },
            minLines = 4,
            maxLines = 10,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
            shape = RoundedCornerShape(16.dp),
            colors = TextFieldDefaults.colors(
                focusedIndicatorColor = Color.Transparent,
                unfocusedIndicatorColor = Color.Transparent,
                unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            ),
            modifier = Modifier.fillMaxWidth(),
        )

        if (text.isNotBlank() && pnrs.isEmpty()) SettingsFootnote("No 10-digit PNR found in this text.")

        if (pnrs.isNotEmpty()) {
            SettingsGroup(title = if (pnrs.size == 1) "PNR found" else "${pnrs.size} PNRs found") {
                for (pnr in pnrs) TicketRow(pnr, results[pnr]) { focus.clearFocus(); add(pnr) }
            }
            if (waiting.size > 1) {
                Button(
                    onClick = { focus.clearFocus(); waiting.forEach(::add) },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                ) { Text("Add all ${waiting.size}") }
            }
        }

        SettingsFootnote("Journeys that are already over go to your Passport. Trainy reads only what you paste here.")
    }
}

/** Looks the booking up and adds it, as Add Train does. */
private suspend fun lookUp(store: AppStore, pnr: String): TicketOutcome = try {
    val pending = store.find(pnr)
    val title = "${pending.trip.number} ${pending.trip.name}"
    when {
        store.isFollowing(pending) -> TicketOutcome.Done(title, "Already in My Trains")
        store.pastTrips.any { it.id == pending.trip.id } -> TicketOutcome.Done(title, "Already in your Passport")
        else -> {
            val passport = store.goesToPassport(pending)
            store.add(pending)
            TicketOutcome.Done(title, if (passport) "Added to your Passport" else "Added to My Trains")
        }
    }
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    TicketOutcome.Failed(AppStore.describe(e))
}

@Composable
private fun TicketRow(pnr: String, outcome: TicketOutcome?, onAdd: () -> Unit) {
    SettingsRow(
        title = Format.pnr(pnr),
        detail = when (outcome) {
            is TicketOutcome.Done -> "${outcome.title} · ${outcome.note}"
            is TicketOutcome.Failed -> outcome.message
            TicketOutcome.Working -> "Looking it up…"
            null -> null
        },
        trailing = {
            when (outcome) {
                TicketOutcome.Working -> CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.5.dp)
                is TicketOutcome.Done -> Icon(Icons.Rounded.CheckCircle, "Added", tint = TrainyColors.OnTime)
                is TicketOutcome.Failed -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Error, null, tint = TrainyColors.Late, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    FilledTonalButton(onClick = onAdd) { Text("Add") }
                }
                null -> FilledTonalButton(onClick = onAdd) { Text("Add") }
            }
        },
    )
}

// MARK: Live updates

/**
 * Live updates (iOS Live Activities): the train in the status bar and on the
 * lock screen, kept current by Trainy's server. The switch lets one start by
 * itself a few hours before departure ([LiveUpdateCenter.autoStart]).
 */
@Composable
fun LiveUpdatesPage() {
    val store = LocalAppStore.current
    val live = LiveUpdateCenter
    val notifications = rememberNotificationAccess()
    var enabled by remember { mutableStateOf(live.isEnabled) }
    LifecycleResumeEffect(Unit) {
        enabled = live.isEnabled
        onPauseOrDispose { }
    }
    SettingsPage(intro = "Your train in the status bar and on the lock screen: the next stop, your platform and how late it runs, without opening Trainy.") {
        if (!enabled) {
            SettingsNotice(
                title = "Live updates are off for Trainy",
                message = "Turn on notifications for Trainy, and its Live updates channel, in Settings.",
                onClick = notifications::openSettings,
            )
        }
        SettingsGroup {
            SwitchRow(
                title = "Go live by itself a few hours before my train leaves",
                checked = live.autoStart,
                onCheckedChange = {
                    live.autoStart = it
                    // A train leaving within the next few hours goes live now, not at the next refresh.
                    live.storeChanged(store)
                },
            )
        }
        SettingsFootnote("Trainy starts the live update about 3 hours before departure, and its server keeps it current while the app is closed. You can also start one from a train's page.")
        SettingsFootnote("Live updates are part of Trainy Pro.")
    }
}

// MARK: Widgets

/** How to add Trainy's Home screen widgets on Android. (iOS draws widget previews here.) */
@Composable
fun HomeScreenWidgetsPage() {
    SettingsPage(intro = "Your train on its way, or the next one you take, at a glance.") {
        NumberedSteps(
            listOf(
                "Touch and hold an empty part of your Home screen.",
                "Tap Widgets.",
                "Find Trainy and choose Next train, or My Trains for the large one.",
                "Touch and hold the widget, then drag it where you want it.",
            ),
        )
        SettingsFootnote("Next train shows the train in My Trains that is on its way now, or else the next one to leave. My Trains adds the ones after it. Both move on by themselves when your train leaves and arrives.")
    }
}

/** Short how-to steps with a number in a yellow circle. */
@Composable
internal fun NumberedSteps(steps: List<String>) {
    TrainyCard(shape = cardShape) {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            steps.forEachIndexed { index, step ->
                Row(verticalAlignment = Alignment.Top) {
                    Box(Modifier.size(26.dp).clip(CircleShape).background(TrainyColors.Yellow), contentAlignment = Alignment.Center) {
                        Text("${index + 1}", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, color = TrainyColors.OnYellow)
                    }
                    Spacer(Modifier.width(12.dp))
                    Text(step, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 3.dp))
                }
            }
        }
    }
}

// MARK: Units and Time

/** 24 or 12-hour times, km or miles, each with an example. */
@Composable
fun UnitsPage() {
    val store = LocalAppStore.current
    val settings = UnitsSettings.shared
    val units = settings.units
    // 17:00 IST, to show what each choice looks like.
    val sample = remember { (IST.date("2026-12-09") ?: Instant.now()).plusSeconds(17 * 3600) }

    SettingsPage(intro = "How Trainy shows times and distances. Times are always Indian Standard Time, the time at the station.") {
        SettingsGroup(title = "Time") {
            for (clock in listOf(ClockStyle.twentyFour, ClockStyle.twelve)) {
                Choice(clock.title, IST.time(sample, clock), selected = units.clock == clock) {
                    settings.update(units.copy(clock = clock), store)
                }
            }
        }
        SettingsGroup(title = "Distance") {
            for (unit in listOf(DistanceUnit.km, DistanceUnit.miles)) {
                Choice(unit.title, Format.distance(km = 1386, unit = unit), selected = units.distance == unit) {
                    settings.update(units.copy(distance = unit), store)
                }
            }
        }
        SettingsFootnote("Used across Trainy, the Home screen widgets and live updates.")
    }
}

@Composable
private fun Choice(title: String, example: String, selected: Boolean, onClick: () -> Unit) {
    SettingsRow(
        title = title,
        value = example,
        onClick = onClick,
        trailing = {
            Icon(
                Icons.Rounded.Check,
                if (selected) "Selected" else null,
                tint = if (selected) MaterialTheme.colorScheme.primary else Color.Transparent,
                modifier = Modifier.size(24.dp),
            )
        },
    )
}

// MARK: Import Past Trips

/** Journeys from before Trainy, added by PNR or by train number and date; they go to the Passport. */
@Composable
fun ImportPastTripsPage() {
    // null: closed; true: by PNR; false: by train number.
    var adding by rememberSaveable { mutableStateOf<Boolean?>(null) }
    SettingsPage(intro = "Add journeys you took before you had Trainy. They go straight to your Passport, with the distance and the line on the map.") {
        SettingsGroup {
            SettingsRow(
                title = "Add by PNR",
                icon = Icons.Rounded.ConfirmationNumber,
                detail = "Brings the class and berth along, while the railway can still look the booking up.",
                onClick = { adding = true },
            )
            SettingsRow(
                title = "Add by train number and date",
                icon = Icons.Rounded.Tag,
                detail = "For any journey. Pick the day the train left its first station.",
                onClick = { adding = false },
            )
        }
        SettingsFootnote("When a journey is already over, the button says Add to Passport instead of Add to My Trains.")
    }
    adding?.let { byPNR -> AddTrainSheet(onDismiss = { adding = null }, startWithPNR = byPNR) }
}

// MARK: Account Data

/**
 * What Trainy keeps on this phone and in the backup, the account, export
 * (to a file the user picks) and erase.
 */
@Composable
fun AccountDataPage() {
    val store = LocalAppStore.current
    val context = LocalContext.current
    var confirmReset by rememberSaveable { mutableStateOf(false) }
    var exportMessage by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        exportMessage = try {
            val stream = context.contentResolver.openOutputStream(uri) ?: error("no stream")
            DataExport.write(store, stream)
            "Your data was saved." to true
        } catch (_: Exception) {
            "Your data couldn't be prepared for export." to false
        }
    }

    SettingsPage(intro = "What Trainy keeps for you on this phone and, when you sign in, in your backup.") {
        TrainyCard(shape = cardShape) {
            ValueLine("Trains followed", "${store.trips.size}")
            HorizontalDivider(Modifier.padding(vertical = 6.dp))
            ValueLine("Friends", "${store.friends.size}")
            HorizontalDivider(Modifier.padding(vertical = 6.dp))
            ValueLine("Past trips", "${store.pastTrips.size}")
        }

        SettingsSectionLabel("Account")
        AccountCard()

        SettingsGroup(title = "Your data") {
            SettingsRow(
                title = "Export my data",
                icon = Icons.Rounded.FileDownload,
                iconTint = MaterialTheme.colorScheme.primary,
                titleColor = MaterialTheme.colorScheme.primary,
                detail = "A JSON file with your trains, past trips, friends' names and settings. It never includes your sign-in or sharing keys.",
                accessory = RowAccessory.none,
                onClick = { save.launch(DataExport.fileName) },
            )
            SettingsRow(
                title = "Erase my trains, friends and history",
                titleColor = MaterialTheme.colorScheme.error,
                onClick = { confirmReset = true },
                accessory = RowAccessory.none,
            )
        }
        exportMessage?.let { (message, ok) ->
            Text(message, style = MaterialTheme.typography.bodySmall, color = if (ok) TrainyColors.OnTime else TrainyColors.Late)
        }
    }
    if (confirmReset) EraseDataDialog(onDismiss = { confirmReset = false })
}

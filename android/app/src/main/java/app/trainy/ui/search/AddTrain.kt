package app.trainy.ui.search

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.trainy.core.IST
import app.trainy.core.StationRef
import app.trainy.core.TrainRef
import app.trainy.core.TrainResult
import app.trainy.core.tr
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.store.PendingTrip
import app.trainy.ui.components.Overline
import app.trainy.ui.components.PrimaryButton
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TrainyTextField
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.components.statusColor
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

private enum class AddMode {
    pnr, train, route;

    val title: String get() = when (this) {
        pnr -> "PNR"
        train -> tr("Train no.")
        route -> tr("Route")
    }
}

/**
 * Add a train (iOS `AddTrainView`, Figma 14): by PNR, which brings the coach
 * and berth along, by train number and day, or by route.
 *
 * @param startWithPNR opens on the PNR tab instead of the train number.
 * @param forFriend adds the train to the Friends tab under a friend's name instead of My Trains.
 */
@Composable
fun AddTrainSheet(onDismiss: () -> Unit, startWithPNR: Boolean = false, forFriend: Boolean = false) {
    var mode by rememberSaveable { mutableStateOf(if (startWithPNR) AddMode.pnr else AddMode.train) }
    val modes = if (forFriend) listOf(AddMode.pnr, AddMode.train) else AddMode.entries
    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(title = if (forFriend) tr("Add a friend's train") else tr("Add train"), onClose = close)
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            modes.forEachIndexed { index, item ->
                SegmentedButton(
                    selected = mode == item,
                    onClick = { mode = item },
                    shape = SegmentedButtonDefaults.itemShape(index, modes.size),
                ) { Text(item.title) }
            }
        }
        Spacer(Modifier.height(16.dp))
        // A new tab starts empty, as switching the iOS picker clears the field.
        key(mode) {
            when (mode) {
                AddMode.route -> FindTrainsContent()
                else -> AddTrainContent(initialByPNR = mode == AddMode.pnr, showPicker = false, forFriend = forFriend)
            }
        }
    }
}

/**
 * Add a train by PNR or by train number and date (iOS `AddTrainContent`).
 * Nothing is added until the user taps the add button under the result.
 *
 * @param initialByPNR starts on PNR rather than train number.
 * @param initialText what the field starts with.
 * @param autoSearch looks the train up as soon as the view appears (used from Search).
 * @param showPicker shows the PNR / Train number switch (the Add train sheet has its own tabs).
 * @param onOpenTrain when given, a train that is already in My Trains can be opened from here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AddTrainContent(
    initialByPNR: Boolean = true,
    initialText: String = "",
    autoSearch: Boolean = false,
    showPicker: Boolean = true,
    forFriend: Boolean = false,
    onOpenTrain: ((String) -> Unit)? = null,
) {
    val store = LocalAppStore.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val haptics = LocalHapticFeedback.current
    val ticket = rememberTicketPaste()

    // What was typed and picked survives rotation; results are looked up again.
    var byPNR by rememberSaveable { mutableStateOf(initialByPNR) }
    var text by rememberSaveable { mutableStateOf(initialText) }
    var date by rememberSaveable { mutableStateOf(Instant.now()) }
    var pending by remember { mutableStateOf<PendingTrip?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var working by remember { mutableStateOf(false) }
    var added by remember { mutableStateOf(false) }
    var suggestions by remember { mutableStateOf<List<TrainRef>>(emptyList()) }
    var friendName by rememberSaveable { mutableStateOf("") }
    var pickingDate by remember { mutableStateOf(false) }

    val digits = text.filter { it.isDigit() }
    val canSearch = !working && digits.length == (if (byPNR) 10 else 5)
    val cleanName = friendName.trim()
    fun query() = if (byPNR) "pnr:${text.filter { it.isDigit() }}" else "train:${text.filter { it.isDigit() }}:${IST.isoDay(date)}"

    // A result for other input must not be added under the new one.
    fun forgetResult() { pending = null; added = false; message = null }
    fun setText(value: String) { if (value != text) { text = value; forgetResult() } }

    // Reads the state afresh: it also runs right after the field was set (paste, suggestion).
    fun search() {
        val number = text.filter { it.isDigit() }
        if (working || number.length != (if (byPNR) 10 else 5)) {
            message = if (byPNR) tr("A PNR has 10 digits.") else tr("A train number has 5 digits.")
            return
        }
        focus.clearFocus()
        working = true
        message = null
        // What was asked; an answer that arrives after it changed is dropped.
        val asked = query()
        val day = date
        val pnrMode = byPNR
        scope.launch {
            try {
                val result = if (pnrMode) store.find(pnr = number) else store.find(train = number, date = day)
                if (asked != query()) return@launch
                pending = result
                added = !forFriend && store.isFollowing(result)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (asked != query()) return@launch
                pending = null
                message = AppStore.describe(e)
            } finally {
                working = false
            }
        }
    }

    LaunchedEffect(Unit) { if (autoSearch) search() }
    LaunchedEffect(text, byPNR) {
        if (byPNR || text.length < 2 || text.count { it.isDigit() } == 5) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(250)
        val found = store.searchTrains(text)
        if (isActive) suggestions = found
    }

    Column(Modifier.fillMaxWidth().animateContentSize(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        if (forFriend) {
            TrainyTextField(
                value = friendName,
                onValueChange = { friendName = it.take(40); added = false },
                label = tr("Friend's name"),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (showPicker) {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                listOf(true to "PNR", false to tr("Train number")).forEachIndexed { index, (value, title) ->
                    SegmentedButton(
                        selected = byPNR == value,
                        onClick = {
                            if (byPNR != value) {
                                byPNR = value
                                text = ""
                                suggestions = emptyList()
                                forgetResult()
                            }
                        },
                        shape = SegmentedButtonDefaults.itemShape(index, 2),
                    ) { Text(title) }
                }
            }
        }

        PillField(
            value = text,
            onValueChange = ::setText,
            placeholder = if (byPNR) tr("10-digit PNR") else tr("5-digit train number or name"),
            keyboardType = if (byPNR) KeyboardType.Number else KeyboardType.Text,
            imeAction = ImeAction.Search,
            monospaced = true,
            onSubmit = ::search,
            trailing = if (byPNR) {
                {
                    IconButton(onClick = {
                        ticket.paste { setText(it); search() }?.let { message = it }
                    }) { Icon(Icons.Rounded.ContentPaste, tr("Paste ticket"), tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            } else null,
        )
        TicketPasteChooser(ticket) { setText(it); search() }

        if (!byPNR) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .clickable { pickingDate = true }
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.CalendarMonth, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(16.dp))
                Text(tr("Journey starts"), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text(IST.shortDate(date), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
            if (pending == null && suggestions.isNotEmpty() && digits.length != 5) {
                Column {
                    for (train in suggestions.take(6)) {
                        SuggestionRow(train) {
                            setText(train.number)
                            focus.clearFocus()
                            search()
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    }
                }
            }
        }

        PrimaryButton(
            onClick = ::search,
            enabled = canSearch,
            tonal = true,
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (working) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onSecondaryContainer)
                Spacer(Modifier.width(10.dp))
            }
            Text(if (working) tr("Looking…") else if (byPNR) tr("Find booking") else tr("Find train"))
        }

        message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = TrainyColors.Late) }

        pending?.let { found ->
            FoundCard(found, byPNR)
            val openable = added && onOpenTrain != null && store.trips.any { it.id == found.trip.id }
            PrimaryButton(
                onClick = {
                    if (openable) { onOpenTrain?.invoke(found.trip.id); return@PrimaryButton }
                    if (forFriend) {
                        if (!store.addForFriend(found, name = cleanName)) {
                            message = if (store.isSignedIn) tr("This train couldn't be added. Try again.") else tr("Sign in with Apple to add friends.")
                            return@PrimaryButton
                        }
                    } else {
                        store.add(found)
                    }
                    message = null
                    added = true
                    haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                },
                enabled = openable || !(added || (forFriend && cleanName.isEmpty())),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(
                    when {
                        openable -> Icons.AutoMirrored.Rounded.ArrowForward
                        added -> Icons.Rounded.Check
                        else -> Icons.Rounded.Add
                    },
                    null,
                )
                Spacer(Modifier.width(10.dp))
                Text(if (openable) tr("Open in My Trains") else addTitle(store, found, forFriend, cleanName, added))
            }
            if (forFriend && cleanName.isEmpty()) {
                Text(tr("Add your friend's name first."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }

    if (pickingDate) {
        // Train days are Indian days: the picker works in UTC midnights, which
        // are turned into the same calendar day in India both ways.
        val state = rememberDatePickerState(
            initialSelectedDateMillis = date.atZone(IST.zone).toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
        DatePickerDialog(
            onDismissRequest = { pickingDate = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { millis ->
                        val picked = LocalDate.ofEpochDay(Math.floorDiv(millis, 86_400_000L)).atStartOfDay(IST.zone).toInstant()
                        if (IST.isoDay(picked) != IST.isoDay(date)) forgetResult()
                        date = picked
                    }
                    pickingDate = false
                }) { Text(tr("OK")) }
            },
            dismissButton = { TextButton(onClick = { pickingDate = false }) { Text(tr("Cancel")) } },
        ) { DatePicker(state) }
    }
}

private fun addTitle(store: AppStore, pending: PendingTrip, forFriend: Boolean, name: String, added: Boolean): String {
    if (forFriend) {
        if (added) return tr("Added to Friends")
        val first = name.split(" ").firstOrNull().orEmpty()
        return if (first.isEmpty()) tr("Add to Friends") else tr("Add as %@'s Train", first)
    }
    // A journey that's already over goes straight to the Passport.
    if (store.goesToPassport(pending)) return if (added) tr("In Your Passport") else tr("Add to Passport")
    if (!added && store.addsBooking(pending)) return tr("Add booking to this train")
    return if (added) tr("In My Trains") else tr("Add to My Trains")
}

@Composable
private fun SuggestionRow(train: TrainRef, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onClick).padding(horizontal = 4.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Train, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(10.dp))
        Text("${train.number} · ${train.name}", style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The booking or train that was found (Figma 14 "Booking found" card). */
@Composable
private fun FoundCard(pending: PendingTrip, byPNR: Boolean) {
    val trip = pending.trip
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(colors.surfaceContainer).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.CheckCircle, null, tint = TrainyColors.OnTime, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Overline(if (byPNR) tr("Booking found") else tr("Train found"), color = TrainyColors.OnTime, modifier = Modifier.weight(1f))
            Text(trip.statusValue, style = MaterialTheme.typography.labelLarge, color = statusColor(trip.statusKind), maxLines = 1)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(TrainyColors.Route),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Rounded.Train, null, tint = Color.White) }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(trip.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val detail = listOfNotNull(trip.number, trip.date, trip.seat?.className).filter { it.isNotEmpty() }.joinToString(" · ")
                Text(detail, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 1)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Endpoint(trip.fromCode, "${trip.dep} · ${trip.fromStation}", Alignment.Start, Modifier.weight(1f))
            Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, tint = colors.onSurfaceVariant, modifier = Modifier.padding(horizontal = 8.dp).size(18.dp))
            Endpoint(trip.toCode, "${trip.arr} · ${trip.toStation}", Alignment.End, Modifier.weight(1f))
        }
        if (trip.passengers.isNotEmpty()) {
            HorizontalDivider(color = colors.outlineVariant)
            for (passenger in trip.passengers) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(passenger.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f), maxLines = 1)
                    Text(passenger.current, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = statusColor(passenger.kind), maxLines = 1)
                }
            }
        }
        val seat = trip.seat
        Text(
            if (seat != null) tr("%@ · Coach %@ · Berth %@ · %@", trip.date, seat.coach, seat.berth, seat.className) else "${trip.date} · ${trip.duration}",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
        )
    }
}

@Composable
private fun Endpoint(code: String, detail: String, alignment: Alignment.Horizontal, modifier: Modifier) {
    Column(modifier, horizontalAlignment = alignment) {
        Text(code, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, maxLines = 1)
        Text(
            detail,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = if (alignment == Alignment.End) TextAlign.End else TextAlign.Start,
        )
    }
}

// MARK: Trains between two stations

private enum class Slot { from, to }

/**
 * Direct trains between two stations on one of the next seven days (iOS
 * `FindTrainsContent`, Figma 16). Tapping a result asks whether to follow it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FindTrainsContent() {
    val store = LocalAppStore.current
    var from by remember { mutableStateOf(StationRef(code = "NDLS", name = "New Delhi")) }
    var to by remember { mutableStateOf(StationRef(code = "MMCT", name = "Mumbai Central")) }
    var day by remember { mutableIntStateOf(1) }
    var picking by remember { mutableStateOf<Slot?>(null) }
    var results by remember { mutableStateOf<List<TrainResult>>(emptyList()) }
    var message by remember { mutableStateOf<String?>(null) }
    var isSample by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var prompt by remember { mutableStateOf<FollowPrompt?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    // Today and the next six days, in Indian time.
    val today = Instant.now().atZone(IST.zone).toLocalDate()
    val days = (0 until 7).map { today.plusDays(it.toLong()).atStartOfDay(IST.zone).toInstant() }
    fun dayTitle(index: Int) = when (index) {
        0 -> tr("Today")
        1 -> tr("Tomorrow")
        else -> IST.shortDate(days[index])
    }

    LaunchedEffect(from.code, to.code, day, reload) {
        if (from.code == to.code) {
            results = emptyList()
            message = tr("Pick two different stations.")
            loading = false
            return@LaunchedEffect
        }
        loading = true
        val result = store.trainsBetween(from = from.code, to = to.code, date = days[day.coerceAtMost(days.lastIndex)])
        // Another route or day was picked meanwhile; its own load fills the list.
        if (!isActive) return@LaunchedEffect
        results = result.value
        message = result.message
        isSample = result.isSample
        loading = false
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(MaterialTheme.colorScheme.surfaceContainer)
                .padding(start = 16.dp, end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                StationSlot(tr("From"), from) { picking = Slot.from }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                StationSlot(tr("To"), to) { picking = Slot.to }
            }
            Spacer(Modifier.width(8.dp))
            FilledTonalIconButton(
                onClick = { val previous = from; from = to; to = previous },
                modifier = Modifier.size(44.dp),
            ) { Icon(Icons.Rounded.SwapVert, tr("Swap stations")) }
        }

        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(days.size) { index ->
                FilterChip(
                    selected = index == day,
                    onClick = { day = index },
                    label = { Text(dayTitle(index)) },
                    leadingIcon = if (index == day) ({ Icon(Icons.Rounded.Check, null, Modifier.size(18.dp)) }) else null,
                )
            }
        }

        when {
            loading && results.isEmpty() -> LoadingRow(tr("Finding trains…"))
            results.isEmpty() -> InlineMessage(message ?: tr("No trains found."), retry = { reload++ })
            else -> {
                Overline(if (results.size == 1) tr("%lld direct train · sorted by departure", results.size) else tr("%lld direct trains · sorted by departure", results.size))
                if (isSample) {
                    Text(
                        tr("Sample results. Connect to the Trainy server to search real routes."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                for (result in results) {
                    ResultCard(result) {
                        prompt = FollowPrompt.of(result, date = days[day.coerceAtMost(days.lastIndex)], dayTitle = dayTitle(day))
                    }
                }
            }
        }
    }

    picking?.let { slot ->
        StationPickerSheet(
            title = if (slot == Slot.from) tr("From") else tr("To"),
            onPick = { if (slot == Slot.from) from = it else to = it },
            onDismiss = { picking = null },
        )
    }
    FollowPromptDialogs(prompt, onDismiss = { prompt = null })
}

@Composable
private fun StationSlot(label: String, station: StationRef, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClickLabel = tr("Choose another station"), onClick = onClick).padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(56.dp))
        Text(station.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(station.code, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** One direct train: times, duration, name, how punctual it is and seats per class. */
@Composable
private fun ResultCard(result: TrainResult, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(colors.surfaceContainer).clickable(onClick = onClick).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(result.times, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            Text(result.duration, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Train, null, tint = colors.onSurfaceVariant, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text(result.title, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(6.dp))
            Text(result.punctuality, style = MaterialTheme.typography.labelLarge, color = statusColor(result.punctualityKind), maxLines = 1)
        }
        if (result.classes.isNotEmpty()) {
            Row(
                Modifier.padding(top = 4.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (item in result.classes) {
                    Row(
                        Modifier.clip(RoundedCornerShape(8.dp)).background(colors.surfaceContainerHighest).padding(horizontal = 10.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Text(item.code, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                        Text(item.status, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = statusColor(item.kind))
                        if (item.fare.isNotEmpty()) Text(item.fare, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

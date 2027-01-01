package app.trainy.ui.search

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.ListAlt
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Route
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.trainy.core.Format
import app.trainy.core.SampleData
import app.trainy.core.StationRef
import app.trainy.core.TrainRef
import app.trainy.core.Trip
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.CloseButton
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.Overline
import app.trainy.ui.train.StationBoardSheet
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/** A page opened from the search list, shown in place of the list. Serializable so it survives rotation. */
private sealed interface SearchPage : java.io.Serializable {
    data object Route : SearchPage
    data class Train(val number: String) : SearchPage
    data class PNR(val pnr: String) : SearchPage
    data object PickBoard : SearchPage
}

/** What the filter chips under the field show. None picked shows everything. */
private enum class SearchFilter {
    trains, stations, pnr;

    val title: String get() = when (this) {
        trains -> tr("Trains")
        stations -> tr("Stations")
        pnr -> "PNR"
    }
}

/**
 * Search, as a full-screen M3 search view over the app (Figma 06), in place
 * of the iOS search sheet.
 *
 * Type a train, a station or a PNR, or pick one of the ways to find a train.
 * Picking a train that is already in My Trains opens it ([onOpenTrain]);
 * any other train opens its page, which looks it up and offers to add it.
 * A station opens its live board. Back steps out of an open page first,
 * then closes search.
 */
@Composable
fun SearchScreen(onClose: () -> Unit, onOpenTrain: (tripID: String) -> Unit) {
    FullScreenPage(onDismiss = onClose) {
        SearchContent(onClose, onOpenTrain)
    }
}

@Composable
private fun SearchContent(onClose: () -> Unit, onOpenTrain: (String) -> Unit) {
    val store = LocalAppStore.current
    val focus = LocalFocusManager.current
    var text by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableStateOf<SearchPage?>(null) }
    var board by rememberSaveable { mutableStateOf<StationRef?>(null) }
    var filters by rememberSaveable { mutableStateOf(emptySet<SearchFilter>()) }
    var trains by remember { mutableStateOf<List<TrainRef>>(emptyList()) }
    var stations by remember { mutableStateOf<List<StationRef>>(emptyList()) }

    val digits = text.filter { it.isDigit() }
    fun shows(filter: SearchFilter) = filters.isEmpty() || filter in filters

    fun open(value: SearchPage?) {
        focus.clearFocus()
        page = value
    }

    /** A saved train opens in My Trains; any other gets its own page. */
    fun pickTrain(number: String) {
        val saved = store.trips.firstOrNull { it.number == number }
        if (saved != null) {
            focus.clearFocus()
            onOpenTrain(saved.id)
        } else {
            open(SearchPage.Train(number))
        }
    }

    fun pickStation(station: StationRef) {
        focus.clearFocus()
        board = station
    }

    /** The keyboard's Go key opens the most likely match. */
    fun submit() {
        when {
            digits.length == 10 -> open(SearchPage.PNR(digits))
            digits.length == 5 -> pickTrain(digits)
            trains.isNotEmpty() -> pickTrain(trains.first().number)
            stations.isNotEmpty() -> pickStation(stations.first())
        }
    }

    LaunchedEffect(text) {
        val query = text.trim()
        if (query.length < 2) {
            trains = emptyList()
            stations = emptyList()
            return@LaunchedEffect
        }
        delay(200)
        val foundTrains = store.searchTrains(query)
        val foundStations = store.searchStations(query)
        if (!isActive) return@LaunchedEffect
        trains = foundTrains
        stations = foundStations
    }

    BackHandler(enabled = page != null) { open(null) }

    Column(Modifier.fillMaxSize().imePadding()) {
        val current = page
        if (current == null) {
            SearchBarTop(text = text, onText = { text = it }, onBack = onClose, onSubmit = ::submit)
        } else {
            PageTop(title = title(current), subtitle = subtitle(current), onBack = { open(null) }, onClose = onClose)
        }

        AnimatedContent(
            targetState = page,
            transitionSpec = { (slideInHorizontally { it / 3 } + fadeIn()) togetherWith fadeOut() },
            label = "search-page",
            modifier = Modifier.weight(1f),
        ) { shown ->
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
                    .navigationBarsPadding(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Spacer(Modifier.height(4.dp))
                when (shown) {
                    null -> {
                        FilterRow(filters) { filter -> filters = if (filter in filters) filters - filter else filters + filter }
                        if (text.isBlank()) {
                            if (shows(SearchFilter.trains) || shows(SearchFilter.stations)) {
                                FrequentlyUsed(store.trips, shows(SearchFilter.trains), shows(SearchFilter.stations), ::pickTrain, ::pickStation)
                            }
                            if (shows(SearchFilter.pnr)) PnrCard(initial = "", onLookUp = { open(SearchPage.PNR(it)) })
                            if (filters.isEmpty()) {
                                More(
                                    onRoute = { open(SearchPage.Route) },
                                    onNumber = { open(SearchPage.Train("")) },
                                    onPNR = { open(SearchPage.PNR("")) },
                                    onBoard = { open(SearchPage.PickBoard) },
                                    onRandom = { SampleData.trains.randomOrNull()?.let { pickTrain(it.number) } },
                                )
                            }
                        } else {
                            Results(
                                text = text,
                                digits = digits,
                                trains = if (shows(SearchFilter.trains)) trains else emptyList(),
                                stations = if (shows(SearchFilter.stations)) stations else emptyList(),
                                saved = store.trips,
                                onPNR = { open(SearchPage.PNR(digits)) },
                                onTrain = ::pickTrain,
                                onStation = ::pickStation,
                            )
                            if (shows(SearchFilter.pnr)) {
                                Overline(tr("Add by PNR"), modifier = Modifier.padding(top = 8.dp))
                                PnrCard(initial = if (digits.length == 10) digits else "", onLookUp = { open(SearchPage.PNR(it)) })
                            }
                        }
                    }
                    SearchPage.Route -> FindTrainsContent()
                    is SearchPage.Train -> key("train-${shown.number}") {
                        AddTrainContent(initialByPNR = false, initialText = shown.number, autoSearch = shown.number.length == 5, onOpenTrain = onOpenTrain)
                    }
                    is SearchPage.PNR -> key("pnr-${shown.pnr}") {
                        AddTrainContent(initialByPNR = true, initialText = shown.pnr, autoSearch = shown.pnr.length == 10, onOpenTrain = onOpenTrain)
                    }
                    SearchPage.PickBoard -> StationList(onPick = ::pickStation)
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }

    board?.let { station ->
        StationBoardSheet(code = station.code, name = station.name, onDismiss = { board = null })
    }
}

private fun title(page: SearchPage) = when (page) {
    SearchPage.Route -> tr("Find trains")
    is SearchPage.Train -> tr("Train number")
    is SearchPage.PNR -> "PNR"
    SearchPage.PickBoard -> tr("Station board")
}

private fun subtitle(page: SearchPage) = when (page) {
    SearchPage.Route -> tr("Direct trains between two stations")
    is SearchPage.Train -> tr("Pick the day the train starts")
    is SearchPage.PNR -> tr("Brings your coach and berth along")
    SearchPage.PickBoard -> tr("Departures and arrivals at a station")
}

// MARK: Top bars

/** The expanded M3 search bar: back, the field (focused on open), clear. */
@Composable
private fun SearchBarTop(text: String, onText: (String) -> Unit, onBack: () -> Unit, onSubmit: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(Unit) { focusRequester.requestFocus() }
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.surfaceContainerHigh)
            .statusBarsPadding()
            .height(72.dp)
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, tr("Close search")) }
        Box(Modifier.weight(1f).padding(horizontal = 8.dp), contentAlignment = Alignment.CenterStart) {
            if (text.isEmpty()) {
                Text(tr("Train, station or PNR"), style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant, maxLines = 1)
            }
            BasicTextField(
                value = text,
                onValueChange = onText,
                singleLine = true,
                textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface),
                cursorBrush = SolidColor(colors.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onGo = { onSubmit() }),
                modifier = Modifier
                    .fillMaxWidth()
                    .focusRequester(focusRequester)
                    .semantics { contentDescription = tr("Search trains, stations or PNR") },
            )
        }
        if (text.isNotEmpty()) {
            IconButton(onClick = { onText("") }) { Icon(Icons.Rounded.Close, tr("Clear")) }
        }
    }
}

/** The bar while a page is open: back to the list, the page's title, close search. */
@Composable
private fun PageTop(title: String, subtitle: String, onBack: () -> Unit, onClose: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(start = 4.dp, end = 16.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, tr("Back")) }
        Spacer(Modifier.width(4.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
        CloseButton(onClose)
    }
}

@Composable
private fun FilterRow(selected: Set<SearchFilter>, onToggle: (SearchFilter) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (filter in SearchFilter.entries) {
            val on = filter in selected
            FilterChip(
                selected = on,
                onClick = { onToggle(filter) },
                label = { Text(filter.title) },
                leadingIcon = if (on) ({ Icon(Icons.Rounded.Check, null, Modifier.size(18.dp)) }) else null,
            )
        }
    }
}

// MARK: Empty field

/**
 * The user's own trains and stations first (or popular ones), as iOS: up to
 * three trains, then stations so the list stays about five rows long.
 */
@Composable
private fun FrequentlyUsed(
    trips: List<Trip>,
    showTrains: Boolean,
    showStations: Boolean,
    onTrain: (String) -> Unit,
    onStation: (StationRef) -> Unit,
) {
    val seenTrains = mutableSetOf<String>()
    val uniqueTrips = trips.filter { seenTrains.add(it.number) }
    val trainRows = if (showTrains) uniqueTrips.take(3) else emptyList()

    val seenStations = mutableSetOf<String>()
    val uniqueStations = buildList {
        for (trip in trips) {
            for ((code, name) in listOf(trip.fromCode to trip.fromStation, trip.toCode to trip.toStation)) {
                if (seenStations.add(code)) add(StationRef(code = code, name = name))
            }
        }
        for (code in listOf("NDLS", "MMCT", "HWH", "SBC")) {
            if (seenStations.add(code)) add(StationRef(code = code, name = SampleData.stationName(code)))
        }
    }
    val stationRows = if (showStations) uniqueStations.take(4 - minOf(3, trainRows.size) + 1) else emptyList()

    Overline(if (trips.isEmpty()) tr("Popular") else tr("Frequently used"))
    RowStack {
        for (trip in trainRows) {
            SearchRow(
                icon = Icons.Rounded.Train,
                titlePrefix = trip.number,
                title = trip.name,
                detail = "${trip.fromCode} ${trip.dep} → ${trip.toCode} ${trip.arr}",
                onClick = { onTrain(trip.number) },
                trailing = { OpenIcon() },
            )
        }
        for (station in stationRows) {
            SearchRow(icon = Icons.Rounded.AccountBalance, title = station.name, detail = tr("%@ · Station board", station.code), onClick = { onStation(station) })
        }
    }
}

@Composable
private fun More(onRoute: () -> Unit, onNumber: () -> Unit, onPNR: () -> Unit, onBoard: () -> Unit, onRandom: () -> Unit) {
    Overline(tr("More"), modifier = Modifier.padding(top = 8.dp))
    RowStack {
        SearchRow(Icons.Rounded.Route, tr("Find by Route"), tr("Trains between two stations"), onRoute)
        SearchRow(Icons.Rounded.Tag, tr("Find by Train Number"), tr("Any day, with live status"), onNumber)
        SearchRow(Icons.Rounded.ConfirmationNumber, tr("Add by PNR"), tr("Your coach, berth and waitlist"), onPNR)
        SearchRow(Icons.AutoMirrored.Rounded.ListAlt, tr("Station Board"), tr("What leaves and arrives soon"), onBoard)
        SearchRow(Icons.Rounded.Casino, tr("Random Train"), tr("Take a look at a train somewhere in India"), onRandom)
    }
}

// MARK: Typing

@Composable
private fun Results(
    text: String,
    digits: String,
    trains: List<TrainRef>,
    stations: List<StationRef>,
    saved: List<Trip>,
    onPNR: () -> Unit,
    onTrain: (String) -> Unit,
    onStation: (StationRef) -> Unit,
) {
    val shownTrains = trains.take(6)
    val shownStations = stations.take(6)
    if (shownTrains.isNotEmpty() || digits.length == 10 || digits.length == 5) Overline(tr("Trains"))
    RowStack {
        if (digits.length == 10) {
            SearchRow(Icons.Rounded.ConfirmationNumber, tr("Look up PNR %@", Format.pnr(digits)), tr("Booking, coach and berth"), onPNR, hint = true)
        } else if (digits.length == 5 && trains.none { it.number == digits }) {
            SearchRow(Icons.Rounded.Train, tr("Train %@", digits), tr("Look it up"), { onTrain(digits) }, hint = true)
        }
        shownTrains.forEachIndexed { index, train ->
            val trip = saved.firstOrNull { it.number == train.number }
            SearchRow(
                icon = Icons.Rounded.Train,
                titlePrefix = train.number,
                title = train.name,
                detail = trip?.let { tr("In My Trains · %@", "${it.fromCode} ${it.dep} → ${it.toCode} ${it.arr}") } ?: tr("Live status and schedule"),
                onClick = { onTrain(train.number) },
                trailing = { if (trip != null) OpenIcon() else AddIcon(index == 0 && digits.length < 5) },
            )
        }
    }
    if (shownStations.isNotEmpty()) {
        Overline(tr("Stations"), modifier = Modifier.padding(top = 8.dp))
        RowStack {
            for (station in shownStations) {
                SearchRow(Icons.Rounded.AccountBalance, station.name, tr("%@ · Station board", station.code), { onStation(station) })
            }
        }
    }
    if (trains.isEmpty() && stations.isEmpty() && digits.length != 10 && digits.length != 5 && text.length >= 2) {
        Text(
            tr("No trains or stations match “%@”.", text),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(vertical = 20.dp),
        )
    }
}

/** A train already in My Trains: tapping opens it. */
@Composable
private fun OpenIcon() =
    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, tr("Open in My Trains"), tint = MaterialTheme.colorScheme.onSurfaceVariant)

/** A train to look up and add; [hint] marks the one the Go key opens. */
@Composable
private fun AddIcon(hint: Boolean) = Icon(
    Icons.Rounded.Add,
    if (hint) tr("Add, opens with Go") else tr("Add"),
    tint = MaterialTheme.colorScheme.primary,
    modifier = Modifier.size(28.dp),
)

/**
 * "Add by PNR" (Figma 06): a PNR field, "Paste ticket" to read the PNR from a
 * copied IRCTC SMS or e-ticket (see [TicketPaste]), and "Add ticket" to look it up.
 */
@Composable
private fun PnrCard(initial: String, onLookUp: (String) -> Unit) {
    var pnr by remember(initial) { mutableStateOf(initial) }
    var note by remember { mutableStateOf<String?>(null) }
    val ticket = rememberTicketPaste()
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(colors.surfaceContainer).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        OutlinedTextField(
            value = pnr,
            onValueChange = { value -> pnr = value.filter { it.isDigit() }.take(10); note = null },
            label = { Text(tr("PNR number")) },
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyLarge,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (pnr.length == 10) onLookUp(pnr) }),
            supportingText = {
                Text(note ?: tr("10 digits, from your ticket or SMS. Trainy adds the train, coach and berth."))
            },
            isError = note != null,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            FilledTonalButton(onClick = { note = ticket.paste { pnr = it } }) {
                Icon(Icons.Rounded.ContentPaste, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(tr("Paste ticket"))
            }
            Button(onClick = { onLookUp(pnr) }, enabled = pnr.length == 10) {
                Icon(Icons.Rounded.ConfirmationNumber, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(tr("Add ticket"))
            }
        }
    }
    TicketPasteChooser(ticket) { pnr = it }
}

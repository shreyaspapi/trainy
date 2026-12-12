package app.trainy.ui.home

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import app.trainy.ui.panel.MapInsets
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.DirectionsWalk
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.DepartureBoard
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material.icons.rounded.Route
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.trainy.core.Trip
import app.trainy.store.LocalAppStore
import app.trainy.ui.alerts.AlertsSheet
import app.trainy.ui.components.EmptyState
import app.trainy.ui.components.OfflineBanner
import app.trainy.ui.components.StaleBanner
import app.trainy.ui.components.SwipeToRemove
import app.trainy.ui.components.boardStationCode
import app.trainy.ui.components.boardStationName
import app.trainy.ui.panel.LocalPanelLayout
import app.trainy.ui.panel.PanelLayout
import app.trainy.ui.panel.PanelScaffold
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.search.AddTrainSheet
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.train.BoardingSheet
import app.trainy.ui.train.JourneyTimelineSheet
import app.trainy.ui.train.PunctualitySheet
import app.trainy.ui.train.ShareTripSheet
import app.trainy.ui.train.StationBoardSheet
import app.trainy.ui.train.TicketSheet
import kotlinx.coroutines.launch

/**
 * The My Trains tab: the list panel over the shared map and, when a train is
 * picked, that train's own panel. Port of the iOS `HomeView`.
 *
 * Picking a train never pushes a screen: the root glides the map to its route,
 * the list panel hides and the train's panel slides up (cross-fades in the
 * side column on a wide screen). While it is open the root's nav bar gives way
 * to the train's floating toolbar (Pro, alerts, more) and a Share FAB.
 *
 * @param selectedID the open train; owned by the root, which also draws the map.
 */
@Composable
fun HomeView(selectedID: String?, onSelect: (String?) -> Unit) {
    val store = LocalAppStore.current
    val layout = LocalPanelLayout.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    var showAlerts by rememberSaveable { mutableStateOf(false) }
    var showAdd by rememberSaveable { mutableStateOf(false) }
    var showPro by rememberSaveable { mutableStateOf(false) }
    // Kept here, not in the train's panel: the panel is rebuilt when the
    // screen changes shape (rotation, unfolding) and would close its sheet.
    var detailSheet by rememberSaveable(stateSaver = DetailSheetSaver) { mutableStateOf<DetailSheet?>(null) }
    /** The train the remove dialog asks about. */
    var removingID by rememberSaveable { mutableStateOf<String?>(null) }
    /** The train the list header's Share opens. */
    var sharingID by rememberSaveable { mutableStateOf<String?>(null) }

    val trips = store.trips
    val selected = trips.firstOrNull { it.id == selectedID }
    // Changes only when a train is added or removed, not when the list is re-sorted.
    val tripSet = trips.map { it.id }.sorted().joinToString(",")

    fun open(id: String) {
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        onSelect(id)
    }
    fun close() {
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        onSelect(null)
    }

    // The open train was removed, or it arrived and moved to the Passport.
    // Like SwiftUI's onChange, this skips the first value, so a train opened
    // from a notification before the list has loaded stays open.
    var seenTripSet by remember { mutableStateOf(tripSet) }
    LaunchedEffect(tripSet) {
        if (tripSet == seenTripSet) return@LaunchedEffect
        seenTripSet = tripSet
        if (selectedID != null && selected == null) {
            detailSheet = null
            onSelect(null)
        }
    }

    BackHandler(enabled = selected != null) { close() }

    // The last open train, so its toolbar can slide away after it is closed.
    val lastOpen = remember { mutableStateOf<Trip?>(null) }
    SideEffect { if (selected != null) lastOpen.value = selected }

    Box(Modifier.fillMaxSize()) {
        PanelScaffold(
            panelHidden = selected != null,
            header = {
                ListHeader(
                    canShare = trips.isNotEmpty(),
                    onShare = { sharingID = (trips.firstOrNull { !it.hasArrived } ?: trips.firstOrNull())?.id },
                    onAlerts = { showAlerts = true },
                )
            },
            aboveSheet = {
                ExtendedFloatingActionButton(
                    onClick = { showAdd = true },
                    icon = { Icon(Icons.Rounded.Add, null) },
                    text = { Text("Add train") },
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (trips.isNotEmpty() || store.refreshFailed) {
                    StaleBanner()
                } else if (store.isOffline) {
                    OfflineBanner(retry = { scope.launch { store.refresh() } })
                }
                TripList(
                    trips = trips,
                    loading = !store.hasLoaded && trips.isEmpty(),
                    onOpen = ::open,
                    onAdd = { showAdd = true },
                    onRemove = { removingID = it.id },
                )
            }
        }

        // The open train's own panel. Keyed by the trip so another train gets a fresh panel.
        AnimatedContent(
            targetState = selected?.id,
            transitionSpec = {
                if (layout.isSide) fadeIn() togetherWith fadeOut()
                else (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { it } + fadeOut())
            },
            modifier = Modifier.fillMaxSize(),
            label = "train-panel",
        ) { id ->
            val trip = trips.firstOrNull { it.id == id }
            if (trip != null) {
                PanelScaffold(
                    collapsed = 0.56f,
                    header = { TrainDetailHeader(trip, onClose = ::close) },
                    // Back over the map (Figma 02); in the side column the panel's ✕ does this.
                    topStart = {
                        FilledTonalIconButton(
                            onClick = ::close,
                            modifier = Modifier.size(48.dp).semantics { contentDescription = "Back to My Trains" },
                            colors = IconButtonDefaults.filledTonalIconButtonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh),
                        ) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, null) }
                    },
                ) {
                    TrainDetailPanel(trip, onOpen = { detailSheet = it }, onPro = { showPro = true })
                }
            } else {
                Box(Modifier.fillMaxSize())
            }
        }

        // Wide screens: the open train's stops over the map's corner (Figma 68), kept clear of the side column
        // and of the map controls at the top right (three 48dp buttons while a train is open, see TrainMap).
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
            val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 16.dp
            val underControls = maxHeight - bottom - (top + 12.dp + 148.dp + 12.dp)
            // Too short for the card under the controls (a phone on its side): it goes beside them.
            val beside = underControls < 200.dp
            val cardHeight = (if (beside) maxHeight - bottom - top - 16.dp else underControls).coerceIn(120.dp, 320.dp)
            AnimatedVisibility(
                visible = selected != null && layout.isSide,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .fillMaxWidth()
                    .padding(
                        start = MapInsets.start(layout) + 16.dp,
                        end = if (beside) 16.dp + 56.dp else 16.dp,
                        bottom = bottom,
                    ),
            ) {
                Box(contentAlignment = Alignment.BottomEnd) {
                    (selected ?: lastOpen.value)?.let { StopsMapCard(it, Modifier.widthIn(max = 340.dp).heightIn(max = cardHeight)) }
                }
            }
        }

        // The floating toolbar and Share FAB that replace the nav bar while a train is open.
        val bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        val side = layout.sideWidth
        AnimatedVisibility(
            visible = selected != null,
            enter = slideInVertically { it } + fadeIn(),
            exit = slideOutVertically { it } + fadeOut(),
            modifier = if (side != null) {
                // At the foot of the side column.
                Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = PanelLayout.SideEdge, bottom = bottom + PanelLayout.SideFoot + 12.dp)
                    .width(side)
            } else {
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(bottom = bottom + 12.dp)
            },
        ) {
            val trip = selected ?: lastOpen.value
            if (trip != null) {
                TrainToolbar(
                    trip = trip,
                    hasPro = store.hasPro(tripID = trip.id),
                    onOpen = { detailSheet = it },
                    onAlerts = { showAlerts = true },
                    onRemove = { removingID = trip.id },
                    onPro = { showPro = true },
                )
            }
        }
    }

    // MARK: Sheets

    if (showAlerts) AlertsSheet(onDismiss = { showAlerts = false })
    if (showAdd) AddTrainSheet(onDismiss = { showAdd = false })
    if (showPro) TrainyProScreen(tripID = selectedID, onDismiss = { showPro = false })
    trips.firstOrNull { it.id == sharingID }?.let { trip ->
        ShareTripSheet(trip = trip, onDismiss = { sharingID = null })
    }
    val sheet = detailSheet
    if (sheet != null && selected != null) {
        val dismiss = { detailSheet = null }
        when (sheet) {
            DetailSheet.Timeline -> JourneyTimelineSheet(trip = selected, onDismiss = dismiss)
            DetailSheet.Boarding -> BoardingSheet(trip = selected, onDismiss = dismiss)
            DetailSheet.Ticket -> TicketSheet(trip = selected, onDismiss = dismiss)
            DetailSheet.Punctuality -> PunctualitySheet(trip = selected, onDismiss = dismiss)
            DetailSheet.Share -> ShareTripSheet(trip = selected, onDismiss = dismiss)
            DetailSheet.AddPNR -> AddTrainSheet(onDismiss = dismiss, startWithPNR = true)
            is DetailSheet.Board -> StationBoardSheet(code = sheet.code, name = sheet.name, onDismiss = dismiss)
        }
    }

    trips.firstOrNull { it.id == removingID }?.let { trip ->
        RemoveDialog(
            trip = trip,
            onRemove = {
                removingID = null
                if (selectedID == trip.id) close()
                store.remove(tripID = trip.id)
            },
            onKeep = { removingID = null },
        )
    }
}

// MARK: List

@Composable
private fun ListHeader(canShare: Boolean, onShare: () -> Unit, onAlerts: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            "My Trains",
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.weight(1f).semantics { heading() },
            maxLines = 1,
        )
        // Recent alerts and the alert settings, as the bell on iOS My Trains.
        IconButton(onClick = onAlerts, modifier = Modifier.semantics { contentDescription = "Alerts" }) {
            Icon(Icons.Rounded.NotificationsNone, null)
        }
        if (canShare) {
            IconButton(onClick = onShare, modifier = Modifier.semantics { contentDescription = "Share my trains" }) {
                Icon(Icons.Rounded.Share, null)
            }
        }
    }
}

/**
 * The followed trains as one grouped list (Figma 01): cards with big outer
 * corners and small inner ones. Tap opens a train; swipe towards the start or
 * long-press to remove it (after asking).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TripList(
    trips: List<Trip>,
    loading: Boolean,
    onOpen: (String) -> Unit,
    onAdd: () -> Unit,
    onRemove: (Trip) -> Unit,
) {
    when {
        // Cached readings show straight away; the spinner is only for a first launch with nothing to show.
        loading -> Row(
            Modifier.fillMaxWidth().padding(vertical = 40.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp)
            Spacer(Modifier.width(12.dp))
            Text("Loading your trains…", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        trips.isEmpty() -> EmptyState(
            icon = Icons.Rounded.Train,
            title = "No trains yet",
            message = "Add a train with your PNR or its number and it shows up here with live status, platform and coach position.",
            actionTitle = "Add a train",
            action = onAdd,
        )
        else -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            trips.forEachIndexed { index, trip ->
                val top = if (index == 0) 20.dp else 6.dp
                val bottom = if (index == trips.lastIndex) 20.dp else 6.dp
                val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
                var menu by remember { mutableStateOf(false) }
                SwipeToRemove(label = "Remove from My Trains", onRemove = { onRemove(trip) }, shape = shape) {
                    Box {
                        TripRow(
                            trip,
                            Modifier
                                .clip(shape)
                                .background(MaterialTheme.colorScheme.surfaceContainer)
                                .combinedClickable(
                                    onClickLabel = "Open",
                                    onLongClickLabel = "More actions",
                                    onLongClick = { menu = true },
                                    onClick = { onOpen(trip.id) },
                                )
                                .padding(end = 16.dp),
                        )
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(
                                text = { Text("Remove from My Trains") },
                                leadingIcon = { Icon(Icons.Rounded.Delete, null) },
                                onClick = { menu = false; onRemove(trip) },
                            )
                        }
                    }
                }
            }
        }
    }
}

// MARK: Toolbar

/**
 * Floats at the bottom while a train is open, where the nav bar usually is
 * (Figma 02): the M3 floating toolbar with Pro (only while this train has
 * no Pro), alerts and the more menu, and a Share FAB beside it.
 */
@Composable
private fun TrainToolbar(
    trip: Trip,
    hasPro: Boolean,
    onOpen: (DetailSheet) -> Unit,
    onAlerts: () -> Unit,
    onRemove: () -> Unit,
    onPro: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Surface(shape = CircleShape, color = MaterialTheme.colorScheme.surfaceContainer, shadowElevation = 6.dp) {
            Row(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                // Nothing left to buy for this train once it is unlocked.
                if (!hasPro) {
                    IconButton(onClick = onPro, modifier = Modifier.semantics { contentDescription = "Trainy Pro" }) {
                        Icon(Icons.Rounded.WorkspacePremium, null, tint = TrainyColors.Yellow)
                    }
                }
                IconButton(onClick = onAlerts, modifier = Modifier.semantics { contentDescription = "Alerts" }) {
                    Icon(Icons.Rounded.NotificationsNone, null)
                }
                Box {
                    IconButton(onClick = { menu = true }, modifier = Modifier.semantics { contentDescription = "More actions" }) {
                        Icon(Icons.Rounded.MoreVert, null)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        fun pick(action: () -> Unit) { menu = false; action() }
                        MenuItem("Journey timeline", Icons.Rounded.Route) { pick { onOpen(DetailSheet.Timeline) } }
                        // Where to Stand is Pro, here as in the sheet's own card.
                        MenuItem("Platform & coach", Icons.AutoMirrored.Rounded.DirectionsWalk) {
                            pick { if (hasPro) onOpen(DetailSheet.Boarding) else onPro() }
                        }
                        if (trip.hasTicket) {
                            MenuItem("Ticket", Icons.Rounded.ConfirmationNumber) { pick { onOpen(DetailSheet.Ticket) } }
                        } else {
                            MenuItem("Add PNR", Icons.Rounded.ConfirmationNumber) { pick { onOpen(DetailSheet.AddPNR) } }
                        }
                        MenuItem("Punctuality", Icons.Rounded.BarChart) { pick { onOpen(DetailSheet.Punctuality) } }
                        MenuItem("Station board", Icons.Rounded.DepartureBoard) {
                            pick { onOpen(DetailSheet.Board(code = trip.boardStationCode, name = trip.boardStationName)) }
                        }
                        HorizontalDivider()
                        DropdownMenuItem(
                            text = { Text("Remove from My Trains", color = MaterialTheme.colorScheme.error) },
                            leadingIcon = { Icon(Icons.Rounded.Delete, null, tint = MaterialTheme.colorScheme.error) },
                            onClick = { pick(onRemove) },
                        )
                    }
                }
            }
        }
        FloatingActionButton(
            onClick = { onOpen(DetailSheet.Share) },
            containerColor = MaterialTheme.colorScheme.primaryContainer,
            contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.semantics { contentDescription = "Share" },
        ) { Icon(Icons.Rounded.Share, null) }
    }
}

@Composable
private fun MenuItem(title: String, icon: ImageVector, onClick: () -> Unit) {
    DropdownMenuItem(text = { Text(title) }, leadingIcon = { Icon(icon, null) }, onClick = onClick)
}

// MARK: Remove

/** "Remove from My Trains?" — asked before a train stops being tracked. */
@Composable
private fun RemoveDialog(trip: Trip, onRemove: () -> Unit, onKeep: () -> Unit) {
    AlertDialog(
        onDismissRequest = onKeep,
        icon = { Icon(Icons.Rounded.Train, null) },
        title = { Text("Remove from My Trains?") },
        text = { Text("${trip.number} ${trip.name} will no longer be tracked.") },
        confirmButton = {
            TextButton(onClick = onRemove, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) {
                Text("Remove")
            }
        },
        dismissButton = { TextButton(onClick = onKeep) { Text("Keep") } },
        containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
    )
}

/** Keeps the open detail sheet across rotation and unfolding. */
private val DetailSheetSaver = Saver<DetailSheet?, String>(
    save = { sheet ->
        when (sheet) {
            null -> ""
            is DetailSheet.Board -> "board\u0000${sheet.code}\u0000${sheet.name}"
            DetailSheet.Timeline -> "Timeline"
            DetailSheet.Boarding -> "Boarding"
            DetailSheet.Ticket -> "Ticket"
            DetailSheet.Punctuality -> "Punctuality"
            DetailSheet.Share -> "Share"
            DetailSheet.AddPNR -> "AddPNR"
        }
    },
    restore = { value ->
        val parts = value.split('\u0000')
        when (parts.first()) {
            "board" -> DetailSheet.Board(parts.getOrElse(1) { "" }, parts.getOrElse(2) { "" })
            "Timeline" -> DetailSheet.Timeline
            "Boarding" -> DetailSheet.Boarding
            "Ticket" -> DetailSheet.Ticket
            "Punctuality" -> DetailSheet.Punctuality
            "Share" -> DetailSheet.Share
            "AddPNR" -> DetailSheet.AddPNR
            else -> null
        }
    },
)

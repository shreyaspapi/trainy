package app.trainy.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Person
import androidx.compose.foundation.background
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.invisibleToUser
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.trainy.core.PanelGeometry
import app.trainy.core.tr
import app.trainy.services.LocationCenter
import app.trainy.store.LocalAppStore
import app.trainy.ui.account.ProfileSheet
import app.trainy.ui.components.Avatar
import app.trainy.ui.friends.FriendsView
import app.trainy.ui.home.HomeView
import app.trainy.ui.map.MapScenes
import app.trainy.ui.map.TrainMap
import app.trainy.ui.panel.LocalPanelLayout
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.ui.platform.LocalDensity
import app.trainy.ui.panel.SheetReach
import app.trainy.ui.panel.LocalSheetReach
import app.trainy.ui.panel.LocalSideTopSpace
import app.trainy.ui.panel.MapInsets
import app.trainy.ui.panel.PanelLayout
import app.trainy.ui.passport.PassportView
import app.trainy.ui.search.AddTrainSheet
import app.trainy.ui.search.SearchScreen
import app.trainy.ui.stations.StationsPanel
import app.trainy.ui.stations.rememberStationsScene
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.weather.WeatherLayerSheet
import app.trainy.ui.weather.WeatherMapCenter
import app.trainy.ui.welcome.WelcomeScreen
import app.trainy.ui.settings.AppVersion
import app.trainy.ui.settings.NewRelease
import app.trainy.ui.settings.WhatsNew
import app.trainy.ui.settings.WhatsNewSheet
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class AppTab { trains, friends, passport }

/** What the root opens on behalf of a notification, live update, widget or link. */
sealed interface OpenRequest {
    data class Train(val tripID: String) : OpenRequest
    data class Friend(val friendID: String) : OpenRequest
    data object AddTrain : OpenRequest
}

/**
 * One map for the whole app, with the tabs' panels on top of it. Port of the
 * iOS `RootView`.
 *
 * Changing tabs never swaps the page: the map stays where it is and glides to
 * what the new tab shows, while the panels cross-fade. On a phone the tabs are
 * an M3 navigation bar with a search bar over the map; on a wide window (an
 * open foldable, a tablet) a navigation rail with the panel as a side column.
 */
@Composable
fun RootScreen(openRequest: OpenRequest?, onOpenHandled: () -> Unit, locationCenter: LocationCenter) {
    val store = LocalAppStore.current
    var tab by rememberSaveable { mutableStateOf(AppTab.trains) }
    var selectedTripID by rememberSaveable { mutableStateOf<String?>(null) }
    var focusedFriendID by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingFriendID by rememberSaveable { mutableStateOf<String?>(null) }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    var addOpen by rememberSaveable { mutableStateOf(false) }
    var stationsOpen by rememberSaveable { mutableStateOf(false) }
    var profileOpen by rememberSaveable { mutableStateOf(false) }
    var weatherOpen by rememberSaveable { mutableStateOf(false) }
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    val trainOpen = tab == AppTab.trains && store.trips.any { it.id == selectedTripID }

    fun select(value: AppTab) {
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        if (value == tab) {
            // Tapping the open tab again steps back to its overview.
            if (value == AppTab.trains) selectedTripID = null
            if (value == AppTab.friends) focusedFriendID = null
        }
        stationsOpen = false
        tab = value
    }

    // A tapped notification, live update or widget.
    LaunchedEffect(openRequest) {
        when (val request = openRequest) {
            is OpenRequest.Train -> { tab = AppTab.trains; stationsOpen = false; selectedTripID = request.tripID; onOpenHandled() }
            is OpenRequest.Friend -> {
                tab = AppTab.friends
                if (store.friends.any { it.id == request.friendID }) focusedFriendID = request.friendID
                else { focusedFriendID = null; pendingFriendID = request.friendID }
                onOpenHandled()
            }
            // Not over the welcome screen: that comes first.
            OpenRequest.AddTrain -> {
                if (store.hasOnboarded) { tab = AppTab.trains; stationsOpen = false; selectedTripID = null; addOpen = true }
                onOpenHandled()
            }
            null -> Unit
        }
    }
    LaunchedEffect(store.friends.map { it.id }) {
        val id = pendingFriendID ?: return@LaunchedEffect
        if (store.friends.any { it.id == id }) { pendingFriendID = null; focusedFriendID = id }
    }

    // First load, a refresh whenever the app comes back, and the 30-second tick.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var resumed by remember { mutableStateOf(true) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> { resumed = true; if (store.hasLoaded) scope.launch { store.refresh() } }
                Lifecycle.Event.ON_PAUSE -> resumed = false
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(Unit) { store.refresh() }
    LaunchedEffect(resumed) {
        while (resumed) {
            delay(30_000)
            store.tick()
        }
    }

    // The phone's location is only wanted while a running train is on the map
    // and the app is open, and only asked for once one is opened.
    val running = { t: app.trainy.core.Trip -> t.isLive && !t.isSample }
    val selectedTrip = store.trips.firstOrNull { it.id == selectedTripID }
    val demand = when {
        !resumed || tab != AppTab.trains -> LocationCenter.Demand.off
        selectedTrip != null -> if (running(selectedTrip)) LocationCenter.Demand.ask else LocationCenter.Demand.off
        store.trips.any(running) -> LocationCenter.Demand.follow
        else -> LocationCenter.Demand.off
    }
    LaunchedEffect(demand) { locationCenter.setDemand(demand) }

    val realTrips = store.trips.filter { !it.isSample && !it.hasArrived }
    val weatherTrip = realTrips.firstOrNull { it.id == selectedTripID } ?: realTrips.firstOrNull()
    val weatherMap = WeatherMapCenter
    val weatherSlot = System.currentTimeMillis() / 1_200_000
    LaunchedEffect(weatherTrip?.id, weatherMap.layer, weatherSlot) {
        weatherMap.load(weatherTrip, weatherMap.layer)
    }

    val stationsScene = rememberStationsScene(stationsOpen)
    val scene = when {
        stationsOpen -> stationsScene
        tab == AppTab.friends -> MapScenes.friends(store.friends, store.friends.firstOrNull { it.id == focusedFriendID })
        tab == AppTab.passport -> MapScenes.passport(store.pastTrips)
        else -> {
            // A train you are riding is drawn where your phone is.
            val trips = store.trips.map { locationCenter.placed(it) }
            MapScenes.trains(trips, trips.firstOrNull { it.id == selectedTripID })
        }
    }

    // Under the welcome screen nothing may be reached, by touch (it blocks that) or by TalkBack.
    BoxWithConstraints(Modifier.fillMaxSize().then(if (store.hasOnboarded) Modifier else Modifier.clearAndSetSemantics {})) {
        val side =PanelGeometry.sideWidth(windowWidth = maxWidth.value.toDouble(), regularWidth = maxWidth >= 600.dp)
        val rail = side != null
        val layout = PanelLayout(side?.dp?.let { it })
        val bars = WindowInsets.systemBars.asPaddingValues()
        val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        val screenHeight = maxHeight
        val showsSearchBar = !trainOpen && !stationsOpen && tab != AppTab.passport
        val trainsReach = remember { SheetReach() }
        val friendsReach = remember { SheetReach() }

        CompositionLocalProvider(
            LocalPanelLayout provides layout,
            // Wide: the search bar sits at the top of the side column, which makes room for it.
            LocalSideTopSpace provides if (rail && showsSearchBar) 68.dp else 0.dp,
        ) {
            Row(Modifier.fillMaxSize()) {
                if (rail) {
                    // The side column has no room for My Trains' Add train FAB; the rail's FAB does that job.
                    TrainyRail(tab, onSelect = ::select, onSearch = { searchOpen = true }, onAdd = { addOpen = true })
                }
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    val mapPadding = PaddingValues(
                        start = MapInsets.start(layout) + 8.dp,
                        top = statusTop + (if (showsSearchBar && !rail) 72.dp else 16.dp),
                        end = 56.dp,
                        bottom = MapInsets.bottom(screenHeight, layout) + 8.dp,
                    )
                    // The search bar over the map (Figma 01): opens search; the avatar opens Profile.
                    // On a phone it fades away as the sheet rises up to it, and comes back as the sheet goes down.
                    val searchBar: @Composable BoxScope.() -> Unit = {
                        val density = LocalDensity.current
                        val reach = if (tab == AppTab.friends) friendsReach else trainsReach
                        val barBottom = with(density) { (statusTop + 8.dp + 56.dp).toPx() }
                        val gap = with(density) { 56.dp.toPx() }
                        val screenPx = with(density) { screenHeight.toPx() }
                        val clear = if (rail) 1f else ((screenPx - reach.heightPx - barBottom) / gap).coerceIn(0f, 1f)
                        androidx.compose.animation.AnimatedVisibility(
                            visible = showsSearchBar && clear > 0.02f,
                            enter = fadeIn() + slideInVertically { -it / 2 },
                            exit = fadeOut() + slideOutVertically { -it / 2 },
                            modifier = if (rail) {
                                Modifier.padding(top = statusTop + PanelLayout.SideFoot + 12.dp, start = PanelLayout.SideEdge + 12.dp).width(side!!.dp - 24.dp)
                            } else {
                                Modifier
                                    .padding(top = statusTop + 8.dp, start = 16.dp, end = 16.dp)
                                    .fillMaxWidth()
                                    .graphicsLayer { alpha = clear; translationY = -(1f - clear) * 24.dp.toPx() }
                            },
                        ) {
                            MapSearchBar(
                                placeholder = if (tab == AppTab.friends) tr("Search friends or trains") else tr("Search trains, stations or PNR"),
                                initials = store.initials,
                                onSearch = { searchOpen = true },
                                onProfile = { profileOpen = true },
                            )
                        }
                    }

                    val weatherHere = !stationsOpen && tab == AppTab.trains
                    TrainMap(
                        scene = scene,
                        contentPadding = mapPadding,
                        // Below the search bar while it shows on a phone; at the top once it has gone.
                        controlsTop = statusTop + (if (!rail && showsSearchBar) 76.dp else 12.dp),
                        showsUser = locationCenter.isFollowing,
                        weather = if (weatherHere) weatherMap.spots else emptyList(),
                        onWeather = if (weatherHere) ({ weatherOpen = true }) else null,
                        onStations = if (stationsOpen || trainOpen || tab != AppTab.trains) null else ({ stationsOpen = true }),
                    )

                    if (stationsOpen) {
                        BackHandler { stationsOpen = false }
                        // On a phone the panel floats its search FAB above the sheet.
                        StationsPanel(onClose = { stationsOpen = false }, onSearch = { searchOpen = true })
                        // Wide: over the map's corner, clear of the side column (Figma 30).
                        if (rail) {
                            FloatingActionButton(
                                onClick = { searchOpen = true },
                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(end = 16.dp, bottom = bars.calculateBottomPadding() + 16.dp)
                                    .semantics { contentDescription = tr("Search stations") },
                            ) { Icon(Icons.Rounded.Search, null) }
                        }
                    }

                    // Phone: under the sheets, so a rising sheet covers it rather than sliding beneath it.
                    if (!rail) searchBar()

                    TabPage(tab == AppTab.trains && !stationsOpen) {
                        CompositionLocalProvider(LocalSheetReach provides trainsReach) {
                            HomeView(selectedID = selectedTripID, onSelect = { selectedTripID = it })
                        }
                    }
                    TabPage(tab == AppTab.friends && !stationsOpen) {
                        CompositionLocalProvider(LocalSheetReach provides friendsReach) {
                            FriendsView(focusedID = focusedFriendID, onFocus = { focusedFriendID = it })
                        }
                    }
                    TabPage(tab == AppTab.passport && !stationsOpen) {
                        PassportView(onProfile = { profileOpen = true })
                    }

                    // Wide: the bar sits in the side column, so it goes over it.
                    if (rail) searchBar()
                }
            }

            // The tab bar; an open train shows its own toolbar instead (drawn by HomeView).
            if (!rail) {
                AnimatedVisibility(
                    visible = !trainOpen && !stationsOpen,
                    enter = slideInVertically { it } + fadeIn(),
                    exit = slideOutVertically { it } + fadeOut(),
                    modifier = Modifier.align(Alignment.BottomCenter),
                ) {
                    NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                        TabItems(tab) { select(it) }
                    }
                }
            }
        }
    }

    if (searchOpen) {
        SearchScreen(
            onClose = { searchOpen = false },
            // Stations closes too, or the train would open behind its panel.
            onOpenTrain = { id -> searchOpen = false; stationsOpen = false; tab = AppTab.trains; selectedTripID = id },
        )
    }
    if (addOpen) AddTrainSheet(onDismiss = { addOpen = false })
    if (profileOpen) ProfileSheet(onDismiss = { profileOpen = false })
    if (weatherOpen) WeatherLayerSheet(trip = weatherTrip, onDismiss = { weatherOpen = false })
    if (!store.hasOnboarded) WelcomeScreen(onDone = { store.hasOnboarded = true })

    // After an update, once: what changed in this release (and any skipped
    // ones). A new install has nothing to catch up on, so it just notes the version.
    var whatsNew by remember { mutableStateOf<List<NewRelease>>(emptyList()) }
    LaunchedEffect(Unit) {
        val latest = WhatsNew.latest
        // Only when these notes are for the installed version.
        if (latest != AppVersion.version) return@LaunchedEffect
        if (!store.hasOnboarded) {
            store.whatsNewSeen = latest
            return@LaunchedEffect
        }
        val seen = store.whatsNewSeen
        if (seen.isNotEmpty() && !WhatsNew.isNewer(latest, seen)) return@LaunchedEffect
        // A moment after launch, so it doesn't land on top of the first screen.
        delay(1200)
        whatsNew = WhatsNew.unseen(seen)
    }
    if (whatsNew.isNotEmpty()) {
        WhatsNewSheet(whatsNew, onDismiss = {
            whatsNew = emptyList()
            store.whatsNewSeen = WhatsNew.latest
        })
    }
}

/**
 * Every tab stays alive (so its scroll position and selection survive); only
 * the open one is visible and touchable.
 */
@Composable
private fun TabPage(active: Boolean, content: @Composable () -> Unit) {
    val alpha by animateFloatAsState(if (active) 1f else 0f, label = "tab-alpha")
    val shift by animateFloatAsState(if (active) 0f else 36f, label = "tab-shift")
    Box(
        Modifier
            .fillMaxSize()
            .graphicsLayer {
                this.alpha = alpha
                translationY = shift * density
                // Faded out: moved off screen so it can't be touched, but kept composed.
                translationX = if (!active && alpha < 0.01f) 100_000f else 0f
            }
            .then(if (active) Modifier else Modifier.semantics { invisibleToUser() })
    ) { content() }
}

private data class TabItem(val tab: AppTab, val title: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)

private val tabItems get() = listOf(
    TabItem(AppTab.trains, tr("My Trains"), Icons.Rounded.Train),
    TabItem(AppTab.friends, tr("Friends"), Icons.Rounded.Group),
    TabItem(AppTab.passport, tr("Passport"), Icons.Rounded.Badge),
)

@Composable
private fun androidx.compose.foundation.layout.RowScope.TabItems(selection: AppTab, onSelect: (AppTab) -> Unit) {
    for (item in tabItems) {
        NavigationBarItem(
            selected = selection == item.tab,
            onClick = { onSelect(item.tab) },
            icon = { Icon(item.icon, null) },
            label = { Text(item.title) },
        )
    }
}

/**
 * Navigation rail for wide windows (Figma 67–69): search, the Add train FAB, then the tabs.
 * The FAB uses primaryContainer like every other FAB in the app (Figma drew it yellow).
 */
@Composable
private fun TrainyRail(selection: AppTab, onSelect: (AppTab) -> Unit, onSearch: () -> Unit, onAdd: () -> Unit) {
    NavigationRail(
        containerColor = MaterialTheme.colorScheme.surface,
        header = {
            androidx.compose.material3.IconButton(onClick = onSearch, modifier = Modifier.semantics { contentDescription = tr("Search") }) {
                Icon(Icons.Rounded.Search, null)
            }
            FloatingActionButton(
                onClick = onAdd,
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.semantics { contentDescription = tr("Add train") },
            ) { Icon(Icons.Rounded.Add, null) }
            Spacer(Modifier.height(24.dp))
        },
    ) {
        for (item in tabItems) {
            NavigationRailItem(
                selected = selection == item.tab,
                onClick = { onSelect(item.tab) },
                icon = { Icon(item.icon, null) },
                label = { Text(item.title) },
            )
        }
    }
}

/** The M3 search bar over the map (collapsed state); tapping opens [SearchScreen]. */
@Composable
fun MapSearchBar(placeholder: String, initials: String, onSearch: () -> Unit, onProfile: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onSearch,
        shape = RoundedCornerShape(28.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = modifier.fillMaxWidth().height(56.dp).semantics { contentDescription = placeholder },
    ) {
        Row(Modifier.padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Search, null, tint = MaterialTheme.colorScheme.onSurface)
            Spacer(Modifier.width(16.dp))
            Text(placeholder, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f), maxLines = 1)
            // A 48dp touch target round the 32dp avatar.
            Box(
                Modifier.size(48.dp).clip(CircleShape).clickable(onClick = onProfile).semantics { contentDescription = tr("Profile and settings") },
                contentAlignment = Alignment.Center,
            ) {
                if (initials.isBlank() || initials == "?") {
                    Box(Modifier.size(32.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.Person, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(20.dp))
                    }
                } else {
                    Avatar(initials, MaterialTheme.colorScheme.primary, size = 32.dp)
                }
            }
        }
    }
}

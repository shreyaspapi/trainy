package app.trainy.ui.stations

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SouthEast
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.trainy.core.DelaySummaryDTO
import app.trainy.core.StationBoardSummary
import app.trainy.core.StationDelayDTO
import app.trainy.core.StationSeverity
import app.trainy.core.StationStatsDTO
import app.trainy.core.StatsRegion
import app.trainy.core.StatsWindow
import app.trainy.core.TrainyAPI
import app.trainy.core.stationStats
import app.trainy.core.tr
import app.trainy.store.AppConfig
import app.trainy.store.AppStore
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.CloseButton
import app.trainy.ui.components.Overline
import app.trainy.ui.map.MapPin
import app.trainy.ui.map.MapRegions
import app.trainy.ui.map.MapScene
import app.trainy.ui.panel.PanelScaffold
import app.trainy.ui.search.InlineMessage
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.train.StationBoardSheet
import kotlinx.coroutines.CancellationException
import java.net.URI
import java.time.Instant

/**
 * How stations are doing, from the Trainy server (iOS `StationsCenter`).
 * Asked again when the window or region changes, and at most every two
 * minutes otherwise. Compose state, so the panel and the map follow it.
 */
object StationsCenter {
    var window by mutableStateOf(StatsWindow.threeHours)
    var region by mutableStateOf(StatsRegion.all)
    var stats by mutableStateOf<StationStatsDTO?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)
        private set

    private val fetched = mutableMapOf<String, Pair<Instant, StationStatsDTO>>()
    private val api by lazy { TrainyAPI(baseURL = URI(AppConfig.server)) }

    val stations: List<StationDelayDTO> get() = stats?.stations ?: emptyList()

    private fun key() = "${window.rawValue}|${region.rawValue}"

    suspend fun load(force: Boolean = false) {
        val key = key()
        val cached = fetched[key]
        if (!force && cached != null && Instant.now().epochSecond - cached.first.epochSecond < 120) {
            stats = cached.second
            return
        }
        loading = true
        try {
            val result = api.stationStats(window = window, region = region)
            fetched[key] = Instant.now() to result
            // Only show it if the choice hasn't changed while waiting.
            if (key == key()) {
                stats = result
                message = null
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            message = AppStore.describe(e)
        } finally {
            loading = false
        }
    }
}

/** Green, orange or red for how a station is running. */
val StationSeverity.color: Color
    get() = when (this) {
        StationSeverity.good -> TrainyColors.OnTime
        StationSeverity.minor -> TrainyColors.Late
        StationSeverity.major -> TrainyColors.Cancelled
    }

/**
 * What the shared map shows while Stations is open (the `stationsOpen`
 * branch of the iOS `RootView.scene`): every station with a position as a
 * dot in its colour, named only when it has trouble or is busy, over all of India.
 */
@Composable
fun rememberStationsScene(open: Boolean): MapScene {
    val stations = StationsCenter.stations
    val region = StationsCenter.region
    return remember(open, stations, region) {
        if (!open) {
            MapScene(routes = emptyList(), pins = emptyList(), region = MapRegions.india, focusID = "stations-closed")
        } else {
            val pins = stations.mapNotNull { station ->
                val coordinate = station.coordinate ?: return@mapNotNull null
                // Names only on the busiest, so the map stays readable.
                val named = station.severity != StationSeverity.good || station.trains >= 8
                MapPin(
                    id = "station-${station.code}",
                    title = station.name,
                    coordinate = coordinate,
                    kind = MapPin.Kind.Station(if (named) station.name else "", station.severity.color),
                )
            }
            MapScene(routes = emptyList(), pins = pins, region = MapRegions.india, focusID = "stations-${region.rawValue}")
        }
    }
}

/**
 * Stations (Figma 30): a panel over the map with how India's big stations are
 * running, For You first (stations on the user's upcoming trains), then the
 * worst first. The window and region pickers are pinned in the header so the
 * region chips can scroll sideways at half height.
 */
@Composable
fun StationsPanel(onClose: () -> Unit, onSearch: () -> Unit) {
    val store = LocalAppStore.current
    val center = StationsCenter
    // The station whose live board is open (code to name).
    var board by rememberSaveable { mutableStateOf<Pair<String, String>?>(null) }
    fun open(station: StationDelayDTO) { board = station.code to station.name }

    LaunchedEffect(center.window, center.region) { center.load() }

    // Stations on the user's upcoming trains.
    val mine = store.trips.filter { !it.hasArrived && !it.isSample }.flatMap { listOf(it.fromCode, it.toCode) }.toSet()

    PanelScaffold(
        header = { Header(onClose) },
        // Find any station (Figma 30), above the sheet like Add train on My Trains.
        // On a wide screen the root puts it over the map instead.
        aboveSheet = {
            FloatingActionButton(
                onClick = onSearch,
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.semantics { contentDescription = tr("Search stations") },
            ) { Icon(Icons.Rounded.Search, null) }
        },
    ) {
        val stations = center.stations
        val forYou = stations.filter { it.code in mine }
        val message = center.message
        when {
            message != null && stations.isEmpty() -> InlineMessage(message)
            stations.isEmpty() && center.loading -> Box(Modifier.fillMaxWidth().padding(vertical = 30.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
            stations.isEmpty() -> EmptyState()
            else -> {
                if (forYou.isNotEmpty()) {
                    Text(tr("For you"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 4.dp))
                    Text(tr("Stations on your trains"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(8.dp))
                    Column(Modifier.clip(RoundedCornerShape(16.dp)), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        for (station in forYou) ForYouRow(station) { open(station) }
                    }
                }
                for (group in StationBoardSummary.groups(stations, mine = mine)) {
                    Text(group.title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 16.dp, bottom = 8.dp))
                    Column(Modifier.clip(RoundedCornerShape(20.dp)), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        for (station in group.stations) StationStatsRow(station) { open(station) }
                    }
                }
                Text(
                    tr("From the live boards of India's busiest stations and the trains Trainy follows, so smaller stations may be missing. On time means within 15 minutes."),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 16.dp),
                )
            }
        }
    }

    board?.let { (code, name) ->
        StationBoardSheet(code = code, name = name, onDismiss = { board = null })
    }
}

@Composable
private fun Header(onClose: () -> Unit) {
    val center = StationsCenter
    val context = LocalContext.current
    var windowMenu by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tr("Stations"), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
            IconButton(onClick = {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, shareText(center.stations))
                context.startActivity(Intent.createChooser(send, null))
            }) { Icon(Icons.Rounded.Share, tr("Share")) }
            Spacer(Modifier.width(4.dp))
            CloseButton(onClose)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box {
                OutlinedButton(
                    onClick = { windowMenu = true },
                    shape = RoundedCornerShape(8.dp),
                    contentPadding = PaddingValues(start = 12.dp, end = 6.dp),
                ) {
                    Text(center.window.title)
                    Icon(Icons.Rounded.ArrowDropDown, tr("Choose when"))
                }
                DropdownMenu(expanded = windowMenu, onDismissRequest = { windowMenu = false }) {
                    for (window in StatsWindow.entries) {
                        DropdownMenuItem(
                            text = { Text("${window.title} · ${window.detail}") },
                            onClick = { center.window = window; windowMenu = false },
                            trailingIcon = if (window == center.window) ({ Icon(Icons.Rounded.Check, null) }) else null,
                        )
                    }
                }
            }
            Spacer(Modifier.width(8.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (region in StatsRegion.entries) {
                    val on = center.region == region
                    FilterChip(
                        selected = on,
                        onClick = { center.region = region },
                        label = { Text(region.title) },
                        leadingIcon = if (on) ({ Icon(Icons.Rounded.Check, null, Modifier.size(18.dp)) }) else null,
                    )
                }
            }
        }
    }
}

private fun shareText(stations: List<StationDelayDTO>): String {
    val worst = stations.filter { it.severity == StationSeverity.major }.take(3).map { it.name }
    if (worst.isEmpty()) return tr("Indian Railways stations are running well right now, says Trainy.")
    return tr("Delays right now at %@, says Trainy.", worst.joinToString(", "))
}

@Composable
private fun EmptyState() {
    Column(Modifier.fillMaxWidth().padding(vertical = 32.dp, horizontal = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Rounded.AccountBalance, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(40.dp))
        Spacer(Modifier.height(12.dp))
        Text(tr("Nothing to show yet"), style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(4.dp))
        Text(
            tr("Trainy reads the live boards of India's busiest stations through the day, so this fills in soon. Try Today, or another region."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun ForYouRow(station: StationDelayDTO, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .clickable(onClickLabel = tr("Open the live board"), onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(station.severity.color))
        Spacer(Modifier.width(12.dp))
        Text(station.code, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.width(10.dp))
        Text(station.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        station.onTimePercent?.let {
            Spacer(Modifier.width(6.dp))
            Text(tr("%lld%% on time", it), style = MaterialTheme.typography.labelLarge, color = station.severity.color)
        }
    }
}

/** One station: its colour, name, and on-time / delay / cancelled for departures and arrivals. Tap for its live board. */
@Composable
private fun StationStatsRow(station: StationDelayDTO, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.surfaceContainer)
            .clickable(onClickLabel = tr("Open the live board"), onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Column(Modifier.width(54.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(40.dp).clip(CircleShape).background(station.severity.color.copy(alpha = 0.25f)), contentAlignment = Alignment.Center) {
                Box(Modifier.size(14.dp).clip(CircleShape).background(station.severity.color))
            }
            Spacer(Modifier.height(6.dp))
            Text(station.code, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant, maxLines = 1)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(station.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(4.dp))
            Row {
                for (title in listOf(tr("On time"), tr("Avg. delay"), tr("Cancelled"))) {
                    Overline(title, modifier = Modifier.weight(1f))
                }
            }
            SummaryRow(station.departures, departures = true)
            SummaryRow(station.arrivals, departures = false)
        }
    }
}

@Composable
private fun SummaryRow(summary: DelaySummaryDTO?, departures: Boolean) {
    summary ?: return
    val style = MaterialTheme.typography.bodyMedium
    Row(
        Modifier.clearAndSetSemantics {
            val delay = StationBoardSummary.delay(summary.averageDelayMinutes)
            contentDescription = if (departures) {
                tr("Departures: %lld%% on time, average delay %@, %lld%% cancelled", summary.onTimePercent, delay, summary.cancelledPercent)
            } else {
                tr("Arrivals: %lld%% on time, average delay %@, %lld%% cancelled", summary.onTimePercent, delay, summary.cancelledPercent)
            }
        },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            Icon(if (departures) Icons.Rounded.NorthEast else Icons.Rounded.SouthEast, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(4.dp))
            Text("${summary.onTimePercent}%", style = style)
        }
        Text(
            StationBoardSummary.delay(summary.averageDelayMinutes),
            style = style,
            color = if (summary.averageDelayMinutes > 15) TrainyColors.Late else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
        Text("${summary.cancelledPercent}%", style = style, modifier = Modifier.weight(1f))
    }
}

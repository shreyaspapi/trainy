package app.trainy.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.AirlineSeatReclineNormal
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Route
import androidx.compose.material.icons.rounded.SouthEast
import androidx.compose.material.icons.rounded.TaskAlt
import androidx.compose.material.icons.rounded.Thermostat
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.Umbrella
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.TrainyApplication
import app.trainy.core.EndWeather
import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.core.JourneyWeather
import app.trainy.core.Punctuality
import app.trainy.core.Stop
import app.trainy.core.StopState
import app.trainy.core.Trip
import app.trainy.core.WeatherAdvice
import app.trainy.core.rounded
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.CloseButton
import app.trainy.ui.components.Overline
import app.trainy.ui.components.PlatformBadge
import app.trainy.ui.components.ProTeaser
import app.trainy.ui.components.WavyProgress
import app.trainy.ui.components.boardStationCode
import app.trainy.ui.components.coachPosition
import app.trainy.ui.components.coaches
import app.trainy.ui.components.statusColor
import app.trainy.ui.theme.TrainyColors
import app.trainy.ui.theme.TrainyType
import app.trainy.ui.weather.WeatherAttribution
import app.trainy.ui.weather.WeatherCenter
import app.trainy.ui.weather.WeatherIcons

/** Screens opened from a train's sheet. They are presented by [HomeView]. */
sealed interface DetailSheet {
    data object Timeline : DetailSheet
    data object Boarding : DetailSheet
    data object Ticket : DetailSheet
    data object Punctuality : DetailSheet
    data object Share : DetailSheet
    data object AddPNR : DetailSheet
    data class Board(val code: String, val name: String) : DetailSheet
}

private const val RAIL_RADAR = "https://railradar.in"
private val Rain = Color(0xFF7FD3F5)
private val CardShape = RoundedCornerShape(20.dp)

/** The pinned top of a train's sheet: what train, which day, where to where (Figma 02). */
@Composable
fun TrainDetailHeader(trip: Trip, onClose: () -> Unit, modifier: Modifier = Modifier) {
    val day = (IST.date(isoDay = trip.journeyDate)?.let { IST.shortDate(it) } ?: trip.date).uppercase()
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(48.dp).clip(RoundedCornerShape(12.dp)).background(TrainyColors.Yellow).clearAndSetSemantics {},
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Rounded.Train, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(28.dp)) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                "${trip.number} · $day",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
            Text(
                "${trip.fromCity} to ${trip.toCity}",
                style = MaterialTheme.typography.headlineSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
        }
        Spacer(Modifier.width(4.dp))
        CloseButton(onClose)
    }
}

/**
 * Everything about one followed train, in the order you need it: how long
 * until it goes, the two ends, your seat, what is good to know, how this
 * train usually runs, where your coach is, and the full timetable.
 *
 * @param onOpen opens one of the detail screens; [HomeView] presents it.
 * @param onPro opens Trainy Pro for this train, from a locked section.
 */
@Composable
fun TrainDetailPanel(trip: Trip, onOpen: (DetailSheet) -> Unit, onPro: () -> Unit, modifier: Modifier = Modifier) {
    val store = LocalAppStore.current
    val pro = store.hasPro(tripID = trip.id)
    var punctuality by remember(trip.number) { mutableStateOf<Punctuality?>(null) }

    LaunchedEffect(trip.number) {
        punctuality = store.punctuality(number = trip.number).value
    }
    // Again when the train sets off (the departure end drops out), when a
    // delay moves the expected times, and on arrival (the card goes).
    LaunchedEffect(trip.id, trip.isLive, trip.hasArrived, trip.depTime, trip.arrTime) {
        WeatherCenter.load(trip)
    }

    Column(modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        StatusCard(trip, punctuality, onOpen)
        LiveUpdateControl(trip, onPro)
        Ends(trip, onOpen)
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val open = { onOpen(if (trip.hasTicket) DetailSheet.Ticket else DetailSheet.AddPNR) }
            Tile(
                icon = Icons.Rounded.ConfirmationNumber,
                title = if (trip.hasTicket) "PNR ${trip.pnr}" else "Booking (PNR)",
                detail = if (trip.hasTicket) trip.chart else "Tap to add",
                badge = if (trip.hasTicket) null else "ADD",
                onClick = open,
                modifier = Modifier.weight(1f),
            )
            val seat = trip.seat
            Tile(
                icon = Icons.Rounded.AirlineSeatReclineNormal,
                title = seat?.let { "${it.coach} · ${it.berth}" } ?: "Seat",
                detail = seat?.let { "${it.berthType} · ${it.classCode}" } ?: (if (trip.hasTicket) "Not given yet" else "Comes with your PNR"),
                badge = null,
                onClick = open,
                modifier = Modifier.weight(1f),
            )
        }
        if (pro) {
            StandCard(trip) { onOpen(DetailSheet.Boarding) }
        } else {
            ProTeaser(
                icon = Icons.Rounded.Place,
                title = "Where to stand",
                detail = "Your coach's spot on the platform, so you wait at the right door.",
                onClick = onPro,
            )
        }
        GoodToKnow(trip, punctuality, onOpen)
        if (pro) {
            ForecastCard(trip, punctuality) { onOpen(DetailSheet.Punctuality) }
        } else {
            ProTeaser(
                icon = Icons.Rounded.BarChart,
                title = "Arrival forecast",
                detail = "How late ${trip.number} is likely to be, from its recent runs.",
                onClick = onPro,
            )
        }
        WhereIsMyTrain(trip)
        Timetable(trip, onOpen)
    }
}

// MARK: Status

@Composable
private fun StatusCard(trip: Trip, punctuality: Punctuality?, onOpen: (DetailSheet) -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    // Moving or arrived: the journey itself. Before that: how this train usually runs.
    Card(onClick = { onOpen(if (trip.isLive || trip.hasArrived) DetailSheet.Timeline else DetailSheet.Punctuality) }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(trip.headline, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(6.dp))
            StatusChip(trip)
        }
        if (trip.isLive) WavyProgress(trip.progress.toFloat(), Modifier.padding(vertical = 10.dp)) else Spacer(Modifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(statusNote(trip, punctuality), style = MaterialTheme.typography.bodyMedium, color = secondary, maxLines = 2, modifier = Modifier.weight(1f))
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = secondary)
        }
        // Between two stops, the station the train runs through next ("we just passed X, next is Y").
        if (trip.nextStationText.isNotEmpty()) {
            Text(trip.nextStationText, style = MaterialTheme.typography.bodyMedium, color = secondary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
        }
        // The phone is riding this train, so the map shows it where you are (Figma 21).
        if (TrainyApplication.instance.location.isOnBoard(trip)) {
            Row(
                Modifier.padding(top = 10.dp).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.secondaryContainer).padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.MyLocation, null, tint = MaterialTheme.colorScheme.onSecondaryContainer, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(8.dp))
                Text("You're on board", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSecondaryContainer)
            }
        }
    }
}

/** The status value on a tinted pill ("On time"). */
@Composable
private fun StatusChip(trip: Trip) {
    val color = statusColor(trip.statusKind)
    Text(
        trip.statusValue,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(color.copy(alpha = 0.16f)).padding(horizontal = 10.dp, vertical = 4.dp),
        color = color,
        style = MaterialTheme.typography.labelLarge,
        maxLines = 1,
    )
}

private fun statusNote(trip: Trip, punctuality: Punctuality?): String {
    if (trip.isLive) {
        val parts = listOf(trip.liveText, trip.nextText).filter { it.isNotEmpty() }
        return if (parts.isEmpty()) "On its way. See the journey" else parts.joinToString(" · ")
    }
    if (trip.hasArrived) return "Arrived. See how the journey went"
    if (punctuality != null) {
        return if (punctuality.averageDelay <= 5) "This train is usually on time"
        else "Usually ${Format.span(minutes = punctuality.averageDelay)} late at ${trip.toCity}"
    }
    return "See how often this train runs late"
}

// MARK: The two ends

@Composable
private fun Ends(trip: Trip, onOpen: (DetailSheet) -> Unit) {
    val moving = trip.isLive || trip.hasArrived
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        End(
            departing = true,
            code = trip.fromCode,
            station = trip.fromStation,
            time = trip.dep,
            note = if (moving) "Departed" else "${trip.depDay} · Scheduled",
            noteColor = if (moving) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
            platform = trip.depPlatform,
            onOpen = onOpen,
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("${trip.duration} · ${trip.distance}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(10.dp))
            HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
        }
        End(
            departing = false,
            code = trip.toCode,
            station = trip.toStation,
            time = trip.arr,
            note = if (moving) trip.statusValue else "${trip.arrDay} · Scheduled",
            noteColor = if (moving) statusColor(trip.statusKind) else MaterialTheme.colorScheme.onSurfaceVariant,
            platform = trip.arrPlatform,
            onOpen = onOpen,
        )
    }
}

@Composable
private fun End(
    departing: Boolean,
    code: String,
    station: String,
    time: String,
    note: String,
    noteColor: Color,
    platform: String,
    onOpen: (DetailSheet) -> Unit,
) {
    Row(verticalAlignment = Alignment.Bottom) {
        Column(Modifier.weight(1f)) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable(onClickLabel = "Open the station board") { onOpen(DetailSheet.Board(code = code, name = station)) }
                    .padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(if (departing) Icons.Rounded.NorthEast else Icons.Rounded.SouthEast, null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("$code · $station", style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
            }
            Text(time, style = TrainyType.time, maxLines = 1)
            Text(note, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = noteColor)
        }
        if (platform != "–") {
            Column(horizontalAlignment = Alignment.End, modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = "Platform $platform" }) {
                Overline("Platform")
                Spacer(Modifier.height(6.dp))
                PlatformBadge(platform)
            }
        }
    }
}

// MARK: Ticket and seat

@Composable
private fun Tile(icon: ImageVector, title: String, detail: String, badge: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier
            .fillMaxHeight()
            .clip(CardShape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .clickable(onClick = onClick)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(22.dp))
            Spacer(Modifier.weight(1f))
            if (badge != null) {
                Text(
                    badge,
                    modifier = Modifier.clip(CircleShape).background(TrainyColors.AccentBlue.copy(alpha = 0.16f)).padding(horizontal = 9.dp, vertical = 3.dp),
                    color = TrainyColors.AccentBlue,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
        Column {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

// MARK: Where to stand

private fun coachPlace(trip: Trip): String? {
    val coach = trip.seat?.coach ?: return null
    val position = trip.coachPosition ?: return null
    val count = trip.coaches.size
    if (count <= 1) return null
    val share = (position - 1).toDouble() / (count - 1).toDouble()
    val place = if (share < 0.34) "near the engine" else if (share < 0.67) "in the middle" else "towards the rear"
    return "Coach $coach stops $place: coach $position of $count from the engine"
}

@Composable
private fun StandCard(trip: Trip, onClick: () -> Unit) {
    Card(onClick = onClick, padding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Place, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Where to stand", style = MaterialTheme.typography.titleMedium)
                }
                Text(
                    coachPlace(trip) ?: "Platform ${trip.depPlatform} at ${trip.fromStation}. See the coach order",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            Spacer(Modifier.width(12.dp))
            PlatformBadge(trip.depPlatform)
        }
    }
}

// MARK: Good to know

private data class Note(
    val icon: ImageVector,
    val title: String,
    val detail: String,
    val tint: Color? = null,
    val station: String? = null,
    val stationName: String? = null,
)

private fun notes(trip: Trip, punctuality: Punctuality?, departure: EndWeather?, arrival: EndWeather?): List<Note> {
    val list = mutableListOf<Note>()
    for (disruption in punctuality?.disruptions.orEmpty()) {
        if (disruption.title.lowercase().startsWith("no ")) continue
        list += Note(Icons.Rounded.Warning, disruption.title, disruption.detail, tint = TrainyColors.Late)
    }
    JourneyWeather.advice(departure = departure, arrival = arrival)?.let { advice ->
        val (icon, tint) = when (advice.kind) {
            WeatherAdvice.Kind.rain -> Icons.Rounded.Umbrella to Rain
            WeatherAdvice.Kind.heat -> Icons.Rounded.Thermostat to TrainyColors.Late
            WeatherAdvice.Kind.cold -> Icons.Rounded.AcUnit to Rain
        }
        list += Note(icon, advice.title, advice.detail, tint = tint)
    }
    if (!trip.hasArrived && !trip.isLive && trip.depPlatform != "–") {
        list += Note(
            Icons.AutoMirrored.Rounded.ArrowForward,
            "Platform ${trip.depPlatform}",
            "Platforms can change on the day. Trainy tells you when it does.",
            station = trip.fromCode,
            stationName = trip.fromStation,
        )
    }
    if (trip.isLive && trip.arrPlatform != "–") {
        list += Note(
            Icons.AutoMirrored.Rounded.ArrowForward,
            "Arriving on Platform ${trip.arrPlatform}",
            "Expected ${trip.arr}. Trainy tells you if the platform changes.",
            station = trip.toCode,
            stationName = trip.toStation,
        )
    }
    if (trip.hasTicket) {
        val chance = trip.confirmChance
        list += when {
            trip.chartPrepared -> Note(Icons.Rounded.TaskAlt, "Chart prepared", "Your coach and berth are final.", tint = TrainyColors.OnTime)
            chance != null -> Note(
                Icons.Rounded.HourglassTop,
                "${(chance * 100).rounded().toInt()}% chance to confirm",
                "Based on how this waitlist usually moves. The chart is prepared about 4 hours before departure.",
            )
            else -> Note(Icons.Rounded.Description, "Chart not prepared yet", "It is usually prepared about 4 hours before departure.")
        }
    }
    list += if (trip.depDay != trip.arrDay) {
        Note(Icons.Rounded.Bedtime, "Overnight journey", "Leaves on ${trip.depDay} at ${trip.dep}, arrives on ${trip.arrDay} at ${trip.arr}.")
    } else {
        Note(Icons.Rounded.WbSunny, "Same-day journey", "Leaves at ${trip.dep} and arrives the same day at ${trip.arr}.")
    }
    return list
}

@Composable
private fun GoodToKnow(trip: Trip, punctuality: Punctuality?, onOpen: (DetailSheet) -> Unit) {
    val weather = WeatherCenter.ends[trip.id]
    val departure = weather?.departure
    val arrival = weather?.arrival
    val notes = notes(trip, punctuality, departure, arrival)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            "Good to know",
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.padding(top = 8.dp, bottom = 8.dp).semantics { heading() },
        )
        if (departure != null || arrival != null) {
            WeatherCard(departure, arrival)
            Spacer(Modifier.height(8.dp))
        }
        notes.forEachIndexed { index, note ->
            val top = if (index == 0) 20.dp else 4.dp
            val bottom = if (index == notes.lastIndex) 20.dp else 4.dp
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom))
                    .background(MaterialTheme.colorScheme.surfaceContainer),
            ) {
                if (note.station != null) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable(onClickLabel = "Open the station board") { onOpen(DetailSheet.Board(code = note.station, name = note.stationName ?: note.station)) }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(note.station, style = MaterialTheme.typography.titleSmall)
                        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                Row(Modifier.fillMaxWidth().padding(16.dp)) {
                    Icon(note.icon, null, tint = note.tint ?: MaterialTheme.colorScheme.primary, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text(note.title, style = MaterialTheme.typography.titleMedium)
                        Text(note.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

// MARK: Weather

/** The forecast where you board and where you get off, for the times the train is there. */
@Composable
private fun WeatherCard(departure: EndWeather?, arrival: EndWeather?) {
    Card(padding = 16.dp) {
        if (departure != null && arrival != null) {
            Row(Modifier.height(IntrinsicSize.Min)) {
                WeatherEnd(departure, leaving = true, Modifier.weight(1f))
                VerticalDivider(Modifier.padding(horizontal = 14.dp), color = MaterialTheme.colorScheme.outlineVariant)
                WeatherEnd(arrival, leaving = false, Modifier.weight(1f))
            }
        } else {
            // One end only (on board, the departure is behind you): the conditions move to the right.
            val only = arrival ?: departure ?: return@Card
            Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.semantics(mergeDescendants = true) {}) {
                Column(Modifier.weight(1f)) {
                    Overline("${if (arrival == null) "Leaving" else "Arriving"} ${only.code} · ${IST.time(only.time)}")
                    Degrees(only)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(only.hour.condition, style = MaterialTheme.typography.titleMedium, maxLines = 1, textAlign = TextAlign.End)
                    JourneyWeather.rain(only.hour.precipitationChance)?.let {
                        Text(it, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }
        WeatherAttribution(Modifier.padding(top = 10.dp))
    }
}

@Composable
private fun WeatherEnd(end: EndWeather, leaving: Boolean, modifier: Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}) {
        Overline("${if (leaving) "Leaving" else "Arriving"} ${end.code} · ${IST.time(end.time)}")
        Degrees(end)
        Text(end.hour.condition, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        JourneyWeather.rain(end.hour.precipitationChance)?.let {
            Text(it, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun Degrees(end: EndWeather) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 4.dp)) {
        Icon(WeatherIcons.icon(end.hour.symbol), null, tint = WeatherIcons.tint(end.hour.symbol), modifier = Modifier.size(36.dp))
        Spacer(Modifier.width(10.dp))
        Text(JourneyWeather.degrees(end.hour.celsius), fontSize = 40.sp, lineHeight = 44.sp)
    }
}

// MARK: Arrival forecast

@Composable
private fun ForecastCard(trip: Trip, punctuality: Punctuality?, onClick: () -> Unit) {
    val forecast = punctuality?.forecast ?: return
    if (forecast.observed <= 0) return
    Card(onClick = onClick) {
        Text("Arrival forecast", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        Text("${trip.number} over its last ${forecast.observed} runs", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.padding(vertical = 14.dp)) {
            Figure("Late", "${(forecast.lateShare * 100).rounded().toInt()}%", if (forecast.lateShare > 0) TrainyColors.Late else null, Modifier.weight(1f))
            Figure("Average late", if (forecast.averageLate > 0) Format.span(minutes = forecast.averageLate) else "–", null, Modifier.weight(1f))
            Figure("Observed", "${forecast.observed} runs", null, Modifier.weight(1f))
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (band in forecast.bands) {
                val percent = (band.share * 100).rounded().toInt()
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.clearAndSetSemantics { contentDescription = "${band.label}: $percent percent" },
                ) {
                    Text(band.label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(112.dp), maxLines = 1)
                    Box(Modifier.weight(1f).height(8.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHighest)) {
                        if (band.share > 0) {
                            Box(
                                Modifier
                                    .fillMaxWidth(band.share.toFloat().coerceAtLeast(0.03f))
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(statusColor(band.kind)),
                            )
                        }
                    }
                    Text("$percent%", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(44.dp))
                }
            }
        }
    }
}

@Composable
private fun Figure(label: String, value: String, color: Color?, modifier: Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge, color = color ?: MaterialTheme.colorScheme.onSurface, maxLines = 1)
    }
}

// MARK: Where's my train

/** The stop behind the train, the next one and the end of the line. */
private fun glance(trip: Trip): List<Stop> {
    val stops = trip.stops
    val next = stops.indexOfFirst { it.state == StopState.next }
    if (next < 0) return stops.takeLast(2)
    val picks = mutableListOf(next)
    if (next > 0) picks.add(0, next - 1)
    if (stops.size - 1 > next) picks.add(stops.size - 1)
    return picks.map { stops[it] }
}

@Composable
private fun WhereIsMyTrain(trip: Trip) {
    val gradient = Brush.verticalGradient(listOf(Color(0xFF1F4FA0), Color(0xFF173A78), Color(0xFF10254D)))
    val stops = glance(trip)
    Column(
        Modifier.fillMaxWidth().clip(CardShape).background(gradient).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column {
            Text("Where's my train?", style = MaterialTheme.typography.headlineSmall, color = Color.White, modifier = Modifier.semantics { heading() })
            Text(
                if (trip.formation.isEmpty()) trip.name else "${trip.formation.size} coaches · ${trip.name}",
                style = MaterialTheme.typography.bodyMedium,
                color = Color(0xFFB9D4FF),
            )
        }
        if (trip.formation.isNotEmpty()) CoachBar(trip.formation, trip.seat?.coach)
        Column {
            stops.forEach { stop ->
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val dot = when (stop.state) {
                        StopState.departed -> Color.White.copy(alpha = 0.5f)
                        StopState.next -> TrainyColors.Yellow
                        else -> Color.White
                    }
                    Box(Modifier.size(12.dp).clip(CircleShape).background(dot))
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(stop.name, style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            when (stop.state) {
                                StopState.next -> "Next · ${stop.eta}"
                                StopState.departed -> "Departed"
                                else -> stop.eta
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.65f),
                        )
                    }
                    Text(stop.time, style = MaterialTheme.typography.titleMedium, color = Color.White)
                    Text(
                        stop.delay,
                        style = MaterialTheme.typography.labelLarge,
                        color = statusColor(stop.delayKind),
                        textAlign = TextAlign.End,
                        maxLines = 1,
                        modifier = Modifier.width(68.dp),
                    )
                }
            }
        }
    }
}

/** The whole rake as small squares: the engine end first, your coach in yellow. */
@Composable
private fun CoachBar(formation: List<String>, highlight: String?) {
    Row(
        Modifier.fillMaxWidth().height(14.dp).clearAndSetSemantics {
            contentDescription = if (highlight != null && highlight in formation) "Coach $highlight of ${formation.size}" else "${formation.size} coaches"
        },
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        formation.forEachIndexed { index, code ->
            val color = when {
                code == highlight -> TrainyColors.Yellow
                index == 0 -> Color.White.copy(alpha = 0.9f)
                else -> Color.White.copy(alpha = 0.22f)
            }
            Box(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(3.dp)).background(color))
        }
    }
}

// MARK: Timetable

@Composable
private fun Timetable(trip: Trip, onOpen: (DetailSheet) -> Unit) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    val uri = LocalUriHandler.current
    Card {
        Text("Detailed timetable", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        Text("Scheduled times, with delays and platforms", style = MaterialTheme.typography.bodyMedium, color = secondary)
        Spacer(Modifier.height(14.dp))
        TimetableRow(
            station = { Overline("Station") },
            time = { Overline("Time") },
            status = { Overline("Status") },
            platform = { Overline("PF") },
        )
        trip.stops.forEach { stop ->
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            TimetableRow(
                station = {
                    Text(
                        stop.name,
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = if (stop.state == StopState.next) FontWeight.Bold else FontWeight.Normal,
                        color = if (stop.state == StopState.departed) secondary else MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                time = { Text(stop.time, style = MaterialTheme.typography.bodyMedium) },
                status = { Text(stop.delay, style = MaterialTheme.typography.labelLarge, color = statusColor(stop.delayKind), maxLines = 1) },
                platform = {
                    Text(
                        stop.platform,
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = FontWeight.Medium,
                        color = if (stop.code == trip.boardStationCode) TrainyColors.Yellow else MaterialTheme.colorScheme.onSurface,
                    )
                },
                padding = 12.dp,
            )
        }
        TextButton(onClick = { onOpen(DetailSheet.Timeline) }, modifier = Modifier.padding(top = 4.dp)) {
            Icon(Icons.Rounded.Route, null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text("Full journey timeline")
        }
        Text(
            "Data by RailRadar",
            style = MaterialTheme.typography.bodySmall,
            color = secondary,
            modifier = Modifier
                .padding(start = 12.dp)
                .clickable { runCatching { uri.openUri(RAIL_RADAR) } }
                .minimumInteractiveComponentSize(),
        )
    }
}

@Composable
private fun TimetableRow(
    station: @Composable () -> Unit,
    time: @Composable () -> Unit,
    status: @Composable () -> Unit,
    platform: @Composable () -> Unit,
    padding: Dp = 8.dp,
) {
    Row(Modifier.fillMaxWidth().padding(vertical = padding), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { station() }
        Spacer(Modifier.width(8.dp))
        Box(Modifier.width(52.dp)) { time() }
        Box(Modifier.width(76.dp)) { status() }
        Box(Modifier.width(28.dp), contentAlignment = Alignment.CenterEnd) { platform() }
    }
}

// MARK: Card

/** A card of the train sheet: #1D2025, radius 20, tappable when [onClick] is set. */
@Composable
private fun Card(onClick: (() -> Unit)? = null, padding: Dp = 16.dp, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(CardShape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(padding),
        content = content,
    )
}

/**
 * The stops over the map's corner while a train is open on a wide screen
 * (Figma 68): time, a dot for where the train is, the station, its platform and delay.
 */
@Composable
internal fun StopsMapCard(trip: Trip, modifier: Modifier = Modifier) {
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Column(
        modifier
            .clip(RoundedCornerShape(24.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 8.dp),
    ) {
        Text("Stops", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 6.dp).semantics { heading() })
        Column(Modifier.verticalScroll(rememberScrollState())) {
            trip.stops.forEach { stop ->
                val next = stop.state == StopState.next
                val dot = when (stop.state) {
                    StopState.departed -> MaterialTheme.colorScheme.primary
                    StopState.next -> TrainyColors.Yellow
                    StopState.upcoming -> MaterialTheme.colorScheme.outline
                }
                val detail = listOfNotNull(
                    stop.platform.takeIf { it.isNotEmpty() && it != "–" }?.let { "PF $it" },
                    if (next) "Next stop" else stop.delay.ifEmpty { null },
                ).joinToString(" · ")
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 5.dp).semantics(mergeDescendants = true) {},
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(stop.time, style = MaterialTheme.typography.bodyMedium, color = secondary, modifier = Modifier.width(52.dp))
                    Box(Modifier.padding(end = 14.dp).size(10.dp).clip(CircleShape).background(dot))
                    Column(Modifier.weight(1f)) {
                        Text(stop.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (detail.isNotEmpty()) {
                            Text(
                                detail,
                                style = MaterialTheme.typography.bodySmall,
                                color = if (next) TrainyColors.Yellow else secondary,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }
}

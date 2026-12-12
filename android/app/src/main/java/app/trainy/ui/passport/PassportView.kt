package app.trainy.ui.passport

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Tram
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.Format
import app.trainy.core.FriendTrip
import app.trainy.core.Passport
import app.trainy.core.PassportStats
import app.trainy.core.PastTrip
import app.trainy.core.PastTripSort
import app.trainy.core.TrainKind
import app.trainy.core.rounded
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.Avatar
import app.trainy.ui.components.BottomBarSpace
import app.trainy.ui.components.FitText
import app.trainy.ui.components.PassportBooklet
import app.trainy.ui.components.PassportColors
import app.trainy.ui.components.ProTeaser
import app.trainy.ui.components.RakeView
import app.trainy.ui.components.Overline
import app.trainy.ui.components.capturedBy
import app.trainy.ui.components.passportDay
import app.trainy.ui.components.rememberCardCapture
import app.trainy.ui.components.rgbHex
import app.trainy.ui.components.shareImage
import app.trainy.ui.panel.LocalPanelLayout
import app.trainy.ui.panel.PanelScaffold
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.reports.ReportCover
import app.trainy.ui.reports.ReportPage
import kotlinx.coroutines.launch

/**
 * The Passport tab: the passport card, delays, the most travelled train and
 * the past trips (plus "Friends this year" once a friend's Passport has come
 * in). Everything else is one tap away, on the card's full-screen page.
 *
 * On a phone it is a full page over the map with the nav bar under it
 * (Figma 08, no grabber); on a wide window it is the side column like the
 * other tabs. The full Passport, the Delay Report and Train Stats are Pro;
 * without Pro their buttons open Trainy Pro.
 */
@Composable
fun PassportView(onProfile: () -> Unit) {
    val store = LocalAppStore.current
    var sort by rememberSaveable { mutableStateOf(PastTripSort.date) }
    var showDetail by rememberSaveable { mutableStateOf(false) }
    var showPro by rememberSaveable { mutableStateOf(false) }
    var report by rememberSaveable { mutableStateOf<ReportPage?>(null) }
    var showSharing by rememberSaveable { mutableStateOf(false) }
    // The friend's id, so the open passport survives rotation.
    var passportFriendID by rememberSaveable { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val capture = rememberCardCapture()
    val marginPx = with(LocalDensity.current) { 12.dp.roundToPx() }

    val allTrips = store.pastTrips
    val stats = remember(allTrips) { Passport.stats(allTrips, year = null) }
    val insights = remember(allTrips) { Passport.insights(allTrips) }
    val shownTrips = remember(allTrips, sort) { Passport.sorted(allTrips, by = sort) }
    val firstTrip = remember(allTrips) { allTrips.minOfOrNull { it.date } }
    val isPro = store.isProMember

    /** The reports are part of Pro; without it, the link opens Trainy Pro. */
    fun openReport(page: ReportPage) {
        if (isPro) report = page else showPro = true
    }

    val content: @Composable ColumnScope.() -> Unit = {
        Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Passport", style = MaterialTheme.typography.displaySmall, modifier = Modifier.weight(1f))
            IconButton(onClick = {
                scope.launch {
                    shareImage(
                        context,
                        capture.bitmap(marginPx),
                        text = "My Trainy Passport: ${stats.trips} trips, ${stats.distance} by train.",
                        title = "My Trainy Passport",
                    )
                }
            }) { Icon(Icons.Rounded.Share, "Share passport") }
            Box(
                Modifier.size(48.dp).clip(CircleShape).clickable(onClick = onProfile).semantics { contentDescription = "Profile and settings" },
                contentAlignment = Alignment.Center,
            ) { Avatar(store.initials, PassportColors.Me, size = 40.dp) }
        }

        PressableCard(
            onClick = { if (isPro) showDetail = true else showPro = true },
            hint = if (isPro) "Opens every passport stat" else "Every passport stat comes with Trainy Pro",
        ) {
            PassportBooklet(
                stats = stats,
                insights = insights,
                period = "All-Time",
                name = store.userName,
                firstTrip = firstTrip,
                modifier = Modifier.capturedBy(capture),
            )
        }

        val leaderboard = store.leaderboard
        if (leaderboard.isNotEmpty()) {
            PassportLeaderboardCard(
                rows = leaderboard,
                openFriend = { passportFriendID = it.id },
                openSharing = { showSharing = true },
            )
        }
        DelayCard(stats) {
            LinkRow("Delay Report", ink = Color.White, isPro = isPro) { openReport(ReportPage.delays) }
        }
        MostTravelledCard(stats, isPro) { openReport(ReportPage.trains) }
        PastTripsSection(shownTrips, sort, onSort = { sort = it }, isPro = isPro, onPro = { showPro = true })
    }

    if (LocalPanelLayout.current.isSide) {
        PanelScaffold(startExpanded = true) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
        }
    } else {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .statusBarsPadding()
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                content()
                BottomBarSpace()
            }
            // The status bar is see-through; keep scrolled cards from showing under the clock.
            Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(MaterialTheme.colorScheme.surface))
        }
    }

    if (showDetail) PassportDetailView(onDismiss = { showDetail = false })
    report?.let { page -> ReportCover(page, onDismiss = { report = null }) }
    if (showSharing) PassportSharingSheet(onDismiss = { showSharing = false })
    store.friends.firstOrNull { it.id == passportFriendID }?.let { friend ->
        FriendPassportView(
            code = friend.shareCode ?: friend.id,
            name = friend.name,
            initials = friend.initials,
            color = rgbHex(friend.colorHex),
            onDismiss = { passportFriendID = null },
        )
    }
    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/** A big tappable card that shrinks slightly while pressed (iOS `CardPressStyle`). */
@Composable
internal fun PressableCard(onClick: () -> Unit, hint: String, content: @Composable () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f, label = "card-press")
    Box(
        Modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(RoundedCornerShape(24.dp))
            .clickable(interactionSource = interaction, indication = null, onClickLabel = hint, onClick = onClick),
    ) { content() }
}

/** The red "hours lost to delays" card; [footer] is the Delay Report link (or a friend's on-time share). */
@Composable
internal fun DelayCard(stats: PassportStats, modifier: Modifier = Modifier, footer: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(Brush.linearGradient(PassportColors.DelayGradient))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column {
            Text(stats.delayHours, color = Color.White, fontSize = 60.sp, lineHeight = 64.sp, fontWeight = FontWeight.Bold)
            Text(
                if (Passport.delayIsInHours(stats)) "hours lost to delays" else "lost to delays",
                color = Color.White,
                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold),
            )
            Text(stats.delayNote, color = Color.White.copy(alpha = 0.72f), style = MaterialTheme.typography.bodyMedium)
        }
        footer()
    }
}

@Composable
private fun MostTravelledCard(stats: PassportStats, isPro: Boolean, onStats: () -> Unit) {
    val navy = PassportColors.Navy
    val kind = TrainKind.of(name = stats.topTrain, number = "")
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(Brush.linearGradient(PassportColors.TravelledGradient))
            .padding(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.padding(horizontal = 16.dp)) {
            Text("Most travelled train", color = navy, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold))
            FitText(stats.topTrain, TextStyle(fontSize = 30.sp), color = navy, minScale = 0.6f)
            Text(stats.topTrainTrips, color = navy.copy(alpha = 0.7f), style = MaterialTheme.typography.bodyMedium)
        }
        // The train runs off the card's right edge, on a rail.
        Column(Modifier.fillMaxWidth().clipToBounds().clearAndSetSemantics { }) {
            Box(Modifier.fillMaxWidth().height(40.dp), contentAlignment = Alignment.BottomStart) {
                RakeView(kind, cars = 3, height = 40.dp, modifier = Modifier.padding(start = 16.dp).wrapContentWidth(Alignment.Start, unbounded = true))
            }
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(2.dp).background(navy.copy(alpha = 0.25f)))
        }
        Box(Modifier.padding(horizontal = 16.dp)) { LinkRow("Train Stats", ink = navy, isPro = isPro, onClick = onStats) }
    }
}

/** A report link on a coloured card: chevron with Pro, "Pro" and a lock without it. */
@Composable
internal fun LinkRow(title: String, ink: Color, isPro: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(ink.copy(alpha = 0.12f))
            .border(1.dp, ink.copy(alpha = 0.18f), shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = ink, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        if (!isPro) Text("Pro", color = ink.copy(alpha = 0.7f), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
        Spacer(Modifier.width(6.dp))
        Icon(
            if (isPro) Icons.AutoMirrored.Rounded.KeyboardArrowRight else Icons.Rounded.Lock,
            null,
            tint = ink,
            modifier = Modifier.size(if (isPro) 24.dp else 18.dp),
        )
    }
}

@Composable
private fun PastTripsSection(list: List<PastTrip>, sort: PastTripSort, onSort: (PastTripSort) -> Unit, isPro: Boolean, onPro: () -> Unit) {
    Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Past trips", style = MaterialTheme.typography.headlineSmall)
        if (!isPro) {
            ProTeaser(
                icon = Icons.Rounded.BarChart,
                title = "Complete your map and stats",
                detail = "Stats by year, the Delay Report and Train Stats come with Pro",
                onClick = onPro,
            )
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (option in PastTripSort.entries) {
                val selected = option == sort
                FilterChip(
                    selected = selected,
                    onClick = { onSort(option) },
                    label = { Text(option.rawValue) },
                    leadingIcon = if (selected) ({ Icon(Icons.Rounded.Check, null, Modifier.size(18.dp)) }) else null,
                    trailingIcon = if (selected) ({ Icon(Icons.Rounded.ArrowDownward, "sorted", Modifier.size(16.dp)) }) else null,
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("All time", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Overline(if (list.size == 1) "1 trip" else "${list.size} trips")
        }
        if (list.isEmpty()) {
            Text(
                "Trains you follow move here once they arrive.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 12.dp),
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                list.forEachIndexed { index, trip ->
                    val top = if (index == 0) 16.dp else 4.dp
                    val bottom = if (index == list.lastIndex) 16.dp else 4.dp
                    PastTripRow(
                        trip,
                        Modifier
                            .clip(RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom))
                            .background(MaterialTheme.colorScheme.surfaceContainer)
                            .padding(horizontal = 14.dp),
                    )
                }
            }
        }
    }
}

/** One finished journey: a steady colour per train, the codes and date, then "Mumbai to New Delhi". */
@Composable
fun PastTripRow(trip: PastTrip, modifier: Modifier = Modifier) {
    val color = remember(trip.number) { pastTripColor(trip.number) }
    val secondary = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        modifier.fillMaxWidth().padding(vertical = 12.dp).semantics(mergeDescendants = true) { },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(color.copy(alpha = 0.22f)), contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.Tram, null, tint = color, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(trip.number, style = MaterialTheme.typography.bodyMedium, color = secondary, maxLines = 1)
                Text("${trip.fromCode} → ${trip.toCode}", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.38f), maxLines = 1, modifier = Modifier.weight(1f))
                Text(passportDay(trip.date), style = MaterialTheme.typography.bodyMedium, color = secondary, maxLines = 1)
            }
            val title = buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(trip.fromCity) }
                append(" to ")
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(trip.toCity) }
            }
            androidx.compose.foundation.text.BasicText(
                title,
                style = MaterialTheme.typography.titleLarge.copy(color = MaterialTheme.colorScheme.onSurface),
                maxLines = 1,
                autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(minFontSize = 17.sp, maxFontSize = 22.sp, stepSize = 0.5.sp),
            )
        }
    }
}

/** A steady colour per train number, so the same train always looks the same. */
internal fun pastTripColor(number: String): Color {
    val palette = listOf(0xD23B3BL, 0x3B7BD2L, 0x34A0C3L, 0xE08A2BL, 0x34C3A0L, 0xB06CFFL)
    val index = number.codePoints().toArray().fold(0) { acc, v -> (acc + v) % palette.size }
    return rgbHex(palette[index])
}

// MARK: Stats sheet

/** Which breakdown the stats sheet opens on. */
enum class PassportTopic { trips, delays, trains }

/** The breakdowns behind "Trip Stats" on the passport page. */
@Composable
fun PassportStatsSheet(topic: PassportTopic, trips: List<PastTrip>, title: String, onDismiss: () -> Unit) {
    val heading = when (topic) {
        PassportTopic.trips -> "Trip Stats"
        PassportTopic.delays -> "Delay Stats"
        PassportTopic.trains -> "Train Stats"
    }
    app.trainy.ui.components.TrainySheet(onDismiss = onDismiss) { close ->
        app.trainy.ui.components.SheetHeader(heading, onClose = close, subtitle = title)
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (trips.isEmpty()) {
                app.trainy.ui.components.TrainyCard {
                    Text("No trips yet", style = MaterialTheme.typography.titleMedium)
                    Text("Stats appear after your first followed train arrives.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                when (topic) {
                    PassportTopic.trips -> TripStats(trips)
                    PassportTopic.delays -> DelayStats(trips)
                    PassportTopic.trains -> {
                        Ranking("Trains travelled most", counts(trips.map { it.name }), unit = "trips")
                        Ranking("By train number", counts(trips.map { it.number }), unit = "trips")
                    }
                }
            }
        }
    }
}

@Composable
private fun TripStats(trips: List<PastTrip>) {
    val distance = trips.sumOf { it.distanceKm }
    val minutes = trips.sumOf { it.durationMinutes }
    val longest = trips.maxByOrNull { it.distanceKm }
    app.trainy.ui.components.TileRow(
        "Trips" to "${trips.size}",
        "Distance" to Format.km(distance),
        "On trains" to Format.span(minutes = minutes),
    )
    app.trainy.ui.components.TileRow(
        "Average trip" to Format.km(distance / maxOf(1, trips.size)),
        "Longest" to (longest?.let { Format.km(it.distanceKm) } ?: "–"),
    )
    Ranking("By year", counts(trips.map { it.date.take(4) }), unit = "trips", sortByKey = true)
    Ranking("By class", counts(trips.map { it.classCode.ifEmpty { "Unknown" } }), unit = "trips")
    Ranking("Stations visited most", counts(trips.flatMap { listOf(it.fromCity, it.toCity) }), unit = "visits")
}

@Composable
private fun DelayStats(trips: List<PastTrip>) {
    val delayed = trips.filter { it.delayMinutes > 0 }
    val total = delayed.sumOf { it.delayMinutes }
    val onTime = ((trips.size - delayed.size).toDouble() / maxOf(1, trips.size) * 100)
    app.trainy.ui.components.TileRow(
        "Lost to delays" to Format.span(minutes = total),
        "On time" to "${onTime.rounded().toInt()}%",
        "Average late" to (if (delayed.isEmpty()) "–" else Format.span(minutes = total / delayed.size)),
    )
    app.trainy.ui.components.TrainyCard {
        if (delayed.isEmpty()) {
            Text("Every trip arrived on time.", style = MaterialTheme.typography.titleMedium)
        } else {
            Text("Most delayed trips", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 6.dp))
            val worst = delayed.sortedByDescending { it.delayMinutes }.take(8)
            worst.forEachIndexed { index, trip ->
                Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("${trip.fromCity} to ${trip.toCity}", style = MaterialTheme.typography.titleSmall, maxLines = 1)
                        Text("${trip.number} · ${passportDay(trip.date)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(
                        "${Format.span(minutes = trip.delayMinutes)} late",
                        style = MaterialTheme.typography.titleSmall,
                        color = if (trip.delayMinutes >= 60) app.trainy.ui.theme.TrainyColors.Cancelled else app.trainy.ui.theme.TrainyColors.Late,
                    )
                }
                if (index != worst.lastIndex) HorizontalDivider()
            }
        }
    }
}

private fun counts(values: List<String>): Map<String, Int> = values.groupingBy { it }.eachCount()

/** A ranked list with one bar per row, longest first (or newest first for years). */
@Composable
private fun Ranking(title: String, counts: Map<String, Int>, unit: String, sortByKey: Boolean = false) {
    val rows = counts.entries
        .sortedWith { a, b ->
            if (sortByKey) b.key.compareTo(a.key)
            else if (a.value != b.value) b.value.compareTo(a.value) else a.key.compareTo(b.key)
        }
        .take(8)
    val top = maxOf(1, rows.maxOfOrNull { it.value } ?: 1)
    app.trainy.ui.components.TrainyCard {
        Row(Modifier.padding(bottom = 4.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Text(unit, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        for (row in rows) {
            Row(
                Modifier.padding(vertical = 4.dp).clearAndSetSemantics { contentDescription = "${row.key}, ${row.value} $unit" },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                FitText(row.key, MaterialTheme.typography.bodyMedium, modifier = Modifier.width(120.dp), minScale = 0.8f)
                Box(Modifier.weight(1f).height(18.dp), contentAlignment = Alignment.CenterStart) {
                    Box(
                        Modifier
                            .fillMaxWidth(maxOf(0.02f, row.value.toFloat() / top))
                            .height(8.dp)
                            .clip(RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp))
                            .background(app.trainy.ui.theme.TrainyColors.Route),
                    )
                }
                Text("${row.value}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(30.dp), textAlign = androidx.compose.ui.text.style.TextAlign.End)
            }
        }
    }
}

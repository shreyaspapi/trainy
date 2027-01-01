package app.trainy.ui.passport

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.ArrowCircleRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.Tram
import androidx.compose.material.icons.rounded.WbSunny
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.trainy.core.Format
import app.trainy.core.Passport
import app.trainy.core.PassportInsights
import app.trainy.core.PastTrip
import app.trainy.core.PastTripSort
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.FitText
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.PassportBooklet
import app.trainy.ui.components.PassportColors
import app.trainy.ui.components.PeriodChips
import app.trainy.ui.components.RoundBarButton
import app.trainy.ui.components.capturedBy
import app.trainy.ui.components.passportDay
import app.trainy.ui.components.rememberCardCapture
import app.trainy.ui.components.shareImage
import app.trainy.ui.components.shareText
import app.trainy.ui.map.MapScenes
import app.trainy.ui.reports.ReportCover
import app.trainy.ui.reports.ReportPage
import kotlinx.coroutines.launch
import kotlin.math.ceil

/** Ink on the white passport page. */
private val PageInk = Color(0xFF1B1B1F)
private val PageSecondary = Color(0xFF6B6B73)
private val PageDivider = Color.Black.copy(alpha = 0.1f)

/**
 * Opened by tapping the passport card, full screen like Flighty's
 * passport: a pinned purple bar with round close and share buttons and the
 * ALL-TIME/year chips, the card running edge to edge with the violet map of
 * the period's routes, then the Trips, Distance and Time sections and "More
 * Stats" on a white page. Port of the iOS `PassportDetailView`.
 */
@Composable
fun PassportDetailView(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    /** null means all-time; otherwise one year. */
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    var topic by rememberSaveable { mutableStateOf<PassportTopic?>(null) }
    var report by rememberSaveable { mutableStateOf<ReportPage?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val capture = rememberCardCapture()
    val marginPx = with(LocalDensity.current) { 12.dp.roundToPx() }

    val allTrips = store.pastTrips
    val trips = remember(allTrips, year) { year?.let { y -> allTrips.filter { it.date.startsWith("$y-") } } ?: allTrips }
    val stats = remember(allTrips, year) { Passport.stats(allTrips, year) }
    val insights = remember(trips) { Passport.insights(trips) }
    // The chosen year's routes, like the figures above them.
    val routes = remember(trips) { MapScenes.passport(pastTrips = trips).routes.map { it.points } }
    val period = year?.toString() ?: tr("All-Time")
    val ink = PassportColors.Ink

    FullScreenPage(onDismiss = onDismiss, background = ink) {
        Column(Modifier.fillMaxSize()) {
            // Pinned top bar.
            Column(
                Modifier.fillMaxWidth().background(ink).statusBarsPadding().padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 14.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RoundBarButton(Icons.Rounded.Close, tr("Close"), PassportColors.Lilac.copy(alpha = 0.4f), Color.White, onDismiss)
                    Text(tr("Trainy Passport"), color = Color.White, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
                    RoundBarButton(Icons.Rounded.Share, tr("Share passport"), PassportColors.Lilac.copy(alpha = 0.4f), Color.White) {
                        scope.launch {
                            shareImage(
                                context,
                                capture.bitmap(marginPx),
                                text = tr("My Trainy Passport: %@ trips, %@ by train.", stats.trips, stats.distance),
                                title = tr("My Trainy Passport"),
                            )
                        }
                    }
                }
                PeriodChips(
                    years = Passport.years(allTrips),
                    year = year,
                    onYear = { year = it },
                    ink = Color.White,
                    unselectedInk = PassportColors.Lilac,
                    selectedFill = Color.White.copy(alpha = 0.12f),
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
            }

            // Purple above the card and white below it, so pulling past either end never shows a gap.
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(0f to ink, 0.5f to ink, 0.5f to Color.White, 1f to Color.White)),
                contentAlignment = Alignment.TopCenter,
            ) {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().verticalScroll(rememberScrollState())) {
                    PassportBooklet(
                        stats = stats,
                        insights = insights,
                        period = period,
                        name = store.userName,
                        firstTrip = allTrips.minOfOrNull { it.date },
                        mapRoutes = routes,
                        flatBottom = true,
                        modifier = Modifier.capturedBy(capture),
                    )
                    Column(Modifier.fillMaxWidth().background(Color.White)) {
                        PassportSections(insights, period = year?.toString() ?: tr("all time"))
                        MoreStats(
                            onTrips = { topic = PassportTopic.trips },
                            onDelays = { report = ReportPage.delays },
                            onTrains = { report = ReportPage.trains },
                        )
                        Spacer(Modifier.navigationBarsPadding())
                    }
                }
            }
        }

        topic?.let { t ->
            PassportStatsSheet(t, Passport.sorted(trips, by = PastTripSort.date), title = capitalized(stats.title), onDismiss = { topic = null })
        }
        report?.let { ReportCover(it, onDismiss = { report = null }) }
    }
}

@Composable
private fun MoreStats(onTrips: () -> Unit, onDelays: () -> Unit, onTrains: () -> Unit) {
    Column(Modifier.padding(start = 20.dp, end = 20.dp, bottom = 48.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(tr("More Stats"), color = PageInk, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold), modifier = Modifier.padding(top = 18.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color.Black.copy(alpha = 0.04f))) {
            StatLink(tr("Trip Stats"), tr("By year, class and station"), Icons.Rounded.Tram, onTrips)
            HorizontalDivider(Modifier.padding(start = 52.dp), color = PageDivider)
            StatLink(tr("Delay Report"), tr("Time lost and the most delayed trips"), Icons.Rounded.Timer, onDelays)
            HorizontalDivider(Modifier.padding(start = 52.dp), color = PageDivider)
            StatLink(tr("Train Stats"), tr("Trains, classes and berths"), Icons.Rounded.Train, onTrains)
        }
    }
}

@Composable
private fun StatLink(title: String, detail: String, icon: ImageVector, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Icon(icon, null, tint = PassportColors.Bar, modifier = Modifier.size(24.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = PageInk, style = MaterialTheme.typography.titleMedium)
            Text(detail, color = PageSecondary, style = MaterialTheme.typography.bodySmall)
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = PageSecondary)
    }
}

// MARK: Trips, Distance and Time

/** The three sections under the passport card, drawn on the white page like Flighty's. */
@Composable
fun PassportSections(insights: PassportInsights, period: String) {
    Column(Modifier.fillMaxWidth()) {
        TripsSection(insights, period)
        HorizontalDivider(color = PageDivider)
        DistanceSection(insights, period)
        HorizontalDivider(color = PageDivider)
        TimeSection(insights, period)
    }
}

@Composable
private fun TripsSection(insights: PassportInsights, period: String) {
    var byWeekday by rememberSaveable { mutableStateOf(true) }
    PageSection(tr("Trips"), share = if (insights.trips == 1) tr("I took %lld train trip (%@) — tracked with Trainy.", insights.trips, period) else tr("I took %lld train trips (%@) — tracked with Trainy.", insights.trips, period)) {
        Text("${insights.trips}", color = PageInk, fontSize = 56.sp, lineHeight = 60.sp, fontWeight = FontWeight.Bold, style = TextStyle(fontFeatureSettings = "tnum"))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Breakdown(insights.dayTrips, tr("under 8 hours"))
            Breakdown(insights.overnight, tr("overnight"))
            Breakdown(insights.multiDay, tr("longer than a day"))
        }
        Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(tr("TRIPS PER"), color = PageInk, style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp))
            Spacer(Modifier.width(6.dp))
            PageToggle(tr("Month"), selected = !byWeekday) { byWeekday = false }
            PageToggle(tr("Weekday"), selected = byWeekday) { byWeekday = true }
        }
        Crossfade(byWeekday, label = "trips-chart") { weekday ->
            val names = if (weekday) listOf(tr("Sun"), tr("Mon"), tr("Tue"), tr("Wed"), tr("Thu"), tr("Fri"), tr("Sat"))
            else listOf(
                tr("January"), tr("February"), tr("March"), tr("April"), tr("May"), tr("June"),
                tr("July"), tr("August"), tr("September"), tr("October"), tr("November"), tr("December"),
            )
            // Months show their first letter under the bars ("J", "F", …), in the app's language.
            val labels = if (weekday) names else names.map(::initial)
            val values = if (weekday) insights.perWeekday else insights.perMonth
            BarChart(
                values,
                labels,
                Modifier.fillMaxWidth().height(170.dp).clearAndSetSemantics {
                    val list = names.zip(values).joinToString(", ") { (n, v) -> "$n $v" }
                    contentDescription = if (weekday) tr("Trips per weekday: %@", list) else tr("Trips per month: %@", list)
                },
            )
        }
    }
}

/**
 * Bars on a light grid with the counts on the leading axis and the period
 * labels under each bar (the iOS Swift Charts bar chart, drawn by hand).
 */
@Composable
private fun BarChart(values: List<Int>, labels: List<String>, modifier: Modifier) {
    val measurer = rememberTextMeasurer()
    val top = maxOf(3, values.maxOrNull() ?: 0)
    // About four grid lines at a round step.
    val step = listOf(1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000).firstOrNull { ceil(top.toDouble() / it) <= 4 } ?: ceil(top / 4.0).toInt()
    val axisStyle = TextStyle(color = PageSecondary, fontSize = 11.sp)
    val labelStyle = TextStyle(color = PageSecondary, fontSize = 12.sp)
    Canvas(modifier) {
        val axisWidth = 24.dp.toPx()
        val labelHeight = 20.dp.toPx()
        val plotHeight = size.height - labelHeight
        val plotWidth = size.width - axisWidth
        val scaleTop = maxOf(top, ceil(top.toDouble() / step).toInt() * step).toFloat()
        var tick = 0
        while (tick <= scaleTop) {
            val y = plotHeight - plotHeight * tick / scaleTop
            drawLine(PageInk.copy(alpha = 0.12f), Offset(axisWidth, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
            val text = measurer.measure("$tick", axisStyle)
            drawText(text, topLeft = Offset(0f, (y - text.size.height / 2f).coerceIn(0f, plotHeight - text.size.height)))
            tick += step
        }
        val slot = plotWidth / values.size
        val barWidth = slot * 0.55f
        val radius = 4.dp.toPx()
        values.forEachIndexed { index, value ->
            val x = axisWidth + slot * index + (slot - barWidth) / 2
            val h = plotHeight * value / scaleTop
            if (h > 0) {
                val path = Path().apply {
                    addRoundRect(
                        androidx.compose.ui.geometry.RoundRect(
                            left = x, top = plotHeight - h, right = x + barWidth, bottom = plotHeight,
                            topLeftCornerRadius = CornerRadius(minOf(radius, h)), topRightCornerRadius = CornerRadius(minOf(radius, h)),
                        ),
                    )
                }
                drawPath(path, PassportColors.Bar)
            }
            labels.getOrNull(index)?.let { label ->
                val text = measurer.measure(label, labelStyle)
                drawText(text, topLeft = Offset(x + barWidth / 2 - text.size.width / 2f, plotHeight + 4.dp.toPx()))
            }
        }
    }
}

@Composable
private fun DistanceSection(insights: PassportInsights, period: String) {
    val km = Format.kmParts(insights.distanceKm)
    PageSection(
        tr("Distance"),
        share = tr("I travelled %@ by train (%@), %@× around the Earth. Tracked with Trainy.", Format.km(insights.distanceKm), period, Passport.ratio(insights.aroundEarth)),
    ) {
        BigFigure(listOf(km.number to km.unit))
        Text(tr("Average trip: %@", Format.km(insights.averageKm)), color = PageInk, style = MaterialTheme.typography.bodyMedium)
        Column(Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Comparison(insights.aroundEarth, tr("Around Earth"), Icons.Rounded.Public, Color(0xFF4FC3F7))
            Comparison(insights.toMoon, tr("To the Moon"), Icons.Rounded.DarkMode, Color(0xFF9E9EA6))
            Comparison(insights.aroundSun, tr("Around the Sun"), Icons.Rounded.WbSunny, Color(0xFFFFB300))
        }
        val shortest = insights.shortest
        val longest = insights.longest
        if (shortest != null) {
            HorizontalDivider(Modifier.padding(vertical = 6.dp), color = PageDivider)
            Extreme(tr("Shortest trip"), shortest)
        }
        if (longest != null && longest.id != shortest?.id) {
            HorizontalDivider(Modifier.padding(vertical = 6.dp), color = PageDivider)
            Extreme(tr("Longest trip"), longest)
        }
    }
}

/** A capsule filled as far as the ratio goes, with a minimum so it never looks empty. */
@Composable
private fun Comparison(value: Double, label: String, icon: ImageVector, tint: Color) {
    BoxWithConstraints(
        Modifier.fillMaxWidth().height(46.dp).clearAndSetSemantics { contentDescription = tr("%@ times %@", Passport.ratio(value), label.lowercase()) },
    ) {
        val height = maxHeight
        val fill = maxOf(height, minOf(maxWidth, maxWidth * value.toFloat()))
        Box(Modifier.fillMaxSize().clip(CircleShape).background(PassportColors.Track))
        Box(Modifier.width(fill).height(height).clip(CircleShape).background(PassportColors.Bar))
        Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .padding(start = 2.dp)
                    .size(height - 4.dp)
                    .clip(CircleShape)
                    .background(Color.White)
                    .border(2.dp, PassportColors.Track.copy(alpha = 0.6f), CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon(icon, null, tint = tint, modifier = Modifier.size(24.dp)) }
            Spacer(Modifier.weight(1f))
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("${Passport.ratio(value)}×") }
                    append(" $label")
                },
                color = Color.White,
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.padding(end = 18.dp),
            )
        }
    }
}

@Composable
private fun Extreme(title: String, trip: PastTrip) {
    Column(Modifier.semantics(mergeDescendants = true) { }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, color = PageSecondary, style = MaterialTheme.typography.bodyMedium)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(34.dp).clip(CircleShape).background(PassportColors.Bar.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Tram, null, tint = PassportColors.Bar, modifier = Modifier.size(18.dp))
            }
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FitText(trip.fromCity, MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold), color = PageInk, modifier = Modifier.weight(1f, fill = false))
                    Icon(Icons.Rounded.ArrowCircleRight, null, tint = PageInk, modifier = Modifier.size(16.dp))
                    FitText(trip.toCity, MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold), color = PageInk, modifier = Modifier.weight(1f, fill = false))
                }
                Text("${trip.number} · ${passportDay(trip.date)}", color = PageSecondary, style = MaterialTheme.typography.bodySmall)
            }
            val km = Format.kmParts(trip.distanceKm)
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, fontSize = 20.sp, color = PageInk)) { append(km.number) }
                    withStyle(SpanStyle(fontSize = 14.sp, color = PageSecondary)) { append(" ${km.unit}") }
                },
                style = TextStyle(fontFeatureSettings = "tnum"),
            )
        }
    }
}

@Composable
private fun TimeSection(insights: PassportInsights, period: String) {
    PageSection(tr("Time on Trains"), share = tr("I spent %@ on trains (%@). Tracked with Trainy.", Format.span(minutes = insights.minutes), period)) {
        BigFigure(listOf("${insights.minutes / 60}" to "h", " ${insights.minutes % 60}" to "m"), gap = "")
        Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                TimeUnit(tr("Days"), insights.days, Modifier.weight(1f))
                TimeUnit(tr("Weeks"), insights.weeks, Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                TimeUnit(tr("Months"), insights.months, Modifier.weight(1f))
                TimeUnit(tr("Years"), insights.years, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun TimeUnit(label: String, value: Double, modifier: Modifier) {
    Column(modifier) {
        Text(label, color = PageSecondary, style = MaterialTheme.typography.bodyMedium)
        Text(Passport.ratio(value), color = PageInk, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"))
    }
}

// MARK: Building blocks

/** A big bold number with a grey unit ("18,420 km", "13h 6m"), shrinking to fit one line. */
@Composable
private fun BigFigure(parts: List<Pair<String, String>>, gap: String = " ") {
    val text = buildAnnotatedString {
        for ((number, unit) in parts) {
            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = PageInk)) { append(number) }
            withStyle(SpanStyle(fontSize = 0.6.em, color = PageSecondary)) { append("$gap$unit") }
        }
    }
    androidx.compose.foundation.text.BasicText(
        text,
        style = TextStyle(fontSize = 56.sp, fontFeatureSettings = "tnum"),
        maxLines = 1,
        autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(minFontSize = 28.sp, maxFontSize = 56.sp, stepSize = 1.sp),
    )
}

@Composable
private fun PageSection(title: String, share: String, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 24.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, color = PageInk, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold), modifier = Modifier.weight(1f))
            SharePill(share, dark = false)
        }
        content()
    }
}

/**
 * The "Share" pill at the top right of a section: white with a soft shadow
 * on the white passport page, tonal on the dark report cards.
 */
@Composable
internal fun SharePill(text: String, dark: Boolean) {
    val context = LocalContext.current
    Surface(
        onClick = { shareText(context, text) },
        shape = CircleShape,
        color = if (dark) MaterialTheme.colorScheme.secondaryContainer else Color.White,
        contentColor = if (dark) MaterialTheme.colorScheme.onSecondaryContainer else PageInk,
        shadowElevation = if (dark) 0.dp else 3.dp,
    ) {
        Row(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(Icons.Rounded.Share, null, modifier = Modifier.size(16.dp))
            Text(tr("Share"), style = MaterialTheme.typography.labelLarge)
        }
    }
}

@Composable
private fun Breakdown(count: Int, text: String) {
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = PageInk)) { append("$count") }
            append(" $text")
        },
        color = PageSecondary,
        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Normal),
    )
}

@Composable
private fun PageToggle(title: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        title,
        color = if (selected) PageInk else PageSecondary,
        style = MaterialTheme.typography.bodyMedium.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal),
        modifier = Modifier
            .clip(CircleShape)
            .background(if (selected) PageInk.copy(alpha = 0.07f) else Color.Transparent)
            .clickable(onClick = onClick)
            .semantics { this.selected = selected }
            .padding(horizontal = 12.dp, vertical = 6.dp),
    )
}

/** The first letter of [name] as the reader sees it, which in Indian scripts can be several chars. */
private fun initial(name: String): String {
    val chars = java.text.BreakIterator.getCharacterInstance()
    chars.setText(name)
    val end = chars.next()
    return if (end == java.text.BreakIterator.DONE) name else name.substring(0, end)
}

/** Swift's `capitalized`: each word, also after a hyphen, starts upper case ("All-Time Trainy Passport"). */
internal fun capitalized(text: String): String =
    text.lowercase().replace(Regex("(^|[\\s-])(\\p{L})")) { it.groupValues[1] + it.groupValues[2].uppercase() }

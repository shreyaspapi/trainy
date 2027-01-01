package app.trainy.ui.reports

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import app.trainy.core.DelayBand
import app.trainy.core.DelayReport
import app.trainy.core.Format
import app.trainy.core.KindShare
import app.trainy.core.LateShare
import app.trainy.core.Passport
import app.trainy.core.PastTrip
import app.trainy.core.Tally
import app.trainy.core.TrainKind
import app.trainy.core.TrainStats
import app.trainy.core.tr
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.FitText
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.components.LEDText
import app.trainy.ui.components.PeriodChips
import app.trainy.ui.components.RakeView
import app.trainy.ui.components.RoundBarButton
import app.trainy.ui.components.badge
import app.trainy.ui.components.ledWidth
import app.trainy.ui.components.livery
import app.trainy.ui.components.passportDay
import app.trainy.ui.components.rgbHex
import app.trainy.ui.components.shareText
import app.trainy.ui.theme.TrainyColors
import java.util.Locale

/** Which full-page report the Passport opens. */
enum class ReportPage { delays, trains }

/** Opens the right full-page report. */
@Composable
fun ReportCover(page: ReportPage, onDismiss: () -> Unit) {
    when (page) {
        ReportPage.delays -> DelayReportView(onDismiss)
        ReportPage.trains -> TrainStatsView(onDismiss)
    }
}

private fun yearTrips(all: List<PastTrip>, year: Int?): List<PastTrip> =
    if (year == null) all else all.filter { it.date.startsWith("$year-") }

// MARK: Delay Report

private val Amber = rgbHex(0xFFB020)
private val Blush = rgbHex(0xFFC9C2)
private val BoardBlack = rgbHex(0x0B0B0D)
private val LateRed = TrainyColors.Cancelled

/**
 * How late your trains ran, styled as an Indian station departure board
 * (Figma 45): a red hero with the dot-matrix "lost to delays" board, the
 * worst delay and the most delayed trains, then punctuality, train and
 * station performance and every late arrival.
 */
@Composable
fun DelayReportView(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    val trips = yearTrips(store.pastTrips, year)
    val report = remember(trips) { DelayReport(trips) }
    val period = year?.toString() ?: tr("All-Time")
    val bar = rgbHex(0x2C0709)

    ReportScaffold(
        title = tr("Delay report"),
        ink = Color.White,
        barBackground = bar,
        buttonFill = Color.White.copy(alpha = 0.18f),
        chipFill = Color.White.copy(alpha = 0.16f),
        heroColors = listOf(bar, rgbHex(0x7A0E12), rgbHex(0xB01519)),
        lightBar = false,
        empty = report.journeys == 0,
        years = Passport.years(store.pastTrips),
        year = year,
        onYear = { year = it },
        shareText = delaySummary(report, period),
        onDismiss = onDismiss,
        hero = { DelayHero(report, period) },
        sections = { DelaySections(report, period) },
    )
}

@Composable
private fun DelayHero(r: DelayReport, period: String) {
    Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 30.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
        Column {
            Row(Modifier.padding(bottom = 10.dp)) {
                val style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp, color = Amber)
                Text(tr("TRAINY · DELAY BOARD"), style = style, modifier = Modifier.weight(1f))
                Text(period.uppercase(), style = style)
            }
            Box(Modifier.fillMaxWidth().height(2.dp).background(Amber))
        }

        if (r.journeys == 0) {
            LostBoard(r)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(if (r.unknown > 0) tr("No delays known yet") else tr("No journeys yet"), color = Color.White, style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold))
                Text(
                    if (r.unknown > 0) tr("Trains added after they ran have no live record, so how late they were isn't known. Follow a train before it leaves and its delay shows here.")
                    else tr("Trains you follow move here once they arrive, with how late they ran."),
                    color = Blush,
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("${r.latePercent}%", color = Color.White, fontSize = 54.sp, lineHeight = 58.sp, fontWeight = FontWeight.Bold, letterSpacing = (-1.5).sp)
                Text(tr("of my trains arrived late"), color = Color.White, style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold))
                Text(tr("%lld of %lld journeys reached after the scheduled time", r.late, r.journeys), color = Blush, style = MaterialTheme.typography.bodyMedium)
                if (r.unknown > 0) {
                    Text(
                        if (r.unknown == 1) tr("1 journey added after it ran is left out: its delay isn't known.")
                        else tr("%lld journeys added after they ran are left out: their delays aren't known.", r.unknown),
                        color = Blush.copy(alpha = 0.8f),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }

            LostBoard(r)

            r.worst?.let { worst ->
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("Worst delay"), color = Color.White, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold))
                    BoxWithConstraints(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(BoardBlack)
                            .padding(horizontal = 14.dp, vertical = 12.dp)
                            .clearAndSetSemantics { contentDescription = tr("%@ late on %@, %@ to %@", Format.span(minutes = worst.delayMinutes), worst.number, worst.fromCode, worst.toCode) },
                    ) {
                        // The lamps only have Latin letters and digits, so the board stays in English.
                        val texts = listOf(ledSpan(worst.delayMinutes), worst.number, "${worst.fromCode}-${worst.toCode}")
                        // The biggest lamps that fit on one line.
                        val pitch = listOf(2.6.dp, 2.2.dp, 1.8.dp).firstOrNull { p -> texts.fold(24.dp) { w, t -> w + ledWidth(t, p) } <= maxWidth } ?: 1.8.dp
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            LEDText(texts[0], pitch, rgbHex(0xFF4D3D))
                            Spacer(Modifier.weight(1f).widthIn(min = 12.dp))
                            LEDText(texts[1], pitch, Amber)
                            Spacer(Modifier.weight(1f).widthIn(min = 12.dp))
                            LEDText(texts[2], pitch, Amber)
                        }
                    }
                }
            }

            if (r.mostDelayed.isNotEmpty()) MostDelayed(r)
        }
    }
}

/** The dot-matrix board: hours and minutes lost, with the caption under it. */
@Composable
private fun LostBoard(r: DelayReport) {
    val hours = String.format(Locale.ROOT, "%02d", r.lateMinutes / 60)
    val minutes = String.format(Locale.ROOT, "%02d", r.lateMinutes % 60)
    val caption = when {
        r.journeys == 0 -> tr("NOTHING LOST TO DELAYS YET")
        r.late == 0 -> tr("LOST TO DELAYS · EVERY TRAIN ON TIME")
        else -> tr("LOST TO DELAYS · LATE TRAINS AVERAGED %@", Format.span(minutes = r.averageLateMinutes).uppercase())
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(BoardBlack)
            .border(2.dp, Color.Black.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
            .padding(16.dp)
            .clearAndSetSemantics { contentDescription = tr("%@ lost to delays", Format.span(minutes = r.lateMinutes)) },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            fun width(big: Dp, small: Dp) = ledWidth(hours, big) + ledWidth("HRS", small) + ledWidth(minutes, big) + ledWidth("MIN", small) + 30.dp
            val (big, small) = listOf(8.dp to 3.dp, 6.5.dp to 2.6.dp, 5.dp to 2.2.dp).firstOrNull { (b, s) -> width(b, s) <= maxWidth } ?: (5.dp to 2.2.dp)
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                LEDText(hours, big, Amber)
                LEDText("HRS", small, Amber)
                LEDText(minutes, big, Amber, Modifier.padding(start = 6.dp))
                LEDText("MIN", small, Amber)
            }
        }
        FitText(
            caption,
            TextStyle(fontFamily = FontFamily.Monospace, fontSize = 10.5.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.6.sp),
            color = Amber.copy(alpha = 0.7f),
        )
    }
}

@Composable
private fun MostDelayed(r: DelayReport) {
    val most = r.mostDelayed[0]
    val longest = maxOf(most.minutes, 1).toFloat()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(tr("Most delayed train"), color = Color.White, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold))
            Text(tr("%@ · %@ late in total", most.name, Format.span(minutes = most.minutes)), color = Blush, style = MaterialTheme.typography.bodyMedium)
        }
        for (train in r.mostDelayed) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.width(112.dp)) {
                    Text(train.number, color = Color.White, fontFamily = FontFamily.Monospace, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text(train.name, color = Blush, style = MaterialTheme.typography.labelSmall, maxLines = 1)
                }
                BoxWithConstraints(Modifier.weight(1f).height(22.dp)) {
                    Box(Modifier.width(maxOf(8.dp, maxWidth * (train.minutes / longest))).height(22.dp).clip(RoundedCornerShape(5.dp)).background(rgbHex(0xFF5A4E)))
                }
                Text(Format.span(minutes = train.minutes), color = Color.White, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.End, modifier = Modifier.width(62.dp))
            }
        }
    }
}

@Composable
private fun DelaySections(r: DelayReport, period: String) {
    ReportSection(tr("My punctuality"), share = tr("My trains ran %@ late in total (%@). Tracked with Trainy.", Format.span(minutes = r.lateMinutes), period)) {
        BigStat(Format.span(minutes = r.lateMinutes), tr("late"), note = tr("across every arrival"))
        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (band in r.bands) BandBar(band.label, band.percent, tone(band.tone))
        }
    }
    ReportSection(tr("Train performance"), share = tr("%lld%% of my trains arrived late (%@). Tracked with Trainy.", r.latePercent, period)) {
        BigStat("${r.latePercent}%", tr("late arrivals"))
        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            for (share in r.byTrain) {
                val kind = TrainKind.of(name = share.name, number = share.code)
                ShareBar(kind.badge, kind.livery.body, "${share.code} ${share.name}", share)
            }
        }
    }
    r.worstStation?.let { worst ->
        ReportSection(tr("Station performance"), share = tr("%lld%% of my trains reached %@ late. Tracked with Trainy.", worst.percent, worst.name)) {
            BigStat("${worst.percent}%", tr("late at %@", worst.name))
            Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                for (share in r.byStation) ShareBar(share.code, rgbHex(0x3A3F4B), share.name, share)
            }
        }
    }
    if (r.lateTrips.isNotEmpty()) {
        ReportSection(tr("Late arrivals"), share = tr("%lld late arrivals, worst %@. Tracked with Trainy.", r.lateTrips.size, Format.span(minutes = r.lateTrips[0].delayMinutes))) {
            BigStat("${r.lateTrips.size}", tr("total"))
            Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                for (trip in r.lateTrips) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(trip.number, fontFamily = FontFamily.Monospace, fontSize = 16.sp, fontWeight = FontWeight.Medium, modifier = Modifier.width(60.dp))
                        Text(Format.span(minutes = trip.delayMinutes), color = LateRed, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.width(72.dp))
                        Text("${trip.fromCode}–${trip.toCode}", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, maxLines = 1, modifier = Modifier.weight(1f))
                        Text(passportDay(trip.date), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, maxLines = 1)
                    }
                }
            }
        }
    }
}

private fun tone(tone: DelayBand.Tone): Color = when (tone) {
    DelayBand.Tone.good -> TrainyColors.OnTime
    DelayBand.Tone.warn -> TrainyColors.Late
    DelayBand.Tone.bad -> TrainyColors.Cancelled
    DelayBand.Tone.worst -> rgbHex(0xB3141B)
    DelayBand.Tone.muted -> rgbHex(0x6B7280)
}

private fun delaySummary(r: DelayReport, period: String): String {
    if (r.journeys == 0) return tr("My Trainy Delay Report")
    val lost = Format.span(minutes = r.lateMinutes)
    val worst = r.worst ?: return tr("My Trainy Delay Report (%@): %lld%% of my trains arrived late, %@ lost to delays.", period, r.latePercent, lost)
    return tr(
        "My Trainy Delay Report (%@): %lld%% of my trains arrived late, %@ lost to delays. Worst: %@ on %@.",
        period, r.latePercent, lost, Format.span(minutes = worst.delayMinutes), worst.number,
    )
}

/** [Format.span] in English ("1d 18h", "10h 22m", "14m") for the dot-matrix lamps. */
private fun ledSpan(minutes: Int): String {
    val total = maxOf(0, minutes)
    val days = total / 1440
    val hours = (total % 1440) / 60
    val mins = total % 60
    return when {
        days > 0 -> if (hours > 0) "${days}d ${hours}h" else "${days}d"
        hours > 0 -> if (mins > 0) "${hours}h ${mins}m" else "${hours}h"
        else -> "${mins}m"
    }
}

// MARK: Train Stats

private val Navy = rgbHex(0x16235C)
private val Lavender = rgbHex(0xDCD3FF)

private enum class Metric {
    journeys, hours, distance;

    val title: String get() = when (this) {
        journeys -> tr("Journeys")
        hours -> tr("Hours")
        distance -> tr("Distance")
    }
}

/**
 * The trains, classes and berths you travel in (Figma 46): a lavender hero
 * with the headline rides and the most ridden trains drawn on their rails,
 * then train types, class and berth, your regulars and the longest and
 * shortest rides.
 */
@Composable
fun TrainStatsView(onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    var year by rememberSaveable { mutableStateOf<Int?>(null) }
    val trips = yearTrips(store.pastTrips, year)
    val stats = remember(trips) { TrainStats(trips) }
    val period = year?.toString() ?: tr("All-Time")

    ReportScaffold(
        title = tr("Train stats"),
        ink = Navy,
        barBackground = Lavender,
        buttonFill = Color.White.copy(alpha = 0.55f),
        chipFill = Color.White.copy(alpha = 0.6f),
        heroColors = listOf(Lavender, rgbHex(0xCFD9FF), rgbHex(0xB4E0FF), rgbHex(0x3F7FD8)),
        lightBar = true,
        empty = stats.journeys == 0,
        years = Passport.years(store.pastTrips),
        year = year,
        onYear = { year = it },
        shareText = stats.mostRidden?.let { tr("My Trainy Train Stats (%@): %lld trains over %lld journeys. Most ridden: %@ %@.", period, stats.trains.size, stats.journeys, it.number, it.name) }
            ?: tr("My Trainy Train Stats"),
        onDismiss = onDismiss,
        hero = { TrainHero(stats) },
        sections = { TrainSections(stats) },
    )
}

@Composable
private fun TrainHero(s: TrainStats) {
    Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        if (s.journeys == 0) {
            Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(tr("No trains yet"), color = Navy, style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.Bold))
                Text(
                    tr("Every train you finish a journey on shows up here: the kind of train, your class and your berth."),
                    color = Navy.copy(alpha = 0.75f),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            Track(44.dp) { RakeView(TrainKind.express, cars = 3, height = 44.dp, modifier = Modifier.padding(start = 20.dp).alpha(0.35f)) }
        } else {
            Row(Modifier.padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Headline(tr("Total Trains"), "${s.trains.size}", if (s.journeys == 1) tr("1 journey") else tr("%lld journeys", s.journeys), s.topKindShare, Modifier.weight(1f))
                s.longest?.let { Headline(tr("Longest Ride"), Format.span(minutes = it.durationMinutes), "${it.fromCode} → ${it.toCode}", it.number, Modifier.weight(1f)) }
                s.shortest?.let { Headline(tr("Shortest Ride"), Format.span(minutes = it.durationMinutes), "${it.fromCode} → ${it.toCode}", it.number, Modifier.weight(1f)) }
            }
            s.mostRidden?.let { top ->
                Column(Modifier.padding(horizontal = 20.dp)) {
                    Text(tr("Most ridden train"), color = Navy, style = MaterialTheme.typography.titleMedium)
                    FitText(top.name, TextStyle(fontSize = 40.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.8).sp), color = Navy, minScale = 0.6f)
                    Text(
                        "${top.number} · ${if (top.journeys == 1) tr("1 journey") else tr("%lld journeys", top.journeys)} · ${Format.span(minutes = top.minutes)}",
                        color = rgbHex(0x2C4FA8),
                        style = MaterialTheme.typography.bodyLarge,
                    )
                }
                RailYard(s)
            }
        }
    }
}

@Composable
private fun Headline(title: String, value: String, sub: String, chip: String?, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, color = Navy, style = MaterialTheme.typography.titleSmall)
        FitText(value, TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Medium), color = Navy)
        FitText(sub, MaterialTheme.typography.labelMedium, color = Navy.copy(alpha = 0.7f), minScale = 0.8f)
        if (chip != null) {
            FitText(
                chip,
                TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.5.sp, fontWeight = FontWeight.Medium),
                color = Navy,
                minScale = 0.8f,
                modifier = Modifier
                    .padding(top = 6.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color.White.copy(alpha = 0.55f))
                    .padding(horizontal = 8.dp, vertical = 4.dp),
            )
        }
    }
}

/** The most ridden train big on the first line, the next three on their own rails. */
@Composable
private fun RailYard(s: TrainStats) {
    val others = s.trains.drop(1).take(3)
    Column(Modifier.fillMaxWidth().padding(bottom = 26.dp).clipToBounds().semantics(mergeDescendants = true) { }) {
        s.mostRidden?.let { top -> Track(55.dp) { RakeView(top.kind, cars = 3, height = 55.dp, modifier = Modifier.padding(start = 16.dp)) } }
        for (train in others) {
            Track(44.dp) {
                Row(Modifier.padding(start = 20.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(Modifier.width(140.dp).padding(bottom = 6.dp)) {
                        Text("${train.number} ${train.name}", color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                        Text(if (train.journeys == 1) tr("1 journey") else tr("%lld journeys", train.journeys), color = Color.White.copy(alpha = 0.75f), style = MaterialTheme.typography.labelMedium)
                    }
                    RakeView(train.kind, cars = 3, height = 38.dp)
                }
            }
        }
    }
}

/** One rail line. The train runs off the screen edge instead of widening the page. */
@Composable
private fun Track(height: Dp, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 22.dp).clipToBounds()) {
        Box(Modifier.fillMaxWidth().height(height), contentAlignment = Alignment.BottomStart) {
            Box(Modifier.wrapContentWidth(Alignment.Start, unbounded = true)) { content() }
        }
        Box(Modifier.fillMaxWidth().height(2.dp).background(Color.White.copy(alpha = 0.4f)))
        Box(Modifier.padding(top = 2.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.2f)))
    }
}

@Composable
private fun TrainSections(s: TrainStats) {
    var metric by rememberSaveable { mutableStateOf(Metric.journeys) }
    ReportSection(tr("Train types"), share = tr("%lld kinds of train so far. Tracked with Trainy.", s.kinds.size)) {
        BigStat("${s.kinds.size}", if (s.kinds.size == 1) tr("kind of train") else tr("kinds of train"), note = tr("Grouped by Indian Railways service"))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Metric.entries.forEachIndexed { index, m ->
                SegmentedButton(
                    selected = metric == m,
                    onClick = { metric = m },
                    shape = SegmentedButtonDefaults.itemShape(index, Metric.entries.size),
                ) { Text(m.title) }
            }
        }
        fun value(share: KindShare) = when (metric) {
            Metric.journeys -> share.journeys
            Metric.hours -> share.minutes
            Metric.distance -> share.km
        }
        fun label(value: Int) = when (metric) {
            Metric.journeys -> "$value"
            Metric.hours -> Format.span(minutes = value)
            Metric.distance -> Format.km(value)
        }
        // Biggest bar first for the chosen metric; ties keep the journeys order.
        val values = s.kinds.withIndex()
            .map { (order, share) -> Triple(share.kind, value(share), order) }
            .sortedWith { a, b -> if (a.second != b.second) b.second.compareTo(a.second) else a.third.compareTo(b.third) }
        val top = maxOf(values.maxOfOrNull { it.second } ?: 1, 1).toFloat()
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for ((kind, value, _) in values) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(kind.title, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), modifier = Modifier.width(104.dp))
                    BoxWithConstraints(Modifier.weight(1f).height(10.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))) {
                        Box(Modifier.width(maxOf(8.dp, maxWidth * (value / top))).height(10.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                    }
                    Text(label(value), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(64.dp))
                }
            }
        }
    }

    val classes = s.classes.filter { it.count > 0 }
    val berths = s.berths.filter { it.count > 0 }
    val topClass = classes.maxByOrNull { it.count }
    ReportSection(
        tr("Class and berth"),
        share = topClass?.let { tr("I travel %@ most often (%lld%%). Tracked with Trainy.", it.name, it.percent) } ?: tr("Tracked with Trainy."),
    ) {
        if (classes.isEmpty() && berths.isEmpty()) {
            Text(tr("Add trains with their PNR to see your classes and berths."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (classes.isNotEmpty()) Legend(classes, listOf(0x0B2E6B, 0x1F5BD8, 0x4C8DF6, 0x8CC0FF, 0xC9DEFF, 0x6D8FD6, 0x3346A3, 0xA9B8DA))
        if (classes.isNotEmpty() && berths.isNotEmpty()) HorizontalDivider(Modifier.padding(vertical = 4.dp))
        if (berths.isNotEmpty()) Legend(berths, listOf(0x12A150, 0xF59E0B, 0x1F5BD8, 0x6DD39B, 0x8CC0FF, 0x9AA3B5))
    }

    val regular = s.regulars.firstOrNull()
    ReportSection(
        tr("Your regulars"),
        share = regular?.let { tr("I've taken %@ %@ %lld times. Tracked with Trainy.", it.number, it.name, it.journeys) } ?: tr("Tracked with Trainy."),
    ) {
        if (regular != null) BigStat(regular.number, "× ${regular.journeys}", note = tr("%@ is your most repeated train", regular.name))
        else BigStat(tr("None"), "", note = tr("No repeat trains yet."))
    }

    s.longest?.let { longest ->
        ReportSection(tr("Longest and shortest"), share = tr("Longest train ride: %@ on %@. Tracked with Trainy.", Format.span(minutes = longest.durationMinutes), longest.number)) {
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                RideCard(tr("Longest ride"), longest, Modifier.weight(1f))
                val shortest = s.shortest
                if (shortest != null) RideCard(tr("Shortest ride"), shortest, Modifier.weight(1f)) else Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Legend(rows: List<Tally>, colors: List<Long>) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        rows.forEachIndexed { index, row ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(18.dp).clip(RoundedCornerShape(5.dp)).background(rgbHex(colors[index % colors.size])))
                Text(row.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text("${row.count}", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium))
                Text("${row.percent}%", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(44.dp))
            }
        }
    }
}

@Composable
private fun RideCard(title: String, trip: PastTrip, modifier: Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceContainerHigh).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        FitText(Format.span(minutes = trip.durationMinutes), MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Medium))
        Text(passportDay(trip.date), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Box(Modifier.fillMaxWidth().padding(vertical = 10.dp).height(28.dp).clipToBounds(), contentAlignment = Alignment.CenterStart) {
            Box(Modifier.wrapContentWidth(Alignment.Start, unbounded = true)) {
                RakeView(TrainKind.of(name = trip.name, number = trip.number), cars = 1, height = 28.dp)
            }
        }
        FitText(
            "${trip.number} · ${trip.fromCode}–${trip.toCode}",
            TextStyle(fontFamily = FontFamily.Monospace, fontSize = 12.sp, fontWeight = FontWeight.Medium),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            minScale = 0.8f,
            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f)).padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}

// MARK: Shared pieces

/**
 * A pinned coloured bar (close, title, share, period chips) over a coloured
 * hero, then the sections as dark cards (Figma 45, 46; the iOS app puts them
 * on a white page). With nothing to show, the hero fills the page and there
 * are no sections.
 *
 * @param lightBar true when the bar is light, so the status bar icons turn dark.
 * @param heroColors top to bottom; the first should match [barBackground].
 */
@Composable
fun ReportScaffold(
    title: String,
    ink: Color,
    barBackground: Color,
    buttonFill: Color,
    chipFill: Color,
    heroColors: List<Color>,
    lightBar: Boolean,
    empty: Boolean,
    years: List<Int>,
    year: Int?,
    onYear: (Int?) -> Unit,
    shareText: String,
    onDismiss: () -> Unit,
    hero: @Composable ColumnScope.() -> Unit,
    sections: @Composable ColumnScope.() -> Unit,
) {
    val context = LocalContext.current
    FullScreenPage(onDismiss = onDismiss, background = barBackground) {
        val view = LocalView.current
        SideEffect {
            (view.parent as? DialogWindowProvider)?.window?.let { window ->
                WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = lightBar
            }
        }
        val page = MaterialTheme.colorScheme.surface
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.fillMaxWidth().background(barBackground).statusBarsPadding().padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 14.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RoundBarButton(Icons.Rounded.Close, tr("Close"), buttonFill, ink, onDismiss)
                    Text(title, color = ink, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
                    RoundBarButton(Icons.Rounded.Share, tr("Share %@", title), buttonFill, ink) { shareText(context, shareText, title) }
                }
                PeriodChips(years, year, onYear, ink = ink, selectedFill = chipFill, modifier = Modifier.padding(horizontal = 4.dp))
            }

            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    // Overscroll shows the hero colour at the top and the page colour at the bottom.
                    .background(Brush.verticalGradient(0f to heroColors.first(), 0.5f to heroColors.first(), 0.5f to (if (empty) heroColors.last() else page), 1f to (if (empty) heroColors.last() else page))),
            ) {
                val viewport = maxHeight
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .then(if (empty) Modifier.heightIn(min = viewport) else Modifier)
                            .background(Brush.verticalGradient(heroColors)),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Column(Modifier.widthIn(max = 640.dp).fillMaxWidth(), content = hero)
                    }
                    if (!empty) {
                        Column(
                            Modifier.fillMaxWidth().background(page).padding(horizontal = 16.dp, vertical = 16.dp).navigationBarsPadding(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Column(Modifier.widthIn(max = 640.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp), content = sections)
                            Spacer(Modifier.height(32.dp))
                        }
                    }
                }
            }
        }
    }
}

/** A dark card with a title and a Share pill. */
@Composable
fun ReportSection(title: String, share: String, content: @Composable ColumnScope.() -> Unit) {
    val context = LocalContext.current
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(start = 18.dp, end = 18.dp, top = 18.dp, bottom = 22.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            androidx.compose.material3.Surface(
                onClick = { shareText(context, share) },
                shape = CircleShape,
                color = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
            ) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    androidx.compose.material3.Icon(Icons.Rounded.Share, null, modifier = Modifier.size(16.dp))
                    Text(tr("Share"), style = MaterialTheme.typography.labelLarge)
                }
            }
        }
        content()
    }
}

/** "7h 52m late" with the number big and the unit grey, plus an optional line under it. */
@Composable
fun BigStat(value: String, unit: String, note: String? = null) {
    Column(Modifier.semantics(mergeDescendants = true) { }) {
        val text = buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.Bold, letterSpacing = (-0.03).em, color = MaterialTheme.colorScheme.onSurface)) { append(value) }
            if (unit.isNotEmpty()) withStyle(SpanStyle(fontSize = 0.58.em, color = MaterialTheme.colorScheme.onSurfaceVariant)) { append(" $unit") }
        }
        androidx.compose.foundation.text.BasicText(
            text,
            style = TextStyle(fontSize = 52.sp),
            maxLines = 1,
            autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(minFontSize = 26.sp, maxFontSize = 52.sp, stepSize = 1.sp),
        )
        if (note != null) Text(note, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** One delay band: label, a bar out of 100%, and the percentage. */
@Composable
fun BandBar(label: String, percent: Int, color: Color) {
    Row(Modifier.semantics(mergeDescendants = true) { }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), modifier = Modifier.width(108.dp))
        BoxWithConstraints(Modifier.weight(1f).height(12.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))) {
            if (percent > 0) Box(Modifier.width(maxOf(18.dp, maxWidth * (percent / 100f))).height(12.dp).clip(CircleShape).background(color))
        }
        Text("$percent%", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.End, modifier = Modifier.width(44.dp))
    }
}

/** A train or station with how often it was late, and a red bar. */
@Composable
fun ShareBar(badge: String, badgeColor: Color, title: String, share: LateShare) {
    Column(Modifier.semantics(mergeDescendants = true) { }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                badge,
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.4.sp,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(badgeColor).padding(horizontal = 6.dp, vertical = 3.dp),
            )
            Text(title, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), maxLines = 1, modifier = Modifier.weight(1f))
            Text(
                buildAnnotatedString {
                    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append("${share.percent}%") }
                    withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant)) { append(" (${share.late}/${share.total})") }
                },
                style = MaterialTheme.typography.bodyLarge,
            )
        }
        BoxWithConstraints(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))) {
            if (share.percent > 0) Box(Modifier.width(maxWidth * (share.percent / 100f)).height(8.dp).clip(CircleShape).background(LateRed))
        }
    }
}

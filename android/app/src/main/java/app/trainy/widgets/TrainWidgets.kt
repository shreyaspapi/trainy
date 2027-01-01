package app.trainy.widgets

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.trainy.MainActivity
import app.trainy.R
import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.core.PushTripRef
import app.trainy.core.TrainLiveState
import app.trainy.core.TrainyPalette
import app.trainy.core.WidgetLines
import app.trainy.core.WidgetSnapshot
import app.trainy.core.WidgetTrain
import app.trainy.core.instantSince1970
import app.trainy.core.timeIntervalSince1970
import app.trainy.core.tr
import java.time.Instant

// The home-screen widgets (Figma 12 and 65), drawn with Glance from the
// snapshot the app writes (WidgetBridge). Port of NextTrainWidget.swift and
// WidgetViews.swift. Dark only, like the app.

private object WidgetColors {
    val background = Color(0xFF1D2025)
    val card = Color(0xFF2A2D33)
    val white = Color(0xFFFFFFFF)
    val secondary = Color(0x99FFFFFF)
    val tertiary = Color(0x8CFFFFFF)
    val faint = Color(0x73FFFFFF)
    val divider = Color(0x1FFFFFFF)
    val yellow = Color(TrainyPalette.yellow)
    val onYellow = Color(TrainyPalette.onYellow)
    val good = Color(TrainyPalette.good)
    val warn = Color(TrainyPalette.warn)
    val bad = Color(TrainyPalette.bad)
}

private fun provider(color: Color) = ColorProvider(color)

private fun style(size: Int, color: Color = WidgetColors.white, bold: Boolean = false) =
    TextStyle(color = provider(color), fontSize = size.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)

private fun medium(size: Int, color: Color = WidgetColors.white) =
    TextStyle(color = provider(color), fontSize = size.sp, fontWeight = FontWeight.Medium)

private fun statusColor(state: TrainLiveState) = Color(TrainyPalette.color(state))

/** Opens `train` in the app: `trainy://train/<number>/<date>`. */
private fun open(context: Context, train: WidgetTrain?): Action {
    val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    if (train != null) {
        intent.action = Intent.ACTION_VIEW
        intent.data = Uri.parse(PushTripRef(trainNumber = train.info.trainNumber, date = train.info.date).url.toString())
    }
    return actionStartActivity(intent)
}

/** Opens the app at Add train: `trainy://add`. */
private fun openAdd(context: Context): Action = actionStartActivity(
    Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .setAction(Intent.ACTION_VIEW)
        .setData(Uri.parse(MainActivity.ADD_TRAIN_URL)),
)

// MARK: Next train

/** The saved train on its way now, or the next one to leave. Small: one big number; wide: the departure board. */
class NextTrainWidget : GlanceAppWidget() {
    override val sizeMode: SizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val snapshot = WidgetBridge.read(context)
        provideContent {
            val now = Instant.now()
            val train = snapshot?.current(now)
            val size = LocalSize.current
            val wide = size.width >= 220.dp
            Box(
                modifier = GlanceModifier.fillMaxSize().background(WidgetColors.background).cornerRadius(24.dp)
                    .clickable(open(LocalContext.current, train)),
            ) {
                if (train == null) {
                    EmptyTrains()
                } else {
                    val lines = train.lines(now)
                    when {
                        // Centred, so a tall cell doesn't leave the board stuck to the top.
                        wide -> Box(GlanceModifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.CenterStart) {
                            JourneyCard(lines, width = size.width - 32.dp, boxedCells = true, showsTimes = size.height >= 170.dp)
                        }
                        lines.phase == WidgetLines.Phase.upcoming && lines.platform != null &&
                            train.departure - now.timeIntervalSince1970 < 3 * 3600 -> SmallPlatform(train, lines)
                        lines.phase == WidgetLines.Phase.upcoming || lines.phase == WidgetLines.Phase.cancelled -> SmallNextTrip(train, lines)
                        else -> SmallLive(lines, width = size.width - 32.dp)
                    }
                }
            }
        }
    }
}

class NextTrainWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = NextTrainWidget()
}

// MARK: My Trains

/** Every train in My Trains, the nearest one big (Figma 65); shorter, a list (Figma 12). */
class MyTrainsWidget : GlanceAppWidget() {
    override val sizeMode: SizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val snapshot = WidgetBridge.read(context)
        provideContent {
            val now = Instant.now()
            val size = LocalSize.current
            val remaining = snapshot?.remaining(now).orEmpty()
            val current = snapshot?.current(now)
            Box(
                modifier = GlanceModifier.fillMaxSize().background(WidgetColors.background).cornerRadius(24.dp)
                    .clickable(open(LocalContext.current, current)),
            ) {
                if (snapshot == null || remaining.isEmpty()) {
                    EmptyTrains()
                } else if (size.height >= 300.dp) {
                    MyTrainsLarge(snapshot, current, remaining.size, now, width = size.width - 32.dp)
                } else {
                    MyTrainsList(remaining, now, rows = (((size.height - 56.dp) / 58.dp).toInt()).coerceIn(1, 4))
                }
            }
        }
    }
}

class MyTrainsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MyTrainsWidget()
}

// MARK: Pieces

@Composable
private fun TramBadge(size: Dp) {
    Image(provider = ImageProvider(R.drawable.ic_widget_tram_badge), contentDescription = null, modifier = GlanceModifier.size(size))
}

/** `● On time` in a tinted capsule. */
@Composable
private fun StatusPill(text: String, color: Color) {
    Box(
        modifier = GlanceModifier.background(color.copy(alpha = 0.18f)).cornerRadius(10.dp).padding(horizontal = 9.dp, vertical = 3.dp),
    ) {
        Text(text, style = medium(12, color), maxLines = 1)
    }
}

@Composable
private fun Track(lines: WidgetLines, width: Dp, codeSp: Int, marker: Boolean = true) {
    val context = LocalContext.current
    val height = (codeSp * 1.35f).dp
    val bitmap = TrackBitmap.draw(
        context, width.value, height.value, lines.info.fromCode, lines.info.toCode,
        progress = lines.progress, codeSp = codeSp.toFloat(), marker = marker,
    )
    Image(
        provider = ImageProvider(bitmap),
        contentDescription = tr("%@ to %@", lines.info.fromCode, lines.info.toCode),
        modifier = GlanceModifier.width(width).height(height),
    )
}

/** A grey caps heading over a value: one cell of the departure board. */
@Composable
private fun Cell(label: String, value: String, modifier: GlanceModifier, valueColor: Color = WidgetColors.white, labelColor: Color = WidgetColors.tertiary) {
    Column(modifier = modifier) {
        Text(label.uppercase(), style = medium(10, labelColor), maxLines = 1)
        Text(value, style = style(15, valueColor, bold = true), maxLines = 1)
    }
}

/**
 * The big departure-board card: train and status, the track between the
 * codes, when it left and arrives, then NEXT STOP · ARRIVES IN · PLATFORM.
 * `boxedCells`: the cells as tiles with a yellow platform tile (Figma 12).
 */
@Composable
private fun JourneyCard(lines: WidgetLines, width: Dp, boxedCells: Boolean, showsTimes: Boolean) {
    Column(modifier = GlanceModifier.fillMaxWidth()) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TramBadge(20.dp)
            Spacer(GlanceModifier.width(8.dp))
            Text(
                "${lines.info.trainNumber} · ${Format.shortTrainName(lines.info.trainName)}",
                style = medium(14, WidgetColors.secondary), maxLines = 1, modifier = GlanceModifier.defaultWeight(),
            )
            StatusPill(lines.status, statusColor(lines.state))
        }
        Spacer(GlanceModifier.height(8.dp))
        Track(lines, width, codeSp = 28)
        if (showsTimes) {
            Row(modifier = GlanceModifier.fillMaxWidth()) {
                Text(lines.departureLine, style = style(12, WidgetColors.secondary), maxLines = 1, modifier = GlanceModifier.defaultWeight())
                Text(lines.arrivalLine, style = style(12, WidgetColors.secondary), maxLines = 1)
            }
        }
        Spacer(GlanceModifier.height(8.dp))
        if (boxedCells) {
            Row(modifier = GlanceModifier.fillMaxWidth()) {
                Cell(lines.stopLabel, lines.stop, GlanceModifier.defaultWeight().background(WidgetColors.card).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 8.dp))
                Spacer(GlanceModifier.width(6.dp))
                if (lines.countdownTarget != null) {
                    Cell(lines.countdownLabel, lines.countdown, GlanceModifier.defaultWeight().background(WidgetColors.card).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 8.dp))
                    Spacer(GlanceModifier.width(6.dp))
                }
                val platform = lines.platform
                if (platform != null) {
                    Cell(
                        tr("Platform"), platform,
                        GlanceModifier.defaultWeight().background(WidgetColors.yellow).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 8.dp),
                        valueColor = WidgetColors.onYellow, labelColor = WidgetColors.onYellow,
                    )
                } else {
                    Cell(tr("Platform"), "–", GlanceModifier.defaultWeight().background(WidgetColors.card).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 8.dp))
                }
            }
        } else {
            Box(GlanceModifier.fillMaxWidth().height(1.dp).background(WidgetColors.divider)) {}
            Spacer(GlanceModifier.height(8.dp))
            Row(modifier = GlanceModifier.fillMaxWidth()) {
                Cell(lines.stopLabel, lines.stop, GlanceModifier.defaultWeight())
                if (lines.countdownTarget != null) Cell(lines.countdownLabel, lines.countdown, GlanceModifier.defaultWeight())
                Cell(tr("Platform"), lines.platform ?: "–", GlanceModifier, valueColor = if (lines.platform == null) WidgetColors.white else WidgetColors.yellow)
            }
        }
    }
}

/** Small, while on its way: `Arrives in 10h 22m`. */
@Composable
private fun SmallLive(lines: WidgetLines, width: Dp) {
    Column(modifier = GlanceModifier.fillMaxSize().padding(16.dp)) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TramBadge(22.dp)
            Spacer(GlanceModifier.width(6.dp))
            Text(lines.info.trainNumber, style = medium(14, WidgetColors.secondary), maxLines = 1, modifier = GlanceModifier.defaultWeight())
            Text(lines.status, style = medium(12, statusColor(lines.state)), maxLines = 1)
        }
        Spacer(GlanceModifier.defaultWeight())
        Text(lines.countdownLabel, style = style(12, WidgetColors.secondary), maxLines = 1)
        Text(lines.countdown, style = style(28, bold = true), maxLines = 1)
        Spacer(GlanceModifier.height(4.dp))
        Track(lines, width, codeSp = 13, marker = lines.phase == WidgetLines.Phase.running || lines.phase == WidgetLines.Phase.arrived)
        Spacer(GlanceModifier.defaultWeight())
        Text(lines.nextLine, style = style(12, WidgetColors.secondary), maxLines = 1)
    }
}

/** Small, before the next train leaves (Figma 12 "NEXT TRIP 1d 18h"). */
@Composable
private fun SmallNextTrip(train: WidgetTrain, lines: WidgetLines) {
    Column(modifier = GlanceModifier.fillMaxSize().padding(16.dp)) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TramBadge(22.dp)
            Spacer(GlanceModifier.defaultWeight())
            Text(IST.weekday(train.departureDate), style = medium(12, WidgetColors.secondary), maxLines = 1)
        }
        Spacer(GlanceModifier.defaultWeight())
        Text(tr("NEXT TRIP"), style = medium(11, WidgetColors.tertiary), maxLines = 1)
        Text(lines.countdown, style = style(30, bold = true), maxLines = 1)
        Text("${train.info.fromCode} → ${train.info.toCode}", style = style(15, bold = true), maxLines = 1)
        Row(modifier = GlanceModifier.fillMaxWidth()) {
            Text(
                "${train.info.trainNumber} ${Format.shortTrainName(train.info.trainName)} · ${IST.time(train.departureDate)}",
                style = style(12, WidgetColors.secondary), maxLines = 1, modifier = GlanceModifier.defaultWeight(),
            )
        }
        val booking = train.booking
        when {
            lines.phase == WidgetLines.Phase.cancelled -> Text(tr("Cancelled"), style = medium(12, WidgetColors.bad), maxLines = 1)
            booking != null -> Text(booking, style = medium(12, if (train.bookingConfirmed == true) WidgetColors.good else WidgetColors.warn), maxLines = 1)
            else -> {}
        }
    }
}

/** Small, soon before departure with the platform known (Figma 12, the yellow tile). */
@Composable
private fun SmallPlatform(train: WidgetTrain, lines: WidgetLines) {
    Column(modifier = GlanceModifier.fillMaxSize().background(WidgetColors.yellow).cornerRadius(24.dp).padding(16.dp)) {
        Text(tr("PLATFORM"), style = medium(11, WidgetColors.onYellow), maxLines = 1)
        Text(lines.platform ?: "–", style = style(52, WidgetColors.onYellow, bold = true), maxLines = 1)
        Spacer(GlanceModifier.defaultWeight())
        Text("${train.info.fromCode} · ${IST.time(train.departureDate)}", style = style(13, WidgetColors.onYellow, bold = true), maxLines = 1)
        // WidgetLines says "Now" (in the app's language) once the time has come.
        val due = lines.countdown == WidgetLines.span(Instant.EPOCH, Instant.EPOCH)
        Text(if (due) tr("Departs now") else tr("Departs in %@", lines.countdown), style = style(12, WidgetColors.onYellow), maxLines = 1)
    }
}

/** "No trains coming up". */
@Composable
private fun EmptyTrains() {
    Column(modifier = GlanceModifier.fillMaxSize().padding(16.dp)) {
        Image(provider = ImageProvider(R.drawable.ic_live_tracker), contentDescription = null, modifier = GlanceModifier.size(28.dp))
        Spacer(GlanceModifier.defaultWeight())
        Text(tr("No trains coming up"), style = style(16, bold = true), maxLines = 2)
        Text(tr("Add one in Trainy and it shows here."), style = style(12, WidgetColors.secondary), maxLines = 2)
    }
}

/** Figma 65: header, the big card, the trains after it, "Updated 22:10". */
@Composable
private fun MyTrainsLarge(snapshot: WidgetSnapshot, current: WidgetTrain?, count: Int, now: Instant, width: Dp) {
    val context = LocalContext.current
    Column(modifier = GlanceModifier.fillMaxSize().padding(16.dp)) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Image(provider = ImageProvider(R.drawable.ic_live_tracker), contentDescription = null, modifier = GlanceModifier.size(28.dp))
            Spacer(GlanceModifier.width(10.dp))
            Text(tr("My Trains"), style = style(18, bold = true), maxLines = 1, modifier = GlanceModifier.defaultWeight())
            Text(if (count == 1) tr("1 train") else tr("%lld trains", count), style = style(13, WidgetColors.tertiary), maxLines = 1)
        }
        Spacer(GlanceModifier.height(10.dp))
        if (current != null) {
            Box(modifier = GlanceModifier.fillMaxWidth().background(WidgetColors.card).cornerRadius(18.dp).padding(14.dp).clickable(open(context, current))) {
                JourneyCard(current.lines(now), width = width - 28.dp, boxedCells = false, showsTimes = true)
            }
        }
        for (train in snapshot.later(now, limit = 2)) {
            LaterRow(train, now)
        }
        Spacer(GlanceModifier.defaultWeight())
        Text(tr("Updated %@", IST.time(instantSince1970(snapshot.writtenAt))), style = style(11, WidgetColors.faint), maxLines = 1)
    }
}

/** `1d / 18 HOURS   NDLS → HWH / 16:50 – 09:55 · 12302 Rajdhani   [Confirmed]`. */
@Composable
private fun LaterRow(train: WidgetTrain, now: Instant) {
    val minutes = ((train.departure - now.timeIntervalSince1970) / 60).toInt()
    val countdown = Format.countdown(minutes)
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 8.dp).clickable(open(LocalContext.current, train)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = GlanceModifier.width(56.dp)) {
            Text(countdown.big, style = style(22, bold = true), maxLines = 1)
            Text(countdown.small, style = medium(8, WidgetColors.tertiary), maxLines = 1)
        }
        Column(modifier = GlanceModifier.defaultWeight()) {
            Text("${train.info.fromCode} → ${train.info.toCode}", style = style(15, bold = true), maxLines = 1)
            Text(
                "${IST.time(train.departureDate)} – ${IST.time(train.state.destinationDate)} · ${train.info.trainNumber} ${Format.shortTrainName(train.info.trainName)}",
                style = style(12, WidgetColors.secondary), maxLines = 1,
            )
        }
        val booking = train.booking
        if (train.state.status == TrainLiveState.Status.cancelled) {
            StatusPill(tr("Cancelled"), WidgetColors.bad)
        } else if (booking != null) {
            StatusPill(booking, if (train.bookingConfirmed == true) WidgetColors.good else WidgetColors.warn)
        }
    }
}

/** Figma 12: "My Trains +" and a tile per train, nearest first. */
@Composable
private fun MyTrainsList(trains: List<WidgetTrain>, now: Instant, rows: Int) {
    val context = LocalContext.current
    Column(modifier = GlanceModifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("My Trains"), style = style(16, bold = true), maxLines = 1, modifier = GlanceModifier.defaultWeight())
            Text("+", style = style(22, Color(0xFFADC6FF)), maxLines = 1, modifier = GlanceModifier.padding(horizontal = 6.dp).clickable(openAdd(context)))
        }
        Spacer(GlanceModifier.height(6.dp))
        for (train in trains.take(rows)) {
            ListRow(train, now)
            Spacer(GlanceModifier.height(6.dp))
        }
    }
}

@Composable
private fun ListRow(train: WidgetTrain, now: Instant) {
    val lines = train.lines(now)
    // On its way: time to arrival; else to departure.
    val target = if (lines.phase == WidgetLines.Phase.running) train.state.destinationArrival else train.departure
    val countdown = Format.countdown(((target - now.timeIntervalSince1970) / 60).toInt())
    Row(
        modifier = GlanceModifier.fillMaxWidth().height(52.dp).background(WidgetColors.card).cornerRadius(12.dp)
            .padding(horizontal = 12.dp).clickable(open(LocalContext.current, train)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(countdown.big, style = style(18, bold = true), maxLines = 1, modifier = GlanceModifier.width(44.dp))
        Column(modifier = GlanceModifier.defaultWeight()) {
            Text("${train.info.fromName} → ${train.info.toName}", style = style(14, bold = true), maxLines = 1)
            Text(
                "${train.info.fromCode} ${IST.time(train.departureDate)} · ${train.info.toCode} ${IST.time(train.state.destinationDate)}",
                style = style(12, WidgetColors.secondary), maxLines = 1,
            )
        }
        val booking = train.booking
        when {
            train.state.status == TrainLiveState.Status.cancelled -> Text(tr("Cancelled"), style = medium(12, WidgetColors.bad), maxLines = 1)
            booking != null && lines.phase == WidgetLines.Phase.upcoming ->
                Text(booking, style = medium(12, if (train.bookingConfirmed == true) WidgetColors.good else WidgetColors.warn), maxLines = 1)
            else -> Text(lines.status, style = medium(12, statusColor(train.state)), maxLines = 1)
        }
    }
}

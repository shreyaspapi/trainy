package app.trainy.ui.components

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Tram
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import app.trainy.core.Coordinate
import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.core.Passport
import app.trainy.core.PassportInsights
import app.trainy.core.PassportStats
import app.trainy.core.TrainKind
import app.trainy.core.tr
import app.trainy.ui.theme.TrainyColors
import java.io.File
import java.time.Instant

// Shared pieces of the Passport, its reports and friends' Passports
// (PassportView.swift, PassportMap.swift, ReportViews.swift).

/** `0xRRGGBB` as an opaque colour, like the Swift `Color(hex:)`. */
fun rgbHex(value: Long): Color = Color(0xFF000000 or value)

object PassportColors {
    /** The purple of the passport page's bar, a shade darker than the top of the card. */
    val Ink = rgbHex(0x1B0868)
    val Lilac = rgbHex(0xB9A6FF)
    val Violet = rgbHex(0x7B5CFF)
    /** Bars and icons on the white passport page. */
    val Bar = rgbHex(0x6B2BD9)
    val Track = rgbHex(0xC4B5F7)
    /** Your avatar colour everywhere on the Passport. */
    val Me = rgbHex(0xE2B340)
    /** The red delays card. */
    val DelayGradient = listOf(rgbHex(0xB01519), rgbHex(0x7A0E12), rgbHex(0x4A0A0D))
    /** The lilac "Most travelled train" card. */
    val TravelledGradient = listOf(rgbHex(0xDCD3FF), rgbHex(0xC9DBFF), rgbHex(0xB4E0FF))
    val Navy = rgbHex(0x16235C)
}

/** `yyyy-MM-dd` as "Nov 23, 2026", or the raw text when it doesn't parse. */
fun passportDay(isoDay: String): String = IST.date(isoDay = isoDay)?.let { IST.monthDayYear(it) } ?: isoDay

// MARK: Passport card

/**
 * The card at the top of the Passport, made to look like a rail passport: a
 * strip of the stations travelled, the headline numbers and a
 * machine-readable strip with the traveller's name.
 *
 * @param mapRoutes routes for the violet map under the station strip; the map is shown only on the details page.
 * @param flatBottom square bottom corners, for when the card runs into the page below it.
 */
@Composable
fun PassportBooklet(
    stats: PassportStats,
    insights: PassportInsights,
    period: String,
    name: String,
    firstTrip: String?,
    modifier: Modifier = Modifier,
    mapRoutes: List<List<Coordinate>>? = null,
    flatBottom: Boolean = false,
) {
    val bottom = if (flatBottom) 0.dp else 24.dp
    val shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp, bottomStart = bottom, bottomEnd = bottom)
    val density = LocalDensity.current
    val glow = with(density) { 320.dp.toPx() }
    Column(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .drawBehind {
                drawRect(Brush.verticalGradient(listOf(rgbHex(0x2A0E8F), rgbHex(0x1A0866), rgbHex(0x120548))))
                // A soft glow behind the numbers, like the foil on a passport page.
                drawRect(Brush.radialGradient(listOf(PassportColors.Violet.copy(alpha = 0.55f), Color.Transparent), center = Offset(size.width, 0f), radius = glow))
            }
            .then(if (flatBottom) Modifier else Modifier.border(1.dp, Color.White.copy(alpha = 0.1f), shape))
            .clearAndSetSemantics {
                contentDescription = tr("Trainy Passport, %@: %@ trips, %@, %@ on trains, %@ stations, %@ states", period, stats.trips, stats.distance, stats.time, stats.stations, stats.states)
            },
    ) {
        StationTrail(insights.stationTrail, Modifier.padding(top = 14.dp, bottom = 16.dp))

        if (mapRoutes != null) {
            PassportMap(mapRoutes, Modifier.fillMaxWidth().height(300.dp).padding(horizontal = 6.dp))
            Canvas(Modifier.fillMaxWidth().padding(top = 18.dp, bottom = 26.dp).height(1.dp)) {
                drawLine(
                    Color.White.copy(alpha = 0.22f), Offset(0f, 0f), Offset(size.width, 0f), strokeWidth = 1.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx())),
                )
            }
        }

        Column(Modifier.padding(horizontal = 18.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    FitText(tr("MY TRAINY PASSPORT"), TextStyle(fontSize = 21.sp, fontWeight = FontWeight.Medium, letterSpacing = 1.2.sp), color = Color.White)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Icons.Rounded.Badge, null, tint = Color.White.copy(alpha = 0.7f), modifier = Modifier.size(12.dp))
                        Text(tr("PASSPORT · RAIL PASS · पासपोर्ट"), color = Color.White.copy(alpha = 0.7f), fontSize = 12.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.6.sp, maxLines = 1)
                    }
                }
                Box(
                    Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(Brush.linearGradient(listOf(TrainyColors.Yellow, rgbHex(0xFF9F0A)))),
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Rounded.Tram, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(22.dp)) }
            }

            val km = Format.kmParts(insights.distanceKm)
            Row {
                BookletFigure(tr("TRIPS"), stats.trips, size = 40, modifier = Modifier.weight(1f))
                BookletFigure(tr("DISTANCE"), km.number, unit = km.unit, size = 40, modifier = Modifier.weight(1f))
            }
            Row {
                BookletFigure(tr("TIME ON TRAINS"), stats.time, size = 26, modifier = Modifier.weight(1f))
                Row(Modifier.weight(1f)) {
                    BookletFigure(tr("STATIONS"), stats.stations, size = 26, modifier = Modifier.weight(1f))
                    BookletFigure(tr("STATES"), stats.states, size = 26, modifier = Modifier.weight(1f))
                }
            }
        }

        MachineStrip(
            Passport.machineLines(name = name, period = period, firstTrip = firstTrip, home = insights.stationTrail.firstOrNull(), issued = Instant.now()),
            Modifier.padding(top = 20.dp, bottom = 14.dp),
        )
    }
}

/** Station codes with small train marks between them, running off both edges. */
@Composable
private fun StationTrail(trail: List<String>, modifier: Modifier) {
    val codes = trail.ifEmpty { listOf("NDLS", "MMCT", "HWH", "MAS", "SBC") }
    val colors = listOf(rgbHex(0xFFB86B), rgbHex(0xFF7AD9), rgbHex(0xB79CFF), rgbHex(0x6EC8FF))
    // The strip is wider than the card on purpose; it is centred and clipped,
    // so its width never widens the card.
    Box(modifier.fillMaxWidth().height(18.dp).clipToBounds(), contentAlignment = Alignment.Center) {
        Row(
            Modifier.wrapContentWidth(Alignment.CenterHorizontally, unbounded = true),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val alpha = if (trail.isEmpty()) 0.4f else 1f
            codes.takeLast(8).forEachIndexed { index, code ->
                val color = colors[index % colors.size]
                repeat(3) { Icon(Icons.Rounded.Tram, null, tint = color.copy(alpha = 0.85f * alpha), modifier = Modifier.size(10.dp)) }
                Text(code, color = color.copy(alpha = alpha), fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
            }
        }
    }
}

@Composable
private fun MachineStrip(lines: List<String>, modifier: Modifier) {
    Column(
        modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.18f)).padding(horizontal = 14.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        for (line in lines) {
            FitText(line, TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp), color = Color.White.copy(alpha = 0.6f), minScale = 0.5f)
        }
    }
}

@Composable
private fun BookletFigure(label: String, value: String, size: Int, modifier: Modifier = Modifier, unit: String? = null) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(label, color = Color.White.copy(alpha = 0.72f), fontSize = 12.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.8.sp, maxLines = 1)
        val text = androidx.compose.ui.text.buildAnnotatedString {
            append(value)
            if (unit != null) {
                pushStyle(androidx.compose.ui.text.SpanStyle(fontSize = 0.6.em, fontWeight = FontWeight.Normal, color = Color.White.copy(alpha = 0.85f)))
                append(" $unit")
                pop()
            }
        }
        androidx.compose.foundation.text.BasicText(
            text,
            style = TextStyle(color = Color.White, fontSize = size.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
            maxLines = 1,
            autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(minFontSize = (size * 0.5).sp, maxFontSize = size.sp, stepSize = 0.5.sp),
        )
    }
}

// MARK: Violet map

/**
 * A flat violet map of India with the routes travelled, for the passport
 * card. The iOS app paints a satellite snapshot violet; here India is drawn
 * from the Figma outline ([IndiaOutline]) and each route is projected onto it,
 * a white line with an amber dot at each end.
 */
@Composable
fun PassportMap(routes: List<List<Coordinate>>, modifier: Modifier = Modifier) {
    val land = rgbHex(0x6A2CF5)
    val stop = rgbHex(0xFFB547)
    val rim = rgbHex(0x2A0E8F)
    Canvas(modifier.clearAndSetSemantics { }) {
        val fit = IndiaOutline.fit(size)
        translate(fit.offset.x, fit.offset.y) {
            scale(fit.scale, fit.scale, pivot = Offset.Zero) {
                drawPath(IndiaOutline.indiaPath, land)
                drawPath(IndiaOutline.lankaPath, land)
            }
        }
        val line = Stroke(width = 1.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        val dot = 4.dp.toPx()
        for (route in routes) {
            if (route.size < 2) continue
            val points = route.map { fit.apply(IndiaOutline.project(it)) }
            val path = Path().apply {
                moveTo(points[0].x, points[0].y)
                for (p in points.drop(1)) lineTo(p.x, p.y)
            }
            drawPath(path, Color.White.copy(alpha = 0.9f), style = line)
            for (end in listOf(points.first(), points.last())) {
                drawCircle(rim, radius = dot + 1.5.dp.toPx(), center = end)
                drawCircle(stop, radius = dot, center = end)
            }
        }
    }
}

// MARK: Coloured pages (passport details, reports)

/** A round button in a coloured page's top bar (close, share). */
@Composable
fun RoundBarButton(icon: ImageVector, description: String, fill: Color, tint: Color, onClick: () -> Unit) {
    Box(
        Modifier
            .size(48.dp)
            .clip(CircleShape)
            .clickable(onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(fill), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
        }
    }
}

/**
 * ALL-TIME and one chip per year, in a coloured top bar. `null` is all-time.
 * The chosen chip is filled, the others outlined (Figma 45, 46).
 */
@Composable
fun PeriodChips(
    years: List<Int>,
    year: Int?,
    onYear: (Int?) -> Unit,
    ink: Color,
    selectedFill: Color,
    modifier: Modifier = Modifier,
    unselectedInk: Color = ink.copy(alpha = 0.7f),
) {
    Row(modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PeriodChip(tr("All-Time"), year == null, ink, unselectedInk, selectedFill) { onYear(null) }
        for (value in years) PeriodChip(value.toString(), year == value, ink, unselectedInk, selectedFill) { onYear(value) }
    }
}

@Composable
private fun PeriodChip(title: String, selected: Boolean, ink: Color, unselectedInk: Color, fill: Color, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Text(
        title.uppercase(),
        color = if (selected) ink else unselectedInk,
        fontSize = 14.sp,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
        letterSpacing = 0.4.sp,
        modifier = Modifier
            .clip(shape)
            .then(if (selected) Modifier.background(fill) else Modifier.border(1.dp, unselectedInk.copy(alpha = 0.45f), shape))
            .clickable(onClick = onClick)
            .semantics { if (selected) this.selected = true }
            .padding(horizontal = 16.dp, vertical = 9.dp),
    )
}

// MARK: Sharing

/** Android's share sheet with plain text. */
fun shareText(context: Context, text: String, title: String? = null) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    if (title != null) send.putExtra(Intent.EXTRA_TITLE, title)
    context.startActivity(Intent.createChooser(send, title))
}

/**
 * Android's share sheet with a picture and a line of text. The picture is
 * written to the app's cache (`cache/shared/`, served by the FileProvider
 * `<package>.share`); without a picture the text alone is shared.
 */
fun shareImage(context: Context, bitmap: Bitmap?, text: String, title: String) {
    if (bitmap == null) return shareText(context, text, title)
    val uri = runCatching {
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        val file = File(dir, "trainy-passport.png")
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    }.getOrNull() ?: return shareText(context, text, title)
    val send = Intent(Intent.ACTION_SEND)
        .setType("image/png")
        .putExtra(Intent.EXTRA_STREAM, uri)
        .putExtra(Intent.EXTRA_TEXT, text)
        .putExtra(Intent.EXTRA_TITLE, title)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri(title, uri)
    context.startActivity(Intent.createChooser(send, title))
}

/**
 * Records what a composable draws so it can be shared as a picture (the iOS
 * `ImageRenderer`). Put [Modifier.capturedBy] on the card, then call
 * [bitmap] when the user shares.
 */
class CardCapture internal constructor(internal val layer: GraphicsLayer) {
    /** The card on black with a 12dp margin, as the iOS app shares it; null before it has been drawn. */
    suspend fun bitmap(marginPx: Int): Bitmap? {
        if (layer.size.width <= 0 || layer.size.height <= 0) return null
        val card = runCatching { layer.toImageBitmap().asAndroidBitmap() }.getOrNull() ?: return null
        val soft = if (card.config == Bitmap.Config.HARDWARE) card.copy(Bitmap.Config.ARGB_8888, false) else card
        val out = Bitmap.createBitmap(soft.width + marginPx * 2, soft.height + marginPx * 2, Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(out).apply {
            drawColor(android.graphics.Color.BLACK)
            drawBitmap(soft, marginPx.toFloat(), marginPx.toFloat(), null)
        }
        return out
    }
}

@Composable
fun rememberCardCapture(): CardCapture {
    val layer = rememberGraphicsLayer()
    return remember(layer) { CardCapture(layer) }
}

fun Modifier.capturedBy(capture: CardCapture): Modifier = drawWithContent {
    capture.layer.record { this@drawWithContent.drawContent() }
    drawLayer(capture.layer)
}

// MARK: Dot-matrix lettering

/**
 * Dot-matrix lettering, like the boards on Indian Railways platforms. Each
 * character is a 5×7 grid of lamps; [pitch] is the distance between lamps,
 * so the text is always `7 × pitch` tall and `(6n − 1) × pitch` wide.
 */
@Composable
fun LEDText(text: String, pitch: Dp, color: Color, modifier: Modifier = Modifier) {
    val glyphs = remember(text) { text.uppercase().map(LEDFont::glyph) }
    val columns = maxOf(glyphs.size * 6 - 1, 1)
    Canvas(modifier.size(pitch * columns, pitch * 7).semantics { contentDescription = text }) {
        val p = pitch.toPx()
        val lamp = p * 0.76f
        // Two passes: the glow of the lit lamps first, then every lamp on top.
        for (glow in listOf(true, false)) {
            for ((index, rows) in glyphs.withIndex()) {
                for (row in 0 until 7) for (column in 0 until 5) {
                    val lit = rows[row] and (1 shl (4 - column)) != 0
                    val center = Offset((index * 6 + column) * p + lamp / 2, row * p + lamp / 2)
                    if (glow) {
                        if (lit) drawCircle(color.copy(alpha = 0.22f), radius = lamp * 0.95f, center = center)
                    } else {
                        drawCircle(if (lit) color else color.copy(alpha = 0.08f), radius = lamp / 2, center = center)
                    }
                }
            }
        }
    }
}

/** Width of [LEDText] for [text] at [pitch]. */
fun ledWidth(text: String, pitch: Dp): Dp = pitch * maxOf(text.length * 6 - 1, 1)

/** A classic 5×7 lamp font. Each row is five bits, leftmost lamp first. */
object LEDFont {
    fun glyph(character: Char): IntArray = table[character] ?: table.getValue(' ')

    private val table: Map<Char, IntArray> = mapOf(
        ' ' to intArrayOf(0, 0, 0, 0, 0, 0, 0),
        '-' to intArrayOf(0, 0, 0, 0b11111, 0, 0, 0),
        ':' to intArrayOf(0, 0b01100, 0b01100, 0, 0b01100, 0b01100, 0),
        '.' to intArrayOf(0, 0, 0, 0, 0, 0b01100, 0b01100),
        '0' to intArrayOf(0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110),
        '1' to intArrayOf(0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110),
        '2' to intArrayOf(0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111),
        '3' to intArrayOf(0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110),
        '4' to intArrayOf(0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010),
        '5' to intArrayOf(0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110),
        '6' to intArrayOf(0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110),
        '7' to intArrayOf(0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000),
        '8' to intArrayOf(0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110),
        '9' to intArrayOf(0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100),
        'A' to intArrayOf(0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001),
        'B' to intArrayOf(0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110),
        'C' to intArrayOf(0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110),
        'D' to intArrayOf(0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100),
        'E' to intArrayOf(0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111),
        'F' to intArrayOf(0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000),
        'G' to intArrayOf(0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01111),
        'H' to intArrayOf(0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001),
        'I' to intArrayOf(0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110),
        'J' to intArrayOf(0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100),
        'K' to intArrayOf(0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001),
        'L' to intArrayOf(0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111),
        'M' to intArrayOf(0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001),
        'N' to intArrayOf(0b10001, 0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001),
        'O' to intArrayOf(0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110),
        'P' to intArrayOf(0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000),
        'Q' to intArrayOf(0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101),
        'R' to intArrayOf(0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001),
        'S' to intArrayOf(0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110),
        'T' to intArrayOf(0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100),
        'U' to intArrayOf(0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110),
        'V' to intArrayOf(0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100),
        'W' to intArrayOf(0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b10101, 0b01010),
        'X' to intArrayOf(0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001),
        'Y' to intArrayOf(0b10001, 0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100),
        'Z' to intArrayOf(0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111),
    )
}

// MARK: Train art

/** The colours a kind of train is painted in. */
data class Livery(val body: Color, val band: Color, val roof: Color, val loco: Color?, val nose: Boolean)

val TrainKind.livery: Livery
    get() = when (this) {
        TrainKind.rajdhani -> Livery(rgbHex(0xA8232B), rgbHex(0xF1E2C2), rgbHex(0x5E1418), rgbHex(0xC9302C), false)
        TrainKind.vandeBharat -> Livery(rgbHex(0xF7F8FB), rgbHex(0x1F5BD8), rgbHex(0xC9CFDA), null, true)
        TrainKind.shatabdi -> Livery(rgbHex(0x25408F), rgbHex(0xE9DFC6), rgbHex(0x16295E), rgbHex(0x2A4FA8), false)
        TrainKind.duronto -> Livery(rgbHex(0xF2C230), rgbHex(0x2E8B57), rgbHex(0x9C7A12), rgbHex(0xC9302C), false)
        TrainKind.tejas -> Livery(rgbHex(0xE9A23B), rgbHex(0x3A2A1A), rgbHex(0x8A5A14), rgbHex(0xC9302C), false)
        TrainKind.humsafar -> Livery(rgbHex(0x2E6FD8), rgbHex(0xF4F1EA), rgbHex(0x1B3F82), rgbHex(0xC9302C), false)
        TrainKind.garibRath -> Livery(rgbHex(0x2E8B57), rgbHex(0xF2C230), rgbHex(0x1C5636), rgbHex(0xC9302C), false)
        TrainKind.superfast, TrainKind.express, TrainKind.local -> Livery(rgbHex(0x3E62A8), rgbHex(0xDCE5F4), rgbHex(0x24396A), rgbHex(0xC9302C), false)
    }

/** Up to three letters for a small badge. */
val TrainKind.badge: String
    get() = when (this) {
        TrainKind.rajdhani -> "RAJ"
        TrainKind.vandeBharat -> "VB"
        TrainKind.shatabdi -> "SHT"
        TrainKind.duronto -> "DRT"
        TrainKind.tejas -> "TEJ"
        TrainKind.humsafar -> "HSF"
        TrainKind.garibRath -> "GR"
        TrainKind.superfast -> "SF"
        TrainKind.express -> "EXP"
        TrainKind.local -> "PAS"
    }

/** Width of a [RakeView] at drawing scale 1 (44 units tall). */
private fun rakeUnitWidth(kind: TrainKind, cars: Int): Float {
    val l = kind.livery
    val head = if (l.nose) 114f else if (l.loco != null) 88f else 0f
    return 2f + head + cars * 122f + 4f
}

/**
 * A side view of a train in its livery, running to the left: engine (or the
 * Vande Bharat nose) and [cars] coaches. The drawing is 44 units tall; it is
 * scaled to [height] and the width follows.
 */
@Composable
fun RakeView(kind: TrainKind, cars: Int, height: Dp, modifier: Modifier = Modifier) {
    val width = height * (rakeUnitWidth(kind, cars) / 44f)
    Canvas(modifier.size(width, height).clearAndSetSemantics { }) {
        val s = size.height / 44f
        scale(s, s, pivot = Offset.Zero) { drawRake(kind.livery, cars) }
    }
}

private fun DrawScope.drawRake(l: Livery, cars: Int) {
    val h = 44f
    val bodyH = 32f
    val dark = rgbHex(0x262B36)
    var x = 2f

    fun bogie(bx: Float, w: Float) {
        drawRect(rgbHex(0x2B2F38), Offset(bx + 10, h - 9), Size(w - 20, 3f))
        for (cx in listOf(bx + 18, bx + 28, bx + w - 28, bx + w - 18)) {
            drawOval(rgbHex(0x1C1F26), Offset(cx - 4, h - 9), Size(8f, 8f))
        }
    }
    fun windows(wx: Float, w: Float, y: Float, n: Int) {
        val step = (w - 24) / n
        for (i in 0 until n) {
            drawRoundRect(dark, Offset(wx + 12 + i * step, y), Size(step - 3, 6f), CornerRadius(1.5f))
        }
    }

    if (l.nose) {
        // The sloped nose is at the left end; the flat end meets the first coach.
        val p = Path().apply {
            moveTo(x + 110, bodyH)
            lineTo(x + 110, 8f)
            quadraticTo(x + 110, 3f, x + 104, 3f)
            lineTo(x + 40, 3f)
            cubicTo(x + 14, 3f, x + 6, bodyH - 6, x, bodyH)
            close()
        }
        drawPath(p, l.body)
        val glass = Path().apply {
            moveTo(x + 50, 6f)
            cubicTo(x + 30, 6f, x + 18, 12f, x + 12, 18f)
            lineTo(x + 48, 18f)
            close()
        }
        drawPath(glass, rgbHex(0x20242E))
        drawRect(l.band, Offset(x + 6, bodyH - 8), Size(104f, 4f))
        windows(x + 50, 60f, 12f, 4)
        bogie(x + 6, 104f)
        x += 114
    } else if (l.loco != null) {
        val lw = 84f
        val p = Path().apply {
            moveTo(x + 8, 4f)
            lineTo(x + lw - 4, 4f)
            quadraticTo(x + lw, 4f, x + lw, 8f)
            lineTo(x + lw, bodyH)
            lineTo(x, bodyH)
            lineTo(x, 14f)
            close()
        }
        drawPath(p, l.loco)
        val cab = Path().apply {
            moveTo(x + 2, 14f)
            lineTo(x + 9, 6f)
            lineTo(x + 20, 6f)
            lineTo(x + 20, 16f)
            lineTo(x + 2, 16f)
            close()
        }
        drawPath(cab, rgbHex(0x20242E))
        drawRect(rgbHex(0xF4F1EA), Offset(x, bodyH - 9), Size(lw, 4f))
        drawRect(rgbHex(0x3B3F48), Offset(x + 30, 1f), Size(26f, 3f))
        bogie(x, lw)
        x += lw + 4
    }

    repeat(cars) {
        val cw = 118f
        drawRoundRect(l.body, Offset(x, 4f), Size(cw, bodyH - 4), CornerRadius(5f))
        drawPath(Path().apply { addRoundRect(RoundRect(x, 4f, x + cw, 7f, CornerRadius(1.5f))) }, l.roof)
        drawRect(l.band, Offset(x, 11f), Size(cw, 10f))
        windows(x, cw, 13f, 7)
        drawRoundRect(dark.copy(alpha = 0.55f), Offset(x + 4, 11f), Size(5f, bodyH - 16), CornerRadius(1f))
        bogie(x, cw)
        x += cw + 4
    }
}

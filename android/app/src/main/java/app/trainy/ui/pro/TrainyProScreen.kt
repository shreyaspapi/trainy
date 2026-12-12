package app.trainy.ui.pro

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.DirectionsWalk
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.QueryStats
import androidx.compose.material.icons.rounded.ScreenLockPortrait
import androidx.compose.material.icons.rounded.Signpost
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.ProProduct
import app.trainy.services.Purchases
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.FullScreenPage
import app.trainy.ui.theme.TrainyColors
import kotlinx.coroutines.launch

/** The night sky's darkest blue, behind the checkout bar. */
private val Night = Color(0xFF05070D)
private val White = Color.White

/**
 * Trainy Pro (Figma 09/50, "redesigned on our own"): a rail pass. A yellow
 * ticket to every line on a night sky, the features as stops along a route,
 * and the plans as fares. Port of the iOS `TrainyProView`.
 *
 * Opened from a train's toolbar, the Passport or Profile, never on its own.
 * Prices come from Google Play; while they load, or when Play can't be
 * reached, the usual prices are shown and buying is off. Back closes it.
 *
 * @param tripID The train a Journey Pass would be for; null when opened away
 *   from a train, which leaves only Season Ticket and Lifetime to pick.
 */
@Composable
fun TrainyProScreen(tripID: String?, onDismiss: () -> Unit) {
    FullScreenPage(onDismiss = onDismiss, background = Night) {
        ProContent(tripID, onDismiss)
    }
}

/** The plans, as fares on the pass. */
private enum class Fare(
    val productID: String,
    val title: String,
    /** The usual price, shown while Google Play's own hasn't arrived. */
    val knownPrice: String,
    val per: String,
    val detail: String,
    val badge: String? = null,
) {
    journey(
        ProProduct.journey, "Journey Pass", "₹49", "one train",
        "Forecast, where to stand, platform alerts and lock screen updates for this train, from booking to arrival.",
    ),
    season(ProProduct.season, "Season Ticket", "₹999", "a year", "Everything in Pro, on every train, for a year. Renews yearly.", badge = "BEST VALUE"),
    lifetime(ProProduct.lifetime, "Lifetime", "₹2,999", "once", "Everything in Pro. Pay once and keep it for good."),
}

/** An alert after buying or restoring. */
private data class Notice(
    val title: String,
    val message: String,
    /** Close Pro after OK, once there is nothing left to buy here. */
    val closes: Boolean = false,
)

private data class Perk(
    val icon: ImageVector,
    val title: String,
    val detail: String,
    /** Not part of a Journey Pass. */
    val membersOnly: Boolean = false,
)

private val perks = listOf(
    Perk(Icons.Rounded.Signpost, "Platform alerts", "Know the moment your platform is announced or changes, before the crowd moves."),
    Perk(Icons.Rounded.QueryStats, "Delay forecasts", "How late your train is likely to be, from how it ran on its recent journeys."),
    Perk(Icons.AutoMirrored.Rounded.DirectionsWalk, "Where to stand", "Your coach's spot on the platform, so you wait at the right door."),
    Perk(Icons.Rounded.ScreenLockPortrait, "Live on your lock screen", "A countdown to your next stop as a Live Update, without opening the app."),
    Perk(Icons.AutoMirrored.Rounded.MenuBook, "The full Passport", "Stats by year, the Delay Report and Train Stats.", membersOnly = true),
)

private const val TERMS_URL = "https://trainy.co.in/terms"
private const val PRIVACY_URL = "https://trainy.co.in/privacy"
private const val MANAGE_URL = "https://play.google.com/store/account/subscriptions?sku=in.co.trainy.app.pro.season&package=in.co.trainy.app"

@Composable
private fun ProContent(tripID: String?, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val purchases = store.purchases
    val context = LocalContext.current
    val uri = LocalUriHandler.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    var fare by rememberSaveable { mutableStateOf(if (tripID == null) Fare.season else Fare.journey) }
    var notice by remember { mutableStateOf<Notice?>(null) }
    var working by remember { mutableStateOf(false) }
    var appeared by remember { mutableStateOf(false) }

    fun price(item: Fare): String = purchases.price(item.productID) ?: item.knownPrice

    /** A Journey Pass needs a train, and isn't sold twice for the same one. */
    fun canPick(item: Fare): Boolean {
        if (item != Fare.journey) return true
        if (tripID == null) return false
        return !store.hasPro(tripID)
    }

    fun note(item: Fare): String? {
        if (item != Fare.journey) return null
        if (tripID == null) return "Bought from a train's screen, for that train."
        if (!canPick(item)) return "Already active for this train."
        return null
    }

    val canBuy = !working && canPick(fare) && purchases.products[fare.productID] != null

    fun buy() = scope.launch {
        val activity = context.findActivity()
        if (activity == null) {
            notice = Notice("Purchase didn't go through", "Google Play couldn't be opened from here. Please try again.")
            return@launch
        }
        working = true
        val bought = fare
        try {
            when (val outcome = purchases.buy(activity, bought.productID, tripID)) {
                Purchases.Outcome.Bought -> notice = Notice(
                    title = "You're all set",
                    message = when (bought) {
                        Fare.journey -> "Pro is on for this train until it arrives."
                        Fare.season -> "Every Pro feature is on, on every train, for a year."
                        Fare.lifetime -> "Every Pro feature is yours for good."
                    },
                    closes = true,
                )
                Purchases.Outcome.Pending -> notice = Notice(
                    "Waiting for approval",
                    "This purchase needs approval, for example from a family manager or a payment that's still processing. Pro switches on as soon as it goes through.",
                )
                Purchases.Outcome.Cancelled -> Unit
                is Purchases.Outcome.Failed -> notice = Notice("Purchase didn't go through", outcome.message)
            }
        } finally {
            working = false
        }
    }

    fun restore() = scope.launch {
        working = true
        try {
            val (title, message) = purchases.restore()
            // A restored Journey Pass for this train is as good as membership here.
            notice = Notice(title, message, closes = store.hasPro(tripID))
        } finally {
            working = false
        }
    }

    LaunchedEffect(Unit) {
        if (!canPick(fare)) fare = Fare.season
        appeared = true
        if (purchases.products.isEmpty()) launch { purchases.loadProducts() }
        purchases.refresh()
    }

    var checkoutHeight by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current

    Box(Modifier.fillMaxSize()) {
        NightSky(Modifier.fillMaxSize())

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .statusBarsPadding()
                .padding(bottom = with(density) { checkoutHeight.toDp() } + 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                Modifier.widthIn(max = 520.dp).fillMaxWidth().padding(horizontal = 20.dp),
                verticalArrangement = Arrangement.spacedBy(26.dp),
            ) {
                Ticket(passenger = passengerName(store.userName), appeared = appeared, modifier = Modifier.padding(top = 60.dp))

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Ride ahead of\nevery delay.", color = White, fontSize = 36.sp, lineHeight = 40.sp, fontWeight = FontWeight.Bold)
                    Text("Trainy Pro tells you what the station board doesn't, yet.", color = White.copy(alpha = 0.7f), fontSize = 19.sp, lineHeight = 25.sp)
                }

                PerkRoute(appeared)

                if (store.isProMember) {
                    MemberCard(lifetime = purchases.access.lifetime, onManage = { runCatching { uri.openUri(MANAGE_URL) } })
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Choose your fare", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                        for (item in Fare.entries) {
                            FareRow(
                                item = item,
                                price = price(item),
                                picked = item == fare,
                                available = canPick(item),
                                note = note(item),
                                onPick = {
                                    if (fare != item) haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    fare = item
                                },
                            )
                        }
                        if (purchases.productsUnavailable && !purchases.isLoadingProducts) {
                            UnavailableNote(onRetry = { scope.launch { purchases.loadProducts() } })
                        }
                        Text(
                            "Season Ticket is a yearly subscription at ${price(Fare.season)} a year. It renews automatically on Google Play " +
                                "unless you cancel it before the current year ends, and your Google Play payment method is charged for each renewal. " +
                                "You can manage or cancel it in the Play Store, under Payments & subscriptions. Journey Pass and Lifetime are one-time purchases.",
                            color = White.copy(alpha = 0.55f),
                            fontSize = 12.sp,
                            lineHeight = 16.sp,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
            }
        }

        Checkout(
            showsBuy = !store.isProMember,
            label = if (fare == Fare.season) "Get ${fare.title} · ${price(fare)} a year" else "Get ${fare.title} · ${price(fare)}",
            canBuy = canBuy,
            working = working,
            onBuy = { buy() },
            onRestore = { restore() },
            // No browser on the phone (rare, but it throws) leaves the screen as it was.
            onTerms = { runCatching { uri.openUri(TERMS_URL) } },
            onPrivacy = { runCatching { uri.openUri(PRIVACY_URL) } },
            modifier = Modifier.align(Alignment.BottomCenter).onSizeChanged { checkoutHeight = it.height },
        )

        // Keeps scrolled text out from under the status bar and the close button.
        Box(
            Modifier
                .fillMaxWidth()
                .background(Brush.verticalGradient(0f to Night, 0.6f to Night.copy(alpha = 0.85f), 1f to Night.copy(alpha = 0f)))
                .statusBarsPadding()
                .height(64.dp)
        )

        IconButton(
            onClick = onDismiss,
            modifier = Modifier
                .statusBarsPadding()
                .padding(start = 8.dp, top = 4.dp)
                .semantics { contentDescription = "Close" },
        ) {
            Icon(Icons.Rounded.Close, null, tint = White)
        }
    }

    notice?.let { item ->
        AlertDialog(
            onDismissRequest = { notice = null },
            title = { Text(item.title) },
            text = { Text(item.message) },
            confirmButton = {
                TextButton(onClick = {
                    notice = null
                    if (item.closes) onDismiss()
                }) { Text("OK") }
            },
        )
    }
}

private fun passengerName(userName: String): String {
    val name = userName.trim()
    return if (name.isEmpty()) "YOU" else name.uppercase()
}

/** The Activity a Compose context belongs to; Play Billing opens its sheet over it. */
private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

// MARK: The pass

/** A railway ticket: rounded, with a notch on each side where it tears, at [cut] of the height. */
private class TicketShape(private val cut: Float, private val corner: Dp = 22.dp, private val notch: Dp = 12.dp) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val r = with(density) { corner.toPx() }
        val n = with(density) { notch.toPx() }
        val y = size.height * cut
        val ticket = Path().apply { addRoundRect(RoundRect(Rect(Offset.Zero, size), CornerRadius(r))) }
        val notches = Path().apply {
            addOval(Rect(Offset(0f, y), n))
            addOval(Rect(Offset(size.width, y), n))
        }
        return Outline.Generic(Path.combine(PathOperation.Difference, ticket, notches))
    }
}

private const val TICKET_CUT = 0.7f

@Composable
private fun Ticket(passenger: String, appeared: Boolean, modifier: Modifier = Modifier) {
    val shape = remember { TicketShape(TICKET_CUT) }
    val enter by animateFloatAsState(
        if (appeared) 1f else 0f,
        spring(dampingRatio = 0.65f, stiffness = Spring.StiffnessVeryLow),
        label = "ticket",
    )
    // A glint that sweeps across the pass every few seconds.
    val shine by rememberInfiniteTransition(label = "shine").animateFloat(
        initialValue = -0.5f,
        targetValue = 1.5f,
        animationSpec = infiniteRepeatable(tween(2600, delayMillis = 800, easing = FastOutSlowInEasing), RepeatMode.Restart),
        label = "shine-x",
    )
    val ink = TrainyColors.OnYellow
    Box(
        modifier
            .fillMaxWidth()
            .height(204.dp)
            .graphicsLayer {
                alpha = enter.coerceIn(0f, 1f)
                rotationX = 24f * (1f - enter)
                translationY = -40.dp.toPx() * (1f - enter)
                cameraDistance = 12f * density
            }
            .shadow(28.dp, shape, ambientColor = TrainyColors.Yellow, spotColor = TrainyColors.Yellow)
            .clip(shape)
            .background(Brush.linearGradient(listOf(Color(0xFFFFE45C), TrainyColors.Yellow, Color(0xFFF5B800))))
            .drawBehind {
                // The tear line between the notches.
                val y = size.height * TICKET_CUT
                drawLine(
                    ink.copy(alpha = 0.35f), Offset(18.dp.toPx(), y), Offset(size.width - 18.dp.toPx(), y),
                    strokeWidth = 1.5.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx())),
                )
            }
            .drawWithContent {
                drawContent()
                val band = 90.dp.toPx()
                val x = size.width * shine
                rotate(18f, pivot = Offset(x, size.height / 2)) {
                    drawRect(
                        Brush.horizontalGradient(listOf(Color.Transparent, White.copy(alpha = 0.35f), Color.Transparent), startX = x - band / 2, endX = x + band / 2),
                        topLeft = Offset(x - band / 2, -size.height),
                        size = Size(band, size.height * 3),
                    )
                }
            }
            .clearAndSetSemantics { contentDescription = "Trainy Pro pass, valid on every line, for $passenger" },
    ) {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxWidth().height(204.dp * TICKET_CUT).padding(start = 22.dp, end = 22.dp, top = 18.dp, bottom = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("TRAINY", color = ink, fontSize = 14.sp, fontWeight = FontWeight.Black, letterSpacing = 4.sp, modifier = Modifier.weight(1f))
                    Text(
                        "PRO",
                        color = TrainyColors.Yellow,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 2.sp,
                        modifier = Modifier.clip(CircleShape).background(ink).padding(horizontal = 10.dp, vertical = 3.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                Row(verticalAlignment = Alignment.Bottom) {
                    TicketEnd("FROM", "ANY", ink, Alignment.Start)
                    Row(
                        Modifier.weight(1f).padding(bottom = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Dots(ink)
                        Icon(Icons.Rounded.Train, null, tint = ink, modifier = Modifier.size(24.dp))
                        Dots(ink)
                    }
                    TicketEnd("TO", "ALL", ink, Alignment.End)
                }
            }
            Row(
                Modifier.fillMaxWidth().weight(1f).padding(horizontal = 22.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TicketField("CLASS", "Pro", ink, Modifier.weight(1f))
                TicketField("VALID", "Every line", ink, Modifier.weight(1.3f))
                TicketField("PASSENGER", passenger, ink, Modifier.weight(1.5f), Alignment.End)
            }
        }
    }
}

@Composable
private fun Dots(color: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        repeat(3) { Box(Modifier.size(3.dp).clip(CircleShape).background(color.copy(alpha = 0.55f))) }
    }
}

private val ticketLabel = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp)

@Composable
private fun TicketEnd(label: String, value: String, ink: Color, alignment: Alignment.Horizontal) {
    Column(horizontalAlignment = alignment) {
        Text(label, style = ticketLabel, color = ink.copy(alpha = 0.6f))
        Text(value, color = ink, fontSize = 40.sp, lineHeight = 44.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun TicketField(label: String, value: String, ink: Color, modifier: Modifier, alignment: Alignment.Horizontal = Alignment.Start) {
    Column(modifier, horizontalAlignment = alignment) {
        Text(label, style = ticketLabel, color = ink.copy(alpha = 0.6f))
        Text(value, color = ink, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// MARK: Perks, as stops on a route

@Composable
private fun PerkRoute(appeared: Boolean) {
    // The track joining the stops, filled in as the screen opens.
    val filled by animateFloatAsState(
        if (appeared) 1f else 0f,
        tween(1100, delayMillis = 200, easing = FastOutSlowInEasing),
        label = "track",
    )
    Column(
        Modifier.drawBehind {
            val x = 17.dp.toPx()
            val top = 17.dp.toPx()
            val bottom = size.height - 17.dp.toPx()
            val width = 2.dp.toPx()
            drawLine(White.copy(alpha = 0.12f), Offset(x, top), Offset(x, bottom), width)
            drawLine(TrainyColors.Yellow, Offset(x, top), Offset(x, top + (bottom - top) * filled), width)
        },
    ) {
        perks.forEachIndexed { index, perk ->
            // Staggered: each stop waits a little longer than the one before, then springs in.
            var started by remember { mutableStateOf(false) }
            LaunchedEffect(appeared) {
                if (appeared) {
                    kotlinx.coroutines.delay(250L + index * 70L)
                    started = true
                }
            }
            val progress by animateFloatAsState(
                if (started) 1f else 0f,
                spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessLow),
                label = "perk-$index",
            )
            Row(
                Modifier
                    .graphicsLayer {
                        alpha = progress.coerceIn(0f, 1f)
                        translationX = 24.dp.toPx() * (1f - progress)
                    }
                    .semantics(mergeDescendants = true) {}
                    .padding(bottom = if (index == perks.lastIndex) 0.dp else 20.dp),
            ) {
                val first = index == 0
                Box(
                    Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(if (first) TrainyColors.Yellow else Color(0xFF0B1226))
                        .border(2.dp, TrainyColors.Yellow, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(perk.icon, null, tint = if (first) TrainyColors.OnYellow else TrainyColors.Yellow, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.padding(top = 5.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(perk.title, color = White, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text(perk.detail, color = White.copy(alpha = 0.68f), fontSize = 15.sp, lineHeight = 20.sp)
                    if (perk.membersOnly) {
                        Text(
                            "With Season Ticket or Lifetime",
                            color = TrainyColors.Yellow.copy(alpha = 0.85f),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(top = 1.dp),
                        )
                    }
                }
            }
        }
    }
}

// MARK: Fares

private val tabular = TextStyle(fontFeatureSettings = "tnum")

@Composable
private fun FareRow(item: Fare, price: String, picked: Boolean, available: Boolean, note: String?, onPick: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (picked) TrainyColors.Yellow.copy(alpha = 0.12f) else White.copy(alpha = 0.06f))
            .border(if (picked) 2.dp else 1.dp, if (picked) TrainyColors.Yellow else White.copy(alpha = 0.1f), shape)
            .selectable(selected = picked, enabled = available, role = Role.RadioButton, onClick = onPick)
            .alpha(if (available) 1f else 0.55f)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A radio in the pass's colours.
        Box(
            Modifier.size(24.dp).border(2.dp, if (picked) TrainyColors.Yellow else White.copy(alpha = 0.3f), CircleShape).padding(5.dp),
        ) {
            if (picked) Box(Modifier.fillMaxSize().clip(CircleShape).background(TrainyColors.Yellow))
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(item.title, color = White, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                if (item.badge != null) {
                    Text(
                        item.badge,
                        color = TrainyColors.OnYellow,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 0.5.sp,
                        modifier = Modifier.clip(CircleShape).background(TrainyColors.Yellow).padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
            }
            Text(item.detail, color = White.copy(alpha = 0.65f), fontSize = 13.sp, lineHeight = 18.sp)
            if (note != null) {
                Row(Modifier.padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (available) Icons.Rounded.Info else Icons.Rounded.Train, null, tint = TrainyColors.Yellow.copy(alpha = 0.85f), modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(note, color = TrainyColors.Yellow.copy(alpha = 0.85f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Spacer(Modifier.width(6.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(price, style = tabular, color = White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Text(item.per, color = White.copy(alpha = 0.6f), fontSize = 12.sp)
        }
    }
}

@Composable
private fun UnavailableNote(onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(White.copy(alpha = 0.06f)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.WifiOff, null, tint = White, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text("Buying is paused", color = White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
        Text(
            "Google Play didn't return these fares just now, so the usual prices are shown and buying is off. Please try again in a little while.",
            color = White.copy(alpha = 0.65f),
            fontSize = 13.sp,
            lineHeight = 18.sp,
        )
        TextButton(onClick = onRetry, contentPadding = ButtonDefaults.TextButtonWithIconContentPadding) {
            Text("Try again", color = TrainyColors.Yellow, fontWeight = FontWeight.SemiBold)
        }
    }
}

// MARK: Members

/**
 * Shown instead of the fares to a member. Play gives no end date for a
 * subscription (it is listed while active), so a Season Ticket says it renews
 * rather than when the year ends, as iOS does.
 */
@Composable
private fun MemberCard(lifetime: Boolean, onManage: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = TrainyColors.Yellow.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, TrainyColors.Yellow.copy(alpha = 0.5f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Verified, null, tint = TrainyColors.Yellow)
                Spacer(Modifier.width(8.dp))
                Text("You're a Trainy Pro member", color = TrainyColors.Yellow, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
            Text(
                if (lifetime) "Lifetime. Every Pro feature, on every train, for good."
                else "Season Ticket. Every Pro feature, on every train. It renews yearly on Google Play.",
                color = White.copy(alpha = 0.75f),
                fontSize = 15.sp,
            )
            if (!lifetime) {
                TextButton(onClick = onManage, contentPadding = ButtonDefaults.TextButtonWithIconContentPadding) {
                    Text("Manage subscription", color = TrainyColors.Yellow, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

// MARK: Checkout

@Composable
private fun Checkout(
    showsBuy: Boolean,
    label: String,
    canBuy: Boolean,
    working: Boolean,
    onBuy: () -> Unit,
    onRestore: () -> Unit,
    onTerms: () -> Unit,
    onPrivacy: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .fillMaxWidth()
            .background(Brush.verticalGradient(0f to Night.copy(alpha = 0f), 0.35f to Night))
            .navigationBarsPadding()
            .padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (showsBuy) {
            Button(
                onClick = onBuy,
                enabled = canBuy,
                shape = CircleShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = TrainyColors.Yellow,
                    contentColor = TrainyColors.OnYellow,
                    disabledContainerColor = TrainyColors.Yellow,
                    disabledContentColor = TrainyColors.OnYellow,
                ),
                modifier = Modifier
                    .widthIn(max = 520.dp)
                    .fillMaxWidth()
                    .height(56.dp)
                    .alpha(if (canBuy || working) 1f else 0.5f),
            ) {
                if (working) {
                    CircularProgressIndicator(color = TrainyColors.OnYellow, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                } else {
                    Icon(Icons.Rounded.WorkspacePremium, null, modifier = Modifier.size(20.dp))
                }
                Spacer(Modifier.width(8.dp))
                AnimatedContent(label, transitionSpec = { fadeIn(tween(180)) togetherWith fadeOut(tween(120)) }, label = "buy-label") { text ->
                    Text(text, style = tabular, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Spacer(Modifier.height(6.dp))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            FooterLink("Restore", enabled = !working, onClick = onRestore)
            Dot()
            FooterLink("Terms of Use", onClick = onTerms)
            Dot()
            FooterLink("Privacy Policy", onClick = onPrivacy)
        }
    }
}

@Composable
private fun FooterLink(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled, contentPadding = ButtonDefaults.TextButtonWithIconContentPadding) {
        Text(text, color = White.copy(alpha = if (enabled) 0.7f else 0.35f), fontSize = 13.sp)
    }
}

@Composable
private fun Dot() = Text("·", color = White.copy(alpha = 0.6f), fontSize = 13.sp)

// MARK: Night sky

/**
 * The dark sky behind Pro: a signal-yellow glow above, a cool blue one below,
 * and a few stars at fixed places, so they don't jump when it redraws.
 */
@Composable
fun NightSky(modifier: Modifier = Modifier) {
    Canvas(modifier) {
        drawRect(Brush.verticalGradient(listOf(Color(0xFF0B1530), Color(0xFF070B18), Night)))
        drawRect(
            Brush.radialGradient(
                listOf(TrainyColors.Yellow.copy(alpha = 0.28f), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.05f),
                radius = 360.dp.toPx(),
            )
        )
        drawRect(
            Brush.radialGradient(
                listOf(Color(0x522B5BD7), Color.Transparent),
                center = Offset(size.width * 0.1f, size.height * 0.75f),
                radius = 420.dp.toPx(),
            )
        )
        for (i in 0 until 70) {
            val x = ((i * 7919) % 1000) / 1000f * size.width
            val y = ((i * 104_729) % 1000) / 1000f * size.height * 0.7f
            val d = (if (i % 9 == 0) 2.2f else 1.3f).dp.toPx()
            val alpha = 0.15f + ((i * 31) % 50) / 100f
            drawCircle(White.copy(alpha = alpha), radius = d / 2, center = Offset(x + d / 2, y + d / 2))
        }
    }
}

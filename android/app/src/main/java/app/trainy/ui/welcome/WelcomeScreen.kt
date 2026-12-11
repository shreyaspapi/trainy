package app.trainy.ui.welcome

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.store.LocalAppStore
import app.trainy.ui.account.SignInWithAppleButton
import app.trainy.ui.components.IndiaOutline
import app.trainy.ui.theme.TrainyColors
import kotlin.random.Random

/**
 * Shown once, on the first launch (Figma 13 and 54; iOS `WelcomeView`):
 * India on the night sky with the Mumbai–Delhi line, a name for friends to
 * see, an optional Sign in with Apple, and Continue (Done once signed in).
 * Drawn above the map, which it hides and blocks.
 */
@Composable
fun WelcomeScreen(onDone: () -> Unit) {
    val store = LocalAppStore.current
    val focus = LocalFocusManager.current
    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Color(0xFF0E1320), Color(0xFF0A0D14))))
            // Nothing under the welcome screen may be touched.
            .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } },
    ) {
        Stars(Modifier.fillMaxSize())
        BoxWithConstraints(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.systemBars).imePadding()) {
            // The picture takes what the words leave, between 150 and 330dp.
            val mapHeight = (maxHeight - 470.dp).coerceIn(150.dp, 330.dp)
            Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                Column(
                    Modifier
                        .weight(1f)
                        .widthIn(max = 500.dp)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 24.dp),
                ) {
                    WelcomeMap(Modifier.fillMaxWidth().height(mapHeight))
                    Spacer(Modifier.height(12.dp))
                    Text(
                        "WELCOME ABOARD",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 1.6.sp,
                        color = TrainyColors.Yellow,
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        "Welcome to Trainy",
                        style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.semantics { heading() },
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        "Follow your trains live, share them with friends and keep every journey in your Passport.",
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(24.dp))
                    OutlinedTextField(
                        value = store.userName,
                        onValueChange = { store.userName = it },
                        label = { Text("Your first name") },
                        placeholder = { Text("Name") },
                        leadingIcon = { Icon(Icons.Outlined.Person, null) },
                        supportingText = { Text("Friends see this when you share your trains.") },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            unfocusedContainerColor = Color.White.copy(alpha = 0.04f),
                            focusedContainerColor = Color.White.copy(alpha = 0.04f),
                            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                        ),
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(16.dp))
                    AnimatedContent(
                        targetState = store.isSignedIn,
                        transitionSpec = { (fadeIn() + scaleIn(initialScale = 0.97f)) togetherWith fadeOut() },
                        label = "sign-in",
                    ) { signedIn ->
                        if (signedIn) SignedInCard() else SignInPart()
                    }
                    Spacer(Modifier.height(16.dp))
                }
                Button(
                    onClick = onDone,
                    modifier = Modifier
                        .widthIn(max = 500.dp)
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 12.dp)
                        .height(56.dp),
                ) {
                    Text(if (store.isSignedIn) "Done" else "Continue", style = MaterialTheme.typography.titleMedium)
                    if (!store.isSignedIn) {
                        Spacer(Modifier.width(8.dp))
                        Icon(Icons.AutoMirrored.Rounded.ArrowForward, null, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}

/** Signed out: the Apple button and what signing in is for. */
@Composable
private fun SignInPart() {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SignInWithAppleButton(onSignedIn = {})
        Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.Top) {
            Icon(Icons.Rounded.Lock, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp).size(14.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                "Optional. Keeps your trains, friends and Passport when you change phones. Trainy gets no email, only an ID from Apple.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** Signed in (Figma 54): a green-edged card saying the backup is on. */
@Composable
private fun SignedInCard() {
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(TrainyColors.OnTime.copy(alpha = 0.06f))
            .border(1.dp, TrainyColors.OnTime.copy(alpha = 0.35f), shape)
            .padding(horizontal = 14.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(TrainyColors.OnTime), contentAlignment = Alignment.Center) {
            Icon(Icons.Rounded.Check, null, tint = Color(0xFF00391A), modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(14.dp))
        Column {
            Text("Signed in with Apple", style = MaterialTheme.typography.titleMedium)
            Text("Your trains, friends and Passport are backed up.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

// MARK: The picture (iOS WelcomeMap)

private val RouteGlow = Color(0xFF5B9BFF)
private val RouteCore = Color(0xFFDCE9FF)
private val Ink = Color(0xFF05080F)

/**
 * India in outline on the night sky with a warm glow, the Mumbai to Delhi
 * line and a pulsing yellow train pin on it, drawn from the Figma paths in
 * [IndiaOutline] and scaled to fit.
 */
@Composable
private fun WelcomeMap(modifier: Modifier) {
    val pulse by rememberInfiniteTransition(label = "pin").animateFloat(
        0f, 1f, infiniteRepeatable(tween(1_800, easing = LinearOutSlowInEasing), RepeatMode.Restart), label = "pulse",
    )
    val train = rememberVectorPainter(Icons.Rounded.Train)
    val text = rememberTextMeasurer()
    Canvas(modifier) {
        val fit = IndiaOutline.fit(size)
        val s = fit.scale
        fun rect(r: Rect) = Rect(fit.apply(r.topLeft), Size(r.width * s, r.height * s))

        // Warm glow behind the land.
        drawCircle(
            Brush.radialGradient(listOf(TrainyColors.Yellow.copy(alpha = 0.16f), Color.Transparent), center = center, radius = 150 * s),
            radius = 150 * s,
        )

        withTransform({
            translate(fit.offset.x, fit.offset.y)
            scale(s, s, pivot = Offset.Zero)
        }) {
            // Soft lighter patches: Thar, central India, the northeast, the Western Ghats.
            for (tone in IndiaOutline.tones) {
                drawOval(
                    Brush.radialGradient(
                        listOf(Color.White.copy(alpha = 0.05f), Color.Transparent),
                        center = tone.center,
                        radius = maxOf(tone.width, tone.height) / 2,
                    ),
                    topLeft = tone.topLeft,
                    size = tone.size,
                )
            }
            for (land in listOf(IndiaOutline.indiaPath, IndiaOutline.lankaPath)) {
                drawPath(land, Color.White.copy(alpha = 0.08f))
                drawPath(land, Color.White.copy(alpha = 0.28f), style = Stroke(width = 0.65f))
            }
            drawPath(IndiaOutline.routePath, RouteGlow.copy(alpha = 0.4f), style = Stroke(5.5f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            drawPath(IndiaOutline.routePath, RouteCore, style = Stroke(1.6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            // The two ends of the line: Mumbai and Delhi (Figma 13).
            for (end in listOf(Offset(33.4f, 129.2f), Offset(61f, 63.8f))) {
                drawCircle(RouteCore, radius = 2.6f, center = end)
                drawCircle(RouteGlow, radius = 2.6f, center = end, style = Stroke(1f))
            }
        }

        label(text, "Delhi", rect(IndiaOutline.delhiLabel).topLeft, s)
        label(text, "Mumbai", rect(IndiaOutline.mumbaiLabel).topLeft, s)

        // The train pin: an expanding pulse, a halo, the yellow disc and the train.
        val pin = rect(IndiaOutline.marker)
        val r = pin.width / 2
        drawCircle(TrainyColors.Yellow.copy(alpha = 0.35f * (1 - pulse)), radius = r * (1 + 0.9f * pulse), center = pin.center)
        drawCircle(TrainyColors.Yellow.copy(alpha = 0.28f), radius = r, center = pin.center)
        val disc = r - 5.85f * s
        drawCircle(TrainyColors.Yellow, radius = disc, center = pin.center)
        drawCircle(Ink, radius = disc, center = pin.center, style = Stroke(1.3f * s))
        val glyph = disc * 1.15f
        translate(pin.center.x - glyph / 2, pin.center.y - glyph / 2) {
            with(train) { draw(Size(glyph, glyph), colorFilter = ColorFilter.tint(Ink)) }
        }
    }
}

private fun DrawScope.label(measurer: androidx.compose.ui.text.TextMeasurer, text: String, at: Offset, scale: Float) {
    drawText(
        measurer,
        text,
        topLeft = at,
        style = TextStyle(color = Color.White, fontSize = (7.8f * scale).toSp(), fontWeight = FontWeight.SemiBold),
    )
}

/** A sprinkle of faint stars on the night sky (the same every launch). */
@Composable
private fun Stars(modifier: Modifier) {
    val stars = remember {
        val random = Random(7)
        List(36) { Triple(random.nextFloat(), random.nextFloat() * 0.45f, 0.6f + random.nextFloat() * 1.1f) }
    }
    Canvas(modifier) {
        for ((x, y, r) in stars) {
            drawCircle(Color.White.copy(alpha = 0.3f), radius = r * density, center = Offset(x * size.width, y * size.height))
        }
    }
}

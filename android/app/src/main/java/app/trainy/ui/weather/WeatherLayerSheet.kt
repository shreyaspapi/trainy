package app.trainy.ui.weather

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Thunderstorm
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import app.trainy.core.RouteWeather
import app.trainy.core.Trip
import app.trainy.store.LocalAppStore
import app.trainy.ui.components.IndiaOutline
import app.trainy.ui.components.ProTag
import app.trainy.ui.components.SheetHeader
import app.trainy.ui.components.TrainyCard
import app.trainy.ui.components.TrainySheet
import app.trainy.ui.pro.TrainyProScreen
import app.trainy.ui.theme.TrainyColors
import java.time.Instant

/**
 * Map controls › Weather on the map (Figma 29): rain and storms along the
 * route, part of Trainy Pro. Port of the iOS `WeatherLayerSheet`.
 *
 * Picking a layer as a non-member opens Trainy Pro instead. The choice is
 * kept by [WeatherMapCenter.layer]; the root screen reloads the map from it.
 *
 * @param trip The train the layer follows, for its name and any storm warning.
 */
@Composable
fun WeatherLayerSheet(trip: Trip?, onDismiss: () -> Unit) {
    val store = LocalAppStore.current
    val center = WeatherMapCenter
    val haptics = LocalHapticFeedback.current
    var showPro by rememberSaveable { mutableStateOf(false) }
    val layer = center.layer

    fun choose(option: WeatherLayer) {
        if (option != WeatherLayer.none && !store.isProMember) {
            showPro = true
            return
        }
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        center.layer = option
    }

    TrainySheet(onDismiss = onDismiss) { close ->
        SheetHeader(
            title = "Weather on the map",
            subtitle = "See rain along your route. It refreshes on its own and works on every map style.",
            onClose = close,
        )

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!store.isProMember) {
                ProBanner("Rain along your route, and a warning when a storm may slow your train") { showPro = true }
            }

            val warning = RouteWeather.warning(center.readings, now = Instant.now())
            if (warning != null && layer != WeatherLayer.none) {
                TrainyCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Thunderstorm, null, tint = TrainyColors.Late)
                        Spacer(Modifier.width(8.dp))
                        Text("Storm on the way", style = MaterialTheme.typography.titleMedium, color = TrainyColors.Late)
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(warning, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.clip(RoundedCornerShape(20.dp))) {
                for (option in WeatherLayer.entries) {
                    LayerRow(
                        option = option,
                        selected = layer == option && (option == WeatherLayer.none || store.isProMember),
                        locked = option != WeatherLayer.none && !store.isProMember,
                        onClick = { choose(option) },
                    )
                }
            }

            val footnote = when {
                trip != null && layer != WeatherLayer.none ->
                    "Showing ${trip.number} ${trip.name}, ${trip.fromCode} to ${trip.toCode}. Open another train to see its route."
                trip == null -> "Add a train to My Trains to see the weather along its route."
                else -> null
            }
            if (footnote != null) {
                Text(footnote, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp))
            }

            WeatherAttribution(Modifier.padding(horizontal = 4.dp))
        }
    }

    if (showPro) TrainyProScreen(tripID = null, onDismiss = { showPro = false })
}

/** The yellow-edged Pro note at the top of the sheet (Figma 29). */
@Composable
private fun ProBanner(text: String, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = TrainyColors.Yellow.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, TrainyColors.Yellow.copy(alpha = 0.6f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            ProTag()
            Spacer(Modifier.width(12.dp))
            Text(text, style = MaterialTheme.typography.bodyMedium, color = TrainyColors.Yellow, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = TrainyColors.Yellow)
        }
    }
}

/** Android titles are in sentence case (M3); the Swift ones are title case. */
private val WeatherLayer.label: String
    get() = when (this) {
        WeatherLayer.now -> "Rain now"
        WeatherLayer.forecast -> "When you pass"
        WeatherLayer.none -> "None"
    }

@Composable
private fun LayerRow(option: WeatherLayer, selected: Boolean, locked: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LayerThumbnail(option)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(option.label, style = MaterialTheme.typography.titleMedium)
            if (option.detail.isNotEmpty()) {
                Text(option.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.width(8.dp))
        if (locked) {
            Icon(Icons.Rounded.Lock, contentDescription = "Trainy Pro", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(12.dp))
        } else {
            // The row is the click target; the radio only shows the state.
            RadioButton(selected = selected, onClick = null, modifier = Modifier.padding(12.dp))
        }
    }
}

/** A tiny India map with the layer's rain blobs, as in Figma 29. */
@Composable
private fun LayerThumbnail(option: WeatherLayer) {
    val blobs: List<Triple<Offset, Float, Color>> = when (option) {
        // Positions in the outline's 195 x 221 canvas, radius in the same units.
        WeatherLayer.now -> listOf(
            Triple(Offset(70f, 90f), 46f, Color(0xFF4ADE80)),
            Triple(Offset(92f, 98f), 22f, Color(0xFFFFA94D)),
            Triple(Offset(96f, 100f), 10f, Color(0xFFFF6B6B)),
        )
        WeatherLayer.forecast -> listOf(
            Triple(Offset(78f, 90f), 70f, Color(0xFF4ADE80)),
            Triple(Offset(108f, 120f), 40f, Color(0xFFFFD60A)),
            Triple(Offset(110f, 122f), 16f, Color(0xFFFFA94D)),
        )
        WeatherLayer.none -> emptyList()
    }
    val land = TrainyColors.MapLand
    Canvas(
        Modifier
            .size(64.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(TrainyColors.MapWater)
    ) {
        // Zoomed in a little on the mainland, so the shape reads at this size.
        val zoom = size.width / IndiaOutline.size.width * 1.5f
        translate(left = -IndiaOutline.size.width * zoom * 0.12f, top = -IndiaOutline.size.height * zoom * 0.08f) {
            scale(zoom, pivot = Offset.Zero) {
                drawPath(IndiaOutline.indiaPath, land)
                for ((center, radius, color) in blobs) {
                    drawCircle(Brush.radialGradient(listOf(color.copy(alpha = 0.85f), color.copy(alpha = 0f)), center, radius), radius, center)
                }
            }
        }
    }
}

package app.trainy.ui.map

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ViewInAr
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Thunderstorm
import androidx.compose.material.icons.rounded.Train
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.LocationSearching
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.trainy.core.Coordinate
import app.trainy.core.tr
import app.trainy.ui.theme.TrainyColors
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.JointType
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import com.google.android.gms.maps.model.MapStyleOptions
import com.google.android.gms.maps.model.RoundCap
import com.google.maps.android.compose.Circle
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapProperties
import com.google.maps.android.compose.MapType
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.MarkerComposable
import com.google.maps.android.compose.Polyline
import com.google.maps.android.compose.rememberCameraPositionState
import com.google.maps.android.compose.rememberMarkerState
import kotlinx.coroutines.launch

fun Coordinate.latLng() = LatLng(latitude, longitude)

/** A rectangle of the map to show, like MapKit's region: centre plus spans in degrees. */
data class MapRegion(val center: Coordinate, val latitudeDelta: Double, val longitudeDelta: Double) {
    val bounds: LatLngBounds
        get() = LatLngBounds(
            LatLng(center.latitude - latitudeDelta / 2, center.longitude - longitudeDelta / 2),
            LatLng(center.latitude + latitudeDelta / 2, center.longitude + longitudeDelta / 2),
        )
}

object MapRegions {
    val india = MapRegion(Coordinate(latitude = 21.5, longitude = 80.0), 30.0, 30.0)

    /** A region that shows all the points with some room around them. */
    fun fitting(points: List<Coordinate>, scale: Double = 1.6): MapRegion {
        if (points.isEmpty()) return india
        val minLat = points.minOf { it.latitude }
        val maxLat = points.maxOf { it.latitude }
        val minLon = points.minOf { it.longitude }
        val maxLon = points.maxOf { it.longitude }
        return MapRegion(
            Coordinate(latitude = (minLat + maxLat) / 2, longitude = (minLon + maxLon) / 2),
            maxOf(2.0, (maxLat - minLat) * scale),
            maxOf(2.0, (maxLon - minLon) * scale),
        )
    }
}

data class RouteLine(
    val id: String,
    val points: List<Coordinate>,
    val highlighted: Boolean = true,
    val dashed: Boolean = false,
    /** Pushed into the background while another route is selected. */
    val dimmed: Boolean = false,
) {
    val color: Color
        get() = when {
            dimmed -> Color.White.copy(alpha = 0.22f)
            highlighted -> TrainyColors.RouteBright
            else -> Color.White.copy(alpha = 0.55f)
        }
}

data class MapPin(val id: String, val title: String, val coordinate: Coordinate, val kind: Kind) {
    sealed interface Kind {
        data object Stop : Kind
        data object Train : Kind
        data class Friend(val initials: String, val color: Color) : Kind
        /** A station on the Stations map, coloured by how it's running. */
        data class Station(val name: String, val color: Color) : Kind
    }

    val isMoving get() = kind is Kind.Train || kind is Kind.Friend
}

/**
 * A weather reading on the map draws a soft
 * circle in [color] when it rains ([level] > 0) and a small label with the
 * conditions' [icon]; a [stormy] one is drawn orange.
 */
data class MapWeatherSpot(
    val id: String,
    val name: String,
    val coordinate: Coordinate,
    val label: String,
    val level: Int,
    val color: Color,
    val icon: androidx.compose.ui.graphics.vector.ImageVector? = null,
    val stormy: Boolean = false,
)

/** What the one shared map shows. When [focusID] changes the camera glides to [region]. */
data class MapScene(
    val routes: List<RouteLine>,
    val pins: List<MapPin>,
    val region: MapRegion,
    val focusID: String,
    val showsControls: Boolean = true,
)

/** The look of the map, chosen from the layers button and remembered. */
enum class MapLook {
    satellite, hybrid, standard;

    val title: String
        get() = when (this) {
            satellite -> tr("Satellite")
            hybrid -> tr("Satellite with labels")
            standard -> tr("Standard")
        }
}

private fun loadLook(context: Context): MapLook =
    runCatching { MapLook.valueOf(context.getSharedPreferences("map", Context.MODE_PRIVATE).getString("look", null) ?: "satellite") }.getOrDefault(MapLook.satellite)

private fun saveLook(context: Context, look: MapLook) =
    context.getSharedPreferences("map", Context.MODE_PRIVATE).edit().putString("look", look.name).apply()

/**
 * The map with train routes drawn on top, in the spirit of a flight tracker.
 * Google Maps SDK (free for mobile apps); the standard look uses a dark JSON
 * style with the Figma land and water colours.
 *
 * It fills the screen under the status bar; the floating controls sit at the
 * top right below the search bar. [contentPadding] keeps routes framed in the
 * part of the map the panels leave visible.
 */
@Composable
fun TrainMap(
    scene: MapScene,
    contentPadding: PaddingValues,
    controlsTop: Dp,
    modifier: Modifier = Modifier,
    showsUser: Boolean = false,
    weather: List<MapWeatherSpot> = emptyList(),
    onWeather: (() -> Unit)? = null,
    onStations: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    var look by remember { mutableStateOf(loadLook(context)) }
    var following by rememberSaveable { mutableStateOf(false) }
    var tilted by rememberSaveable { mutableStateOf(false) }
    val camera = rememberCameraPositionState {
        position = CameraPosition.fromLatLngZoom(scene.region.center.latLng(), 4.2f)
    }
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    var mapLoaded by remember { mutableStateOf(false) }

    fun move(region: MapRegion, animate: Boolean = true) {
        if (!mapLoaded) return
        scope.launch {
            val update = CameraUpdateFactory.newLatLngBounds(region.bounds, with(density) { 8.dp.roundToPx() })
            runCatching { if (animate) camera.animate(update, 1200) else camera.move(update) }
        }
    }

    // Glide to the new region whenever the scene's focus changes. The focus last framed is
    // saved, so a rotation (which loads the map again) keeps where the camera was.
    var framedFocus by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(scene.focusID, mapLoaded) {
        if (!mapLoaded || framedFocus == scene.focusID) return@LaunchedEffect
        framedFocus = scene.focusID
        following = false
        tilted = false
        move(scene.region, animate = true)
    }
    // Once the map is moved by hand it no longer follows the train.
    LaunchedEffect(camera) {
        snapshotFlow { camera.isMoving to camera.cameraMoveStartedReason }.collect { (moving, reason) ->
            if (moving && reason == com.google.maps.android.compose.CameraMoveStartedReason.GESTURE) following = false
        }
    }

    val style = remember { MapStyleOptions(DARK_STYLE) }
    Box(modifier.fillMaxSize()) {
        GoogleMap(
            modifier = Modifier.fillMaxSize(),
            cameraPositionState = camera,
            contentPadding = contentPadding,
            properties = MapProperties(
                mapType = when (look) {
                    MapLook.satellite -> MapType.SATELLITE
                    MapLook.hybrid -> MapType.HYBRID
                    MapLook.standard -> MapType.NORMAL
                },
                mapStyleOptions = if (look == MapLook.standard) style else null,
                isMyLocationEnabled = showsUser,
                isBuildingEnabled = true,
            ),
            uiSettings = MapUiSettings(
                compassEnabled = false,
                myLocationButtonEnabled = false,
                zoomControlsEnabled = false,
                mapToolbarEnabled = false,
                indoorLevelPickerEnabled = false,
                tiltGesturesEnabled = true,
            ),
            onMapLoaded = { mapLoaded = true },
            // Dark water colour until the tiles arrive (and when there is no network or API key).
            googleMapOptionsFactory = { com.google.android.gms.maps.GoogleMapOptions().backgroundColor(TrainyColors.MapWater.toArgb()) },
        ) {
            for (route in scene.routes) {
                if (route.points.size < 2) continue
                Polyline(
                    points = route.points.map { it.latLng() },
                    color = route.color,
                    width = with(density) { (if (route.highlighted && !route.dimmed) 3.5.dp else 2.dp).toPx() },
                    pattern = if (route.dashed) listOf(Dash(with(density) { 2.dp.toPx() }), Gap(with(density) { 7.dp.toPx() })) else null,
                    startCap = RoundCap(),
                    endCap = RoundCap(),
                    jointType = JointType.ROUND,
                    zIndex = if (route.dimmed) 0f else if (route.highlighted) 2f else 1f,
                )
            }
            for (spot in weather) key("w-" + spot.id) {
                if (spot.level > 0) {
                    Circle(
                        center = spot.coordinate.latLng(),
                        radius = 22_000.0 + spot.level * 8_000.0,
                        fillColor = spot.color.copy(alpha = 0.35f),
                        strokeWidth = 0f,
                    )
                }
                MarkerComposable(spot.id, spot.label, spot.icon ?: "", spot.stormy, state = rememberMarkerState(key = "w-${spot.id}", position = spot.coordinate.latLng()), anchor = androidx.compose.ui.geometry.Offset(0.5f, 1f)) {
                    WeatherLabel(spot)
                }
            }
            for (pin in scene.pins) key(pin.id) {
                val state = rememberMarkerState(key = pin.id, position = pin.coordinate.latLng())
                LaunchedEffect(pin.coordinate) { state.position = pin.coordinate.latLng() }
                MarkerComposable(
                    pin.id, pin.kind, pin.title,
                    state = state,
                    title = pin.title.ifEmpty { null },
                    anchor = if (pin.kind is MapPin.Kind.Station || (pin.kind is MapPin.Kind.Stop && pin.title.isNotEmpty())) androidx.compose.ui.geometry.Offset(0.06f, 0.5f) else androidx.compose.ui.geometry.Offset(0.5f, 0.5f),
                    zIndex = if (pin.isMoving) 5f else 3f,
                ) {
                    PinView(pin)
                }
            }
        }

        if (scene.showsControls) {
            MapControls(
                // 4dp less than the circles' edge: their touch targets reach that far.
                modifier = Modifier.align(Alignment.TopEnd).padding(top = (controlsTop - 4.dp).coerceAtLeast(0.dp), end = 8.dp),
                look = look,
                onLook = { look = it; saveLook(context, it) },
                tilted = tilted,
                following = following,
                weatherOn = weather.isNotEmpty(),
                onWeather = onWeather,
                onStations = onStations,
                onTilt = {
                    val target = scene.pins.firstOrNull { it.isMoving } ?: scene.pins.firstOrNull()
                    if (tilted) {
                        tilted = false; following = false; move(scene.region)
                    } else {
                        tilted = true; following = false
                        val center = target?.coordinate?.latLng() ?: camera.position.target
                        scope.launch {
                            runCatching {
                                camera.animate(CameraUpdateFactory.newCameraPosition(CameraPosition(center, maxOf(camera.position.zoom, 9f), 60f, 0f)), 1200)
                            }
                        }
                    }
                },
                onLocate = {
                    val target = scene.pins.firstOrNull { it.isMoving } ?: scene.pins.firstOrNull()
                    if (!following && target != null) {
                        following = true; tilted = false
                        scope.launch { runCatching { camera.animate(CameraUpdateFactory.newLatLngZoom(target.coordinate.latLng(), 8.5f), 1200) } }
                    } else {
                        following = false; tilted = false; move(scene.region)
                    }
                },
            )
        }
    }
}

@Composable
private fun MapControls(
    modifier: Modifier,
    look: MapLook,
    onLook: (MapLook) -> Unit,
    tilted: Boolean,
    following: Boolean,
    weatherOn: Boolean,
    onWeather: (() -> Unit)?,
    onStations: (() -> Unit)?,
    onTilt: () -> Unit,
    onLocate: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    // Each button's touch target is 4dp bigger than its circle all round, so 2dp here looks like 10dp.
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp), horizontalAlignment = Alignment.End) {
        Box {
            ControlButton(Icons.Rounded.Layers, tr("Map type"), tint = if (weatherOn) TrainyColors.AccentBlue else Color.White) { menu = true }
            DropdownMenu(
                expanded = menu,
                onDismissRequest = { menu = false },
                shape = MaterialTheme.shapes.large,
                containerColor = MaterialTheme.colorScheme.surfaceContainer,
            ) {
                Text(
                    tr("MAP TYPE"),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 16.dp, top = 8.dp, bottom = 8.dp),
                )
                for (option in MapLook.entries) {
                    val selected = option == look
                    DropdownMenuItem(
                        text = { Text(option.title) },
                        leadingIcon = {
                            Icon(
                                when {
                                    selected -> Icons.Rounded.Check
                                    option == MapLook.standard -> Icons.Rounded.Map
                                    else -> Icons.Rounded.Public
                                },
                                null,
                            )
                        },
                        onClick = { onLook(option); menu = false },
                        modifier = Modifier
                            .padding(horizontal = 4.dp)
                            .clip(MaterialTheme.shapes.medium)
                            .background(if (selected) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent),
                    )
                }
                if (onWeather != null) {
                    HorizontalDivider(Modifier.padding(vertical = 4.dp))
                    DropdownMenuItem(
                        text = { Text(tr("Weather on the map")) },
                        leadingIcon = { Icon(Icons.Rounded.Thunderstorm, null) },
                        trailingIcon = { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null) },
                        onClick = { menu = false; onWeather() },
                    )
                }
            }
        }
        if (onStations != null) ControlButton(Icons.Rounded.AccountBalance, tr("Stations"), onClick = onStations)
        ControlButton(if (tilted) null else Icons.Rounded.ViewInAr, if (tilted) tr("Switch to flat map") else tr("Switch to tilted map"), text = if (tilted) "2D" else null, onClick = onTilt)
        ControlButton(
            if (following) Icons.Rounded.MyLocation else Icons.Rounded.LocationSearching,
            if (following) tr("Show the whole route") else tr("Zoom to the train"),
            tint = if (following) TrainyColors.AccentBlue else Color.White,
            onClick = onLocate,
        )
    }
}

@Composable
private fun ControlButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector?,
    description: String,
    tint: Color = Color.White,
    text: String? = null,
    onClick: () -> Unit,
) {
    // A 40dp circle in a 48dp touch target (Surface's minimum interactive size).
    androidx.compose.material3.Surface(
        onClick = onClick,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0.92f),
        modifier = Modifier.semantics { contentDescription = description },
    ) {
        Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
            if (text != null) Text(text, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = tint)
            else if (icon != null) Icon(icon, null, tint = tint, modifier = Modifier.size(22.dp))
        }
    }
}

/** How a pin looks on the map. */
@Composable
fun PinView(pin: MapPin) {
    when (val kind = pin.kind) {
        MapPin.Kind.Stop -> Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(11.dp).clip(CircleShape).background(Color.White).padding(2.dp).clip(CircleShape).background(TrainyColors.StopDot))
            if (pin.title.isNotEmpty()) {
                Spacer(Modifier.width(4.dp))
                Text(pin.title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
        }
        MapPin.Kind.Train -> Box(
            Modifier.size(54.dp).clip(CircleShape).background(TrainyColors.Yellow.copy(alpha = 0.28f)),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(30.dp).shadow(3.dp, CircleShape).clip(CircleShape).background(TrainyColors.Yellow).border(2.dp, TrainyColors.OnYellow, CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Rounded.Train, null, tint = TrainyColors.OnYellow, modifier = Modifier.size(17.dp)) }
        }
        is MapPin.Kind.Friend -> Box(
            Modifier.size(34.dp).shadow(3.dp, CircleShape).clip(CircleShape).background(Color.White).padding(2.dp).clip(CircleShape).background(kind.color),
            contentAlignment = Alignment.Center,
        ) { Text(kind.initials, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center) }
        is MapPin.Kind.Station -> Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(12.dp).clip(CircleShape).background(Color.White).padding(2.dp).clip(CircleShape).background(kind.color))
            if (kind.name.isNotEmpty()) {
                Spacer(Modifier.width(4.dp))
                Text(kind.name, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun WeatherLabel(spot: MapWeatherSpot) {
    Row(
        Modifier.clip(MaterialTheme.shapes.small)
            .background(if (spot.stormy) TrainyColors.Late.copy(alpha = 0.9f) else Color(0xE6111319))
            .padding(horizontal = 6.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (spot.icon != null) {
            Icon(spot.icon, null, tint = Color.White, modifier = Modifier.size(13.dp))
            Spacer(Modifier.width(3.dp))
        }
        Text(spot.label, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** Dark map in the Figma colours (Trainy/Map Land, Trainy/Map Water), without clutter. */
private val DARK_STYLE = """
[
  {"elementType":"geometry","stylers":[{"color":"#${hex(TrainyColors.MapLand)}"}]},
  {"elementType":"labels.text.fill","stylers":[{"color":"#c2c6d3"}]},
  {"elementType":"labels.text.stroke","stylers":[{"color":"#111319"}]},
  {"featureType":"administrative","elementType":"geometry.stroke","stylers":[{"color":"#5b6658"},{"weight":0.6}]},
  {"featureType":"administrative.country","elementType":"geometry.stroke","stylers":[{"color":"#8c919d"},{"weight":0.8}]},
  {"featureType":"administrative.land_parcel","stylers":[{"visibility":"off"}]},
  {"featureType":"administrative.neighborhood","stylers":[{"visibility":"off"}]},
  {"featureType":"poi","stylers":[{"visibility":"off"}]},
  {"featureType":"road","elementType":"geometry","stylers":[{"color":"#4a5646"}]},
  {"featureType":"road","elementType":"labels","stylers":[{"visibility":"off"}]},
  {"featureType":"road.highway","elementType":"geometry","stylers":[{"color":"#56634f"}]},
  {"featureType":"transit.line","elementType":"geometry","stylers":[{"color":"#6b7680"},{"weight":0.6}]},
  {"featureType":"transit.station","stylers":[{"visibility":"off"}]},
  {"featureType":"water","elementType":"geometry","stylers":[{"color":"#${hex(TrainyColors.MapWater)}"}]},
  {"featureType":"water","elementType":"labels.text.fill","stylers":[{"color":"#7f95c4"}]}
]
""".trimIndent()

private fun hex(c: Color) = "%06x".format(c.toArgb() and 0xFFFFFF)

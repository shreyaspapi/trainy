package app.trainy.ui.map

import androidx.compose.ui.graphics.Color
import app.trainy.core.FriendTrip
import app.trainy.core.PastTrip
import app.trainy.core.Trip

/** Every stop of this train as a map pin; only the two ends are named. */
val Trip.stopPins: List<MapPin>
    get() = stops.mapIndexedNotNull { index, stop ->
        // Stops the server has no coordinates for are left off the map.
        if (stop.coordinate.latitude == 0.0 && stop.coordinate.longitude == 0.0) null
        else MapPin(
            id = "stop-${stop.code}",
            title = if (index == 0 || index == stops.lastIndex) stop.name else "",
            coordinate = stop.coordinate,
            kind = MapPin.Kind.Stop,
        )
    }

/** A friend's colour (stored as 0xRRGGBB). */
fun FriendTrip.color(): Color = Color(0xFF000000 or colorHex.toLong())

/**
 * What the one shared map shows. Every tab describes its own scene; the map
 * stays on screen when the tab changes and glides from one scene to the next.
 * Port of the iOS `MapScenes`.
 */
object MapScenes {
    /**
     * Every route stays on the map with the same identity, so picking a train
     * only restyles the lines and moves the camera. The picked route is
     * bright, the others fade back.
     */
    fun trains(trips: List<Trip>, selected: Trip?): MapScene {
        val routes = trips.reversed().map { trip ->
            RouteLine(
                id = trip.id,
                points = trip.route,
                highlighted = if (selected == null) trip.isLive else trip.liveIndex == null,
                dimmed = selected != null && selected.id != trip.id,
            )
        }.toMutableList()
        // For a running train, the part already covered is drawn bright on top.
        if (selected != null && selected.coveredRoute.isNotEmpty()) {
            routes += RouteLine(id = "covered-${selected.id}", points = selected.coveredRoute)
        }

        val pins = mutableListOf<MapPin>()
        if (selected != null) {
            pins += selected.stopPins
        } else {
            // One named dot per city where a trip starts or ends: the
            // traveller's own stops, which can be mid-way along the train's line.
            val seen = mutableSetOf<String>()
            for (trip in trips) {
                for ((code, city, point) in listOf(
                    Triple(trip.fromCode, trip.fromCity, trip.fromCoordinate),
                    Triple(trip.toCode, trip.toCity, trip.toCoordinate),
                )) {
                    if (point != null && seen.add(code)) pins += MapPin("city-$code", city, point, MapPin.Kind.Stop)
                }
            }
        }
        for (trip in trips) {
            if (selected != null && selected.id != trip.id) continue
            trip.position?.let { pins += MapPin("train-${trip.id}", "", it, MapPin.Kind.Train) }
        }

        // The sample set spans the country; real trips are framed by their own routes.
        val overview = if (trips.isEmpty()) MapRegions.india else MapRegions.fitting(trips.flatMap { it.route }, scale = 1.35)
        return MapScene(
            routes = routes,
            pins = pins,
            region = selected?.let { MapRegions.fitting(it.route) } ?: overview,
            focusID = "trains:" + (selected?.id ?: ("all:" + signature(trips.map { it.id }))),
        )
    }

    fun friends(friends: List<FriendTrip>, focused: FriendTrip?): MapScene {
        val routes = friends.map {
            RouteLine(id = "friend-${it.id}", points = it.route, highlighted = it.travelling, dashed = !it.travelling, dimmed = focused != null && focused.id != it.id)
        }
        val pins = mutableListOf<MapPin>()
        for (friend in friends) {
            if (focused != null && focused.id != friend.id) continue
            // The friend's own stops; the ends of the line only when the server has no coordinates for them.
            (friend.fromCoordinate ?: friend.route.firstOrNull())?.let {
                pins += MapPin("${friend.id}-from", if (focused == null) "" else friend.fromCode, it, MapPin.Kind.Stop)
            }
            (friend.toCoordinate ?: friend.route.lastOrNull())?.let {
                pins += MapPin("${friend.id}-to", if (focused == null) "" else friend.toCode, it, MapPin.Kind.Stop)
            }
            friend.position?.let {
                pins += MapPin("friend-pin-${friend.id}", "", it, MapPin.Kind.Friend(friend.initials, friend.color()))
            }
        }
        val overview = if (friends.isEmpty()) MapRegions.india else MapRegions.fitting(friends.flatMap { it.route }, scale = 1.35)
        return MapScene(
            routes = routes,
            pins = pins,
            region = focused?.let { MapRegions.fitting(it.route) } ?: overview,
            focusID = "friends:" + (focused?.id ?: ("all:" + signature(friends.map { it.id }))),
        )
    }

    /** The routes travelled, as quiet lines over the whole country. */
    fun passport(pastTrips: List<PastTrip>): MapScene {
        val routes = pastTrips.mapNotNull { trip -> trip.route?.let { RouteLine(id = "passport-${trip.id}", points = it) } }
        return MapScene(routes = routes, pins = emptyList(), region = MapRegions.india, focusID = "passport", showsControls = false)
    }

    /** Changes only when an item is added or removed, not when the list is re-sorted. */
    private fun signature(ids: List<String>) = ids.sorted().joinToString(",")
}

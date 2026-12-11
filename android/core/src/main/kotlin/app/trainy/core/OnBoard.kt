package app.trainy.core

import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Works out whether the person holding the phone is riding a trip's train,
 * from the phone's own location. Everything here runs on the phone; the
 * location is never sent anywhere.
 *
 * The rule is simple on purpose. You are on board when all of these hold:
 * - the trip is live: the train has left your boarding station and has not
 *   reached your destination yet;
 * - you are within `routeTolerance` of the train's line on the map;
 * - when Trainy knows where the train is (reported or estimated), you are
 *   within `trainTolerance` of it. The estimate can be well off on a late
 *   train, so this only rules out someone on the same line far away, such as
 *   a person waiting at a station hours down the route.
 */
object OnBoard {
    /**
     * How far from the line, in metres, still counts as on it. Routes are
     * sometimes only straight lines between stations, so this is generous.
     */
    const val routeTolerance: Double = 1_500.0

    /** How far from where Trainy thinks the train is, in metres, still counts. */
    const val trainTolerance: Double = 25_000.0

    /**
     * True when someone at `location` is riding this trip's train now.
     * Sample trips never count, since there is no real train to ride.
     */
    fun isOnBoard(trip: Trip, at: Coordinate): Boolean {
        if (trip.isSample) return false
        return isOnBoard(at = at, isLive = trip.isLive, lines = listOf(trip.route, stationLine(trip)), trainPosition = trip.position)
    }

    /**
     * Every station in order, stops and the ones passed without stopping.
     * With stations a few km apart this follows the track closely, even when
     * the route is missing or only joins the stops.
     */
    fun stationLine(trip: Trip): List<Coordinate> =
        trip.stops.flatMap { stop -> listOf(stop.coordinate) + stop.passing.mapNotNull { it.coordinate } }.filter(::isKnown)

    /**
     * The rule above, on plain values. `lines` are alternative drawings of
     * the same track; the closest one counts.
     */
    fun isOnBoard(at: Coordinate, isLive: Boolean, lines: List<List<Coordinate>>, trainPosition: Coordinate?): Boolean {
        if (!isLive) return false
        val fromLine = lines.mapNotNull { distance(from = at, toLine = it) }.minOrNull()
        if (fromLine == null || fromLine > routeTolerance) return false
        if (trainPosition != null && distance(at, trainPosition) > trainTolerance) return false
        return true
    }

    /**
     * The trip with its train moved to `location`, so the map draws it where
     * the phone is. The covered part of the line then ends there too.
     */
    fun placing(trip: Trip, at: Coordinate): Trip {
        return trip.copy(livePosition = at, liveIndex = TripBuilder.nearestIndex(trip.route, to = at))
    }

    // MARK: Geometry

    private const val earthRadius = 6_371_000.0

    /** Great-circle distance in metres. */
    fun distance(a: Coordinate, b: Coordinate): Double {
        val lat1 = a.latitude * PI / 180
        val lat2 = b.latitude * PI / 180
        val dLat = lat2 - lat1
        val dLon = (b.longitude - a.longitude) * PI / 180
        val h = sin(dLat / 2) * sin(dLat / 2) + cos(lat1) * cos(lat2) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * earthRadius * asin(min(1.0, sqrt(h)))
    }

    /**
     * Shortest distance in metres from `point` to the line through `route`,
     * or null when there is no line. Each piece of the line is measured on a
     * flat map centred on the point, which is close enough over a few km.
     */
    fun distance(from: Coordinate, toLine: List<Coordinate>): Double? {
        val point = from
        val route = toLine
        val first = route.firstOrNull() ?: return null
        if (route.size <= 1) return distance(point, first)
        val metresPerDegree = earthRadius * PI / 180
        val lonScale = cos(point.latitude * PI / 180)
        fun flat(c: Coordinate): Pair<Double, Double> =
            Pair((c.longitude - point.longitude) * lonScale * metresPerDegree, (c.latitude - point.latitude) * metresPerDegree)
        var best = Double.MAX_VALUE
        for (i in 1 until route.size) {
            val (ax, ay) = flat(route[i - 1])
            val (bx, by) = flat(route[i])
            val dx = bx - ax
            val dy = by - ay
            val lengthSquared = dx * dx + dy * dy
            // How far along the piece the point's closest spot is, kept to the piece.
            val t = if (lengthSquared == 0.0) 0.0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / lengthSquared))
            val x = ax + t * dx
            val y = ay + t * dy
            best = min(best, sqrt(x * x + y * y))
        }
        return best
    }

    /** Stops the server has no coordinates for come as 0, 0. */
    private fun isKnown(c: Coordinate): Boolean = c.latitude != 0.0 || c.longitude != 0.0
}

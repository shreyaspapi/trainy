package app.trainy.core

import java.time.Instant

/**
 * Stations a train runs through without stopping: which one is next, and how
 * a group of them is laid out in the journey timeline. Pure functions.
 */
object Passing {
    // MARK: Which one is next

    /**
     * The states of the stations on one leg (from a stop to the next).
     *
     * Every station is passed once the train is past the leg and upcoming
     * while the leg is still ahead. On the leg the train is running, a station
     * follows the server's position when it gave one. Without one, a station
     * is passed when the server said so or its estimated time has come, and
     * the first one after those is next.
     *
     * @param from Status of the stop the leg starts at (`departed`, `next`, `upcoming`).
     * @param to Status of the stop the leg ends at.
     */
    fun states(stations: List<PassingDTO>, from: String, to: String, now: Instant): List<PassingState> {
        if (to == "departed") return stations.map { PassingState.passed }
        if (!(from == "departed" && to == "next")) return stations.map { PassingState.upcoming }
        // The server placed the train: trust it, even when the train is running
        // late and the estimated times have gone by.
        val serverNext = stations.indexOfFirst { it.status == "next" }
        if (serverNext >= 0) {
            return stations.indices.map {
                if (it < serverNext) PassingState.passed else if (it == serverNext) PassingState.next else PassingState.upcoming
            }
        }
        var nextSeen = false
        return stations.map { station ->
            if (nextSeen) return@map PassingState.upcoming
            val due = station.expectedPass ?: station.scheduledPass
            if (station.status == "passed" || due?.let { it <= now } == true) return@map PassingState.passed
            nextSeen = true
            PassingState.next
        }
    }

    /** The stations of one leg, ready to show. */
    fun stations(stations: List<PassingDTO>, from: String, to: String, now: Instant): List<PassingStation> {
        val states = states(stations, from = from, to = to, now = now)
        return stations.zip(states).map { (station, state) ->
            PassingStation(
                code = station.code,
                name = station.name,
                time = (station.expectedPass ?: station.scheduledPass)?.let { IST.time(it) } ?: "–",
                km = (station.distanceKm ?: 0.0).rounded().toInt(),
                state = state,
                coordinate = station.lat?.let { lat -> station.lon?.let { Coordinate(latitude = lat, longitude = it) } },
            )
        }
    }

    // MARK: Timeline layout

    /** One row of a group of stations between two stops. */
    sealed class Row {
        /** "12 stations without a stop"; tapping it opens or closes the group. */
        data class toggle(val count: Int, val expanded: Boolean) : Row()

        /** The station at this index of the group; `highlighted` for the next one. */
        data class station(val index: Int, val highlighted: Boolean) : Row()

        /** Where the train is now. */
        data object livePosition : Row()
    }

    /**
     * The rows for the stations between two stops.
     *
     * Closed, the group is one toggle row, followed by the train's position and
     * the next station when the train is on this leg, so the next station is
     * always in view. Open, every station is listed, with the train placed
     * before the next one.
     *
     * @param showsLive True when the train is running this leg.
     */
    fun rows(stations: List<PassingStation>, expanded: Boolean, showsLive: Boolean): List<Row> {
        if (stations.isEmpty()) return if (showsLive) listOf(Row.livePosition) else emptyList()
        val next = stations.indexOfFirst { it.state == PassingState.next }.takeIf { it >= 0 }
        val rows = mutableListOf<Row>(Row.toggle(count = stations.size, expanded = expanded))
        if (!expanded) {
            if (showsLive) rows.add(Row.livePosition)
            if (next != null) rows.add(Row.station(index = next, highlighted = true))
            return rows
        }
        // The train is just before the next station, or after the last one once all are passed.
        val trainAt = next ?: stations.indexOfLast { it.state == PassingState.passed }.takeIf { it >= 0 }?.let { it + 1 } ?: 0
        for (index in stations.indices) {
            if (showsLive && index == trainAt) rows.add(Row.livePosition)
            rows.add(Row.station(index = index, highlighted = index == next))
        }
        if (showsLive && trainAt >= stations.size) rows.add(Row.livePosition)
        return rows
    }

    /** "1 station without a stop", "12 stations without a stop". */
    fun summary(count: Int): String =
        if (count == 1) tr("1 station without a stop") else tr("%lld stations without a stop", count)
}

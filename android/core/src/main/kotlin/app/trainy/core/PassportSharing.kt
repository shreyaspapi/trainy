package app.trainy.core

import kotlinx.serialization.Serializable

// Passport Sharing (who can open this phone's Passport, and which parts
// friends see) and the friends leaderboard on the Passport tab.

/**
 * Server features the app can't use yet. Each one hides a control whose
 * effect needs a change on the server; flip it once the server has it.
 */
object ServerFeatures {
    /**
     * Passport Sharing › Friends leaderboard. Turning it off sets
     * `SharePassportDTO.hideFromLeaderboards`, which the server keeps and
     * passes to friends (December 2026), and their leaderboards leave this
     * phone out.
     */
    const val leaderboardOptOut = true
}

/**
 * Who can open this phone's Passport, and what friends see of it.
 * Kept on this phone only.
 */
@Serializable
data class PassportSharing(
    var audience: Audience = Audience.friends,
    /** The card's figures, the map and the years. */
    var stats: Boolean = true,
    /** The recent journeys, by month. */
    var pastTrips: Boolean = true,
    /** Time lost to delays and how often trains ran late. */
    var delays: Boolean = true,
    /** Being ranked on friends' leaderboards (needs `stats`). */
    var leaderboard: Boolean = true,
) {
    @Serializable
    enum class Audience {
        /** Everyone who follows you with your code. */
        friends,

        /** Nobody: the Passport isn't sent with your share. */
        onlyMe;

        val rawValue: String get() = name

        companion object {
            fun fromRawValue(rawValue: String): Audience? = entries.firstOrNull { it.name == rawValue }
        }
    }

    /** True when friends can open the Passport at all. */
    val isShared: Boolean get() = audience == Audience.friends && (stats || pastTrips)

    /** Short summary for a settings row: `Friends`, `Only me`. */
    val summary: String get() = if (isShared) tr("Friends") else tr("Only me")

    /**
     * What friends get of `summary`: null when they get nothing, and the
     * share should then remove the Passport the server has.
     */
    fun applied(to: SharePassportDTO): SharePassportDTO? {
        if (!isShared) return null
        var shared = to
        if (!stats) {
            shared = shared.copy(periods = emptyList(), stationCodes = emptyList(), firstTrip = null)
        }
        if (!pastTrips) {
            shared = shared.copy(recent = emptyList())
        }
        if (!delays) {
            shared = shared.copy(
                periods = shared.periods.map { it.copy(delayedTrips = 0, delayMinutes = 0, knownDelays = 0) },
                recent = shared.recent.map { it.copy(delayMinutes = null) },
            )
        }
        return shared.copy(hideFromLeaderboards = if (stats && !leaderboard) true else null)
    }

    companion object {
        val standard = PassportSharing()
    }
}

/** One row of "Friends this year". */
data class LeaderboardEntry(
    /** The friend's share code, or `me`. */
    val id: String,
    val name: String,
    val isMe: Boolean,
    val rank: Int,
    val distanceKm: Double,
    val trips: Int,
    /** This row's distance as a share of the longest, 0...1, for its bar. */
    val share: Double,
) {
    val tripsText: String get() = if (trips == 1) tr("1 trip") else tr("%lld trips", trips)
}

object PassportLeaderboard {
    /** A friend as the leaderboard needs them. */
    data class Friend(
        val id: String,
        val name: String,
        val passport: SharePassportDTO?,
    )

    private class Item(val id: String, val name: String, val isMe: Boolean, val km: Double, val trips: Int)

    /**
     * Everyone's distance in `year`, longest first. `me` is this phone's
     * figures for that year (null when it has no trips in it). Friends whose
     * Passport isn't shared (or has no figures) are left out. Empty unless
     * at least one friend is on it, since a leaderboard of one says nothing.
     */
    fun rows(me: PassportPeriodDTO?, friends: List<Friend>, year: Int): List<LeaderboardEntry> {
        val items = ArrayList<Item>()
        for (friend in friends) {
            val passport = friend.passport ?: continue
            if (passport.hideFromLeaderboards == true || passport.periods.isEmpty()) continue
            // A friend with no trips this year is still on it, at zero.
            val period = passport.period(year)
            val first = friend.name.split(" ").firstOrNull { it.isNotEmpty() } ?: friend.name
            items.add(Item(id = friend.id, name = first, isMe = false, km = period?.distanceKm ?: 0.0, trips = period?.trips ?: 0))
        }
        if (items.isEmpty()) return emptyList()
        items.add(Item(id = "me", name = tr("You"), isMe = true, km = me?.distanceKm ?: 0.0, trips = me?.trips ?: 0))
        val sorted = items.sortedWith { a, b ->
            when {
                a.km != b.km -> b.km.compareTo(a.km)
                a.trips != b.trips -> b.trips.compareTo(a.trips)
                a.isMe != b.isMe -> if (a.isMe) -1 else 1
                else -> a.name.compareTo(b.name)
            }
        }
        val longest = sorted.firstOrNull()?.km ?: 0.0
        return sorted.mapIndexed { index, item ->
            LeaderboardEntry(
                id = item.id, name = item.name, isMe = item.isMe, rank = index + 1,
                distanceKm = item.km, trips = item.trips,
                share = if (longest > 0) item.km / longest else 0.0,
            )
        }
    }
}

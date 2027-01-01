package app.trainy.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** 24-hour (`17:00`) or 12-hour (`5:00 pm`) times. */
@Serializable
enum class ClockStyle(val rawValue: String) {
    @SerialName("24h") twentyFour("24h"),
    @SerialName("12h") twelve("12h");

    val title: String get() = if (this == twentyFour) tr("24-hour") else tr("12-hour")

    companion object {
        /** Swift `ClockStyle(rawValue:)`. */
        fun fromRawValue(rawValue: String): ClockStyle? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

/** Kilometres or miles, for distances and speeds. */
@Serializable
enum class DistanceUnit(val rawValue: String) {
    km("km"),
    miles("miles");

    val title: String get() = if (this == km) tr("Kilometres") else tr("Miles")
    val short: String get() = if (this == km) tr("km") else tr("miles")

    companion object {
        internal const val milesPerKm = 0.621371

        /** Swift `DistanceUnit(rawValue:)`. */
        fun fromRawValue(rawValue: String): DistanceUnit? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

/**
 * How times and distances are shown, picked in Settings > Units and Time.
 *
 * Most of what the screens show is formatted ahead of time (`TripBuilder`
 * builds strings), so the formatters in `IST` and `Format` read
 * `DisplayUnits.current` instead of taking it as an argument. The app sets
 * it at launch and rebuilds its rows when it changes; the widget reads it
 * from the same store, where the app keeps it.
 */
@Serializable
data class DisplayUnits(
    var clock: ClockStyle = ClockStyle.twentyFour,
    var distance: DistanceUnit = DistanceUnit.km,
) {
    /** `24-hour · km` */
    val summary: String get() = "${clock.title} · ${distance.short}"

    fun write(to: KeyValueStore) {
        to.set(clock.rawValue, forKey = clockKey)
        to.set(distance.rawValue, forKey = distanceKey)
    }

    companion object {
        /** 24-hour, km. */
        val standard = DisplayUnits()

        // MARK: The choice in use

        @Volatile
        private var shared = standard

        private val scopedValue = ThreadLocal<DisplayUnits?>()

        /** What every time and distance on screen is formatted with. */
        var current: DisplayUnits
            get() = scoped ?: shared
            set(value) {
                shared = value
            }

        /**
         * Overrides `current` for one block on this thread only (Swift's
         * `@TaskLocal` `DisplayUnits.$scoped.withValue`), so tests running
         * side by side don't change each other's formatting. The block is not
         * `suspend`: a coroutine that hops threads would lose it.
         */
        val scoped: DisplayUnits? get() = scopedValue.get()

        fun <T> withScoped(units: DisplayUnits?, block: () -> T): T {
            val previous = scopedValue.get()
            scopedValue.set(units)
            try {
                return block()
            } finally {
                scopedValue.set(previous)
            }
        }

        // MARK: Kept between launches

        const val clockKey = "unitsClock"
        const val distanceKey = "unitsDistance"

        /** The saved choice; the standard one for anything missing or unknown. */
        fun read(from: KeyValueStore): DisplayUnits = DisplayUnits(
            clock = from.string(forKey = clockKey)?.let { ClockStyle.fromRawValue(it) } ?: ClockStyle.twentyFour,
            distance = from.string(forKey = distanceKey)?.let { DistanceUnit.fromRawValue(it) } ?: DistanceUnit.km,
        )
    }
}

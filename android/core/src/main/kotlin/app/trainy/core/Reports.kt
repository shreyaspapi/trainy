package app.trainy.core

import kotlin.math.max

// The two Passport detail pages, worked out from the trips on this phone:
// the Delay Report (how late your trains ran) and Train Stats (which trains,
// classes and berths you travel in). Both take the trips of one period.

/** The kind of service a train is, from its name (or number when the name says nothing). */
enum class TrainKind(val rawValue: String) {
    rajdhani("Rajdhani"),
    vandeBharat("Vande Bharat"),
    shatabdi("Shatabdi"),
    duronto("Duronto"),
    tejas("Tejas"),
    humsafar("Humsafar"),
    garibRath("Garib Rath"),
    superfast("Superfast"),
    express("Express"),
    local("Passenger");

    /** The kind's name on screen (`rawValue` stays English). */
    val title: String
        get() = when (this) {
            rajdhani -> tr("Rajdhani")
            vandeBharat -> tr("Vande Bharat")
            shatabdi -> tr("Shatabdi")
            duronto -> tr("Duronto")
            tejas -> tr("Tejas")
            humsafar -> tr("Humsafar")
            garibRath -> tr("Garib Rath")
            superfast -> tr("Superfast")
            express -> tr("Express")
            local -> tr("Passenger")
        }

    companion object {
        fun fromRawValue(rawValue: String): TrainKind? = entries.firstOrNull { it.rawValue == rawValue }

        fun of(name: String, number: String): TrainKind {
            val n = name.lowercase()
            val byName = listOf(
                "rajdhani" to rajdhani, "vande" to vandeBharat, "shatabdi" to shatabdi,
                "duronto" to duronto, "tejas" to tejas, "humsafar" to humsafar, "garib" to garibRath,
            )
            byName.firstOrNull { n.contains(it.first) }?.let { return it.second }
            if (n.contains(" sf ") || n.endsWith(" sf") || n.contains("superfast")) return superfast
            // Indian Railways numbers: 12xxx and 22xxx are superfast, 1xxxx other
            // mail/express, 5xxxx–7xxxx passenger and local trains.
            return when (number.firstOrNull() ?: ' ') {
                '1' -> if (number.startsWith("12")) superfast else express
                '2' -> superfast
                '5', '6', '7' -> local
                else -> express
            }
        }
    }
}

// MARK: - Delay Report

data class DelayBand(
    val label: String,
    val count: Int,
    val percent: Int,
    val tone: Tone,
) {
    enum class Tone { good, warn, bad, worst, muted }

    val id: String get() = label
}

/** How often one train (or station) was late: `late` of `total` arrivals. */
data class LateShare(
    val code: String,
    val name: String,
    val late: Int,
    val total: Int,
) {
    val percent: Int get() = if (total == 0) 0 else (late.toDouble() / total.toDouble() * 100).rounded().toInt()
    val id: String get() = code
}

data class DelayedTrain(
    val number: String,
    val name: String,
    val minutes: Int,
) {
    val id: String get() = number
}

class DelayReport(all: List<PastTrip>) {
    /** Journeys whose delay is known (cancelled ones included). */
    val journeys: Int

    /** Journeys left out because their delay was never seen. */
    val unknown: Int
    val late: Int
    val lateMinutes: Int
    val averageLateMinutes: Int
    val worst: PastTrip?
    val bands: List<DelayBand>
    val mostDelayed: List<DelayedTrain>
    val byTrain: List<LateShare>
    val byStation: List<LateShare>

    /** Late arrivals, latest delay first. */
    val lateTrips: List<PastTrip>

    val latePercent: Int get() = if (journeys == 0) 0 else (late.toDouble() / journeys.toDouble() * 100).rounded().toInt()

    /** The station where trains were late most often (at least one late arrival). */
    val worstStation: LateShare?
        get() = byStation.filter { it.late > 0 }.maxWithOrNull(compareBy<LateShare>({ it.percent }, { it.total }))

    init {
        // Trips whose delay was never seen are left out of every figure here.
        unknown = all.count { it.delayUnknown == true && it.cancelled != true }
        val trips = all.filter { it.delayUnknown != true || it.cancelled == true }
        val ran = trips.filter { it.cancelled != true }
        val isLate = { t: PastTrip -> t.delayMinutes > lateAfterMinutes }
        val lateOnes = ran.filter(isLate)
        journeys = trips.size
        late = lateOnes.size
        lateMinutes = lateOnes.sumOf { it.delayMinutes }
        averageLateMinutes = if (lateOnes.isEmpty()) 0 else lateMinutes / lateOnes.size
        worst = lateOnes.maxWithOrNull(compareBy { it.delayMinutes })
        lateTrips = lateOnes.sortedWith { a, b ->
            if (a.delayMinutes != b.delayMinutes) b.delayMinutes.compareTo(a.delayMinutes) else b.date.compareTo(a.date)
        }

        val cancelled = trips.size - ran.size
        val ranges = listOf(
            Triple(tr("On Time"), 0..lateAfterMinutes, DelayBand.Tone.good),
            Triple(tr("Up to 15m"), (lateAfterMinutes + 1)..15, DelayBand.Tone.warn),
            Triple(tr("15–60m Late"), 16..60, DelayBand.Tone.warn),
            Triple(tr("1–3h Late"), 61..180, DelayBand.Tone.bad),
            Triple(tr("3h+ Late"), 181..Int.MAX_VALUE, DelayBand.Tone.worst),
        )
        val total = max(trips.size, 1)
        val pct = { n: Int -> (n.toDouble() / total.toDouble() * 100).rounded().toInt() }
        bands = ranges.map { (label, range, tone) ->
            val n = ran.count { it.delayMinutes in range }
            DelayBand(label = label, count = n, percent = pct(n), tone = tone)
        } + DelayBand(label = tr("Cancelled"), count = cancelled, percent = pct(cancelled), tone = DelayBand.Tone.muted)

        val trains = ran.groupBy { it.number }
        mostDelayed = trains.map { (number, list) ->
            DelayedTrain(number = number, name = Format.shortTrainName(list[0].name), minutes = list.filter(isLate).sumOf { it.delayMinutes })
        }
            .filter { it.minutes > 0 }
            .sortedWith { a, b -> b.minutes.compareTo(a.minutes) }
            .take(3)

        byTrain = shares(trains.map { (number, list) ->
            LateShare(code = number, name = Format.shortTrainName(list[0].name), late = list.count(isLate), total = list.size)
        })
        byStation = shares(ran.groupBy { it.toCode }.map { (code, list) ->
            LateShare(code = code, name = list[0].toCity, late = list.count(isLate), total = list.size)
        })
    }

    companion object {
        /** A train counts as late when it arrives more than this many minutes behind. */
        const val lateAfterMinutes = 5

        private fun shares(list: List<LateShare>): List<LateShare> =
            list.sortedWith { a, b ->
                when {
                    a.percent != b.percent -> b.percent.compareTo(a.percent)
                    a.total != b.total -> b.total.compareTo(a.total)
                    else -> a.code.compareTo(b.code)
                }
            }
    }
}

// MARK: - Train Stats

data class Tally(
    val name: String,
    val count: Int,
    val percent: Int,
) {
    val id: String get() = name
}

data class RiddenTrain(
    val number: String,
    val name: String,
    val kind: TrainKind,
    val journeys: Int,
    val minutes: Int,
    val km: Int,
) {
    val id: String get() = number
}

data class KindShare(
    val kind: TrainKind,
    val journeys: Int,
    val minutes: Int,
    val km: Int,
) {
    val id: String get() = kind.rawValue
}

class TrainStats(all: List<PastTrip>) {
    val journeys: Int

    /** Every train ridden, most ridden first. */
    val trains: List<RiddenTrain>
    val kinds: List<KindShare>
    val classes: List<Tally>
    val berths: List<Tally>
    val longest: PastTrip?
    val shortest: PastTrip?

    val mostRidden: RiddenTrain? get() = trains.firstOrNull()

    /** Trains taken more than once. */
    val regulars: List<RiddenTrain> get() = trains.filter { it.journeys > 1 }

    /** "57% Rajdhani": the most common kind of train, by journeys. */
    val topKindShare: String?
        get() {
            val top = kinds.firstOrNull() ?: return null
            if (journeys <= 0) return null
            return tr("%lld%% %@", (top.journeys.toDouble() / journeys.toDouble() * 100).rounded().toInt(), top.kind.title)
        }

    init {
        val trips = all.filter { it.cancelled != true }
        journeys = trips.size
        val total = max(trips.size, 1)
        val pct = { n: Int -> (n.toDouble() / total.toDouble() * 100).rounded().toInt() }

        trains = trips.groupBy { it.number }.map { (number, list) ->
            RiddenTrain(
                number = number,
                name = Format.shortTrainName(list[0].name),
                kind = TrainKind.of(name = list[0].name, number = number),
                journeys = list.size,
                minutes = list.sumOf { it.durationMinutes },
                km = list.sumOf { it.distanceKm },
            )
        }.sortedWith { a, b ->
            when {
                a.journeys != b.journeys -> b.journeys.compareTo(a.journeys)
                a.minutes != b.minutes -> b.minutes.compareTo(a.minutes)
                else -> a.number.compareTo(b.number)
            }
        }

        kinds = trips.groupBy { TrainKind.of(name = it.name, number = it.number) }
            .map { (kind, list) ->
                KindShare(kind = kind, journeys = list.size, minutes = list.sumOf { it.durationMinutes }, km = list.sumOf { it.distanceKm })
            }
            .sortedWith { a, b -> if (a.journeys != b.journeys) b.journeys.compareTo(a.journeys) else b.minutes.compareTo(a.minutes) }

        val byClass = trips.groupingBy { it.classCode.uppercase() }.eachCount()
        classes = classNames.map { Tally(name = "${it.name} (${it.code})", count = byClass[it.code] ?: 0, percent = pct(byClass[it.code] ?: 0)) }

        val byBerth = trips.mapNotNull { berth(it.berthType) }.groupingBy { it }.eachCount()
        berths = berthNames.map { Tally(name = berthTitle(it), count = byBerth[it] ?: 0, percent = pct(byBerth[it] ?: 0)) }

        val timed = trips.filter { it.durationMinutes > 0 }
        longest = timed.maxWithOrNull(compareBy { it.durationMinutes })
        shortest = if (timed.size > 1) timed.minWithOrNull(compareBy { it.durationMinutes }) else null
    }

    /** Swift tuple `(code: String, name: String)`. */
    data class ClassName(val code: String, val name: String)

    companion object {
        val classNames: List<ClassName>
            get() = listOf(
                ClassName("1A", tr("First AC")), ClassName("2A", tr("Second AC")), ClassName("3A", tr("Third AC")), ClassName("3E", tr("AC Economy")),
                ClassName("EC", tr("Executive Chair")), ClassName("CC", tr("AC Chair Car")), ClassName("SL", tr("Sleeper")), ClassName("2S", tr("Second Sitting")),
            )
        val berthNames: List<String> = listOf("Lower", "Middle", "Upper", "Side Lower", "Side Upper", "Seat")

        /** Reads the berth the way PNRs write it ("LB", "SU", "Side Lower", "WS"…). */
        fun berth(raw: String?): String? {
            if (raw == null) return null
            return when (raw.uppercase().replace(" ", "")) {
                "LB", "LOWER", "L" -> "Lower"
                "MB", "MIDDLE", "M" -> "Middle"
                "UB", "UPPER", "U" -> "Upper"
                "SL", "SLB", "SIDELOWER" -> "Side Lower"
                "SU", "SUB", "SIDEUPPER" -> "Side Upper"
                "WS", "MS", "AS", "CB", "WINDOW", "AISLE", "SEAT", "WINDOWSEAT", "AISLESEAT", "MIDDLESEAT" -> "Seat"
                else -> null
            }
        }

        /** A name from [berthNames] in the app's language. */
        fun berthTitle(name: String): String =
            when (name) {
                "Lower" -> tr("Lower")
                "Middle" -> tr("Middle")
                "Upper" -> tr("Upper")
                "Side Lower" -> tr("Side Lower")
                "Side Upper" -> tr("Side Upper")
                "Seat" -> tr("Seat")
                else -> name
            }
    }
}

package app.trainy.core

import java.text.BreakIterator
import java.time.Instant
import java.util.UUID
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.sign

// Small stand-ins for the Foundation behaviour the Swift code leans on, so the
// ported files read like the originals. See PORTING.md.

/** Swift `TimeInterval`: seconds, as a `Double`. */
typealias TimeInterval = Double

/** Swift `Date.addingTimeInterval(_:)`. */
fun Instant.addingTimeInterval(seconds: TimeInterval): Instant =
    plusNanos(Math.round(seconds * 1_000_000_000.0))

/** Swift `Date.timeIntervalSince(_:)`: seconds from [other] to this. */
fun Instant.timeIntervalSince(other: Instant): TimeInterval =
    (epochSecond - other.epochSecond) + (nano - other.nano) / 1_000_000_000.0

/** Swift `Date.timeIntervalSince1970`. */
val Instant.timeIntervalSince1970: TimeInterval get() = epochSecond + nano / 1_000_000_000.0

/** Swift `Date(timeIntervalSince1970:)`. */
fun instantSince1970(seconds: TimeInterval): Instant = Instant.EPOCH.addingTimeInterval(seconds)

/** Swift `Date.distantPast` (1 Jan 0001). */
val distantPast: Instant = Instant.parse("0001-01-01T00:00:00Z")

/** Swift `Date.distantFuture` (1 Jan 4001). */
val distantFuture: Instant = Instant.parse("4001-01-01T00:00:00Z")

/** Swift `UUID.uuidString`: upper case, unlike `UUID.toString()`. */
val UUID.uuidString: String get() = toString().uppercase()

/**
 * Swift `Double.rounded()`: to nearest, halves away from zero. Kotlin's
 * `round` rounds halves to even and `Math.round` rounds them up, so neither
 * matches on `x.5`.
 */
fun Double.rounded(): Double {
    if (isNaN() || isInfinite()) return this
    val whole = floor(abs(this))
    val fraction = abs(this) - whole
    return sign * (if (fraction >= 0.5) whole + 1 else whole)
}

/** Swift `Character.isNumber`: any Unicode number (Nd, Nl, No), not only 0-9. */
val Char.isNumber: Boolean
    get() = when (Character.getType(this).toByte()) {
        Character.DECIMAL_DIGIT_NUMBER, Character.LETTER_NUMBER, Character.OTHER_NUMBER -> true
        else -> false
    }

/** Swift `Character.isASCII`. */
val Char.isASCII: Boolean get() = code < 128

/**
 * Swift `trimmingCharacters(in: .whitespaces)`: spaces and tabs (Unicode Zs
 * and U+0009), not newlines.
 */
fun String.trimmingWhitespaces(): String =
    trim { it == '\t' || Character.getType(it) == Character.SPACE_SEPARATOR.toInt() }

/** The user-perceived characters of the string (Swift `Character`s), via [BreakIterator]. */
fun String.characters(): List<String> {
    val iterator = BreakIterator.getCharacterInstance()
    iterator.setText(this)
    val out = ArrayList<String>()
    var start = iterator.first()
    var end = iterator.next()
    while (end != BreakIterator.DONE) {
        out.add(substring(start, end))
        start = end
        end = iterator.next()
    }
    return out
}

/**
 * At most [utf16] UTF-16 units, cut between characters. The server counts
 * string length in UTF-16 units, not in characters, so a name in Devanagari
 * with combining marks would otherwise run over its limit.
 *
 * (Swift `String.prefix(utf16:)`, defined in FriendPassport.swift.)
 */
fun String.prefix(utf16: Int): String {
    if (length <= utf16) return this
    val result = StringBuilder()
    var used = 0
    for (character in characters()) {
        val size = character.length
        if (used + size > utf16) break
        result.append(character)
        used += size
    }
    return result.toString()
}

/**
 * The few `UserDefaults` calls the core makes. The app backs it with
 * SharedPreferences or DataStore; tests use [InMemoryKeyValueStore].
 */
interface KeyValueStore {
    fun string(forKey: String): String?
    fun set(value: String?, forKey: String)
}

/** A [KeyValueStore] kept in memory. */
class InMemoryKeyValueStore : KeyValueStore {
    private val values = java.util.concurrent.ConcurrentHashMap<String, String>()
    override fun string(forKey: String): String? = values[forKey]
    override fun set(value: String?, forKey: String) {
        if (value == null) values.remove(forKey) else values[forKey] = value
    }
}

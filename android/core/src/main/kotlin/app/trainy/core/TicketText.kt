package app.trainy.core

import kotlin.math.max
import kotlin.math.min

/**
 * Finds PNRs in text pasted from an IRCTC SMS or e-ticket email.
 *
 * A PNR is 10 digits. Numbers written after the word "PNR" are trusted
 * first, even when split into groups (`852 463 1907`, `852-463-1907`).
 * Only when the text never says "PNR" are other standalone 10-digit numbers
 * offered, leaving out ones that look like phone numbers.
 */
object TicketText {
    /** Swift `pnrs(in:)`. */
    fun pnrs(text: String): List<String> {
        val chars = text.toList()
        val labelled = afterLabel(chars)
        val found = if (labelled.isEmpty()) standalone(chars) else labelled
        val seen = mutableSetOf<String>()
        return found.filter { seen.add(it) }
    }

    /** Ten digits following "PNR" (and maybe "No.", ":" and the like). */
    private fun afterLabel(chars: List<Char>): List<String> {
        val lower = chars.map { it.lowercaseChar() }
        val found = mutableListOf<String>()
        var index = 0
        while (index + 3 <= lower.size) {
            val at = index
            index += 1
            if (!(lower[at] == 'p' && lower[at + 1] == 'n' && lower[at + 2] == 'r')) continue
            // "PNR" as a word, not inside one.
            if (at > 0 && lower[at - 1].isLetter()) continue
            var cursor = at + 3
            // Skip the label's tail ("No.", ":", "-", spaces), at most 20 characters.
            val limit = min(lower.size, cursor + 20)
            while (cursor < limit && !lower[cursor].isNumber) cursor += 1
            if (!(cursor < lower.size && lower[cursor].isNumber)) continue
            groupedDigits(chars, cursor)?.let { found.add(it) }
        }
        return found
    }

    /**
     * Reads digit groups split by single spaces or hyphens from `start` and
     * returns them when they add up to exactly 10 digits at a group's end.
     */
    private fun groupedDigits(chars: List<Char>, start: Int): String? {
        var digits = ""
        var cursor = start
        while (cursor < chars.size) {
            val group = StringBuilder()
            while (cursor < chars.size && chars[cursor].isASCII && chars[cursor].isNumber) {
                group.append(chars[cursor])
                cursor += 1
            }
            digits += group
            if (digits.length == 10) {
                // Not the start of a longer number.
                val next = if (cursor < chars.size) chars[cursor] else ' '
                return if (next.isNumber) null else digits
            }
            if (digits.length > 10 || group.isEmpty()) return null
            // One space or hyphen may separate groups.
            if (!(cursor + 1 < chars.size && (chars[cursor] == ' ' || chars[cursor] == '-') && chars[cursor + 1].isNumber)) return null
            cursor += 1
        }
        return null
    }

    /** Every run of exactly 10 digits that doesn't look like a phone number. */
    private fun standalone(chars: List<Char>): List<String> {
        val found = mutableListOf<String>()
        var index = 0
        while (index < chars.size) {
            if (!(chars[index].isASCII && chars[index].isNumber)) {
                index += 1
                continue
            }
            val start = index
            while (index < chars.size && chars[index].isASCII && chars[index].isNumber) index += 1
            if (index - start != 10) continue
            val before = chars.subList(max(0, start - 14), start).joinToString("").lowercase()
            val phoneLike = listOf("+91", "+", "mob", "phone", "ph.", "ph:", "tel", "call", "contact", "whatsapp", "helpline")
                .any { before.contains(it) }
            if (!phoneLike) found.add(chars.subList(start, index).joinToString(""))
        }
        return found
    }
}

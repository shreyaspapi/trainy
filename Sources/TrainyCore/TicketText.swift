import Foundation

/// Finds PNRs in text pasted from an IRCTC SMS or e-ticket email.
///
/// A PNR is 10 digits. Numbers written after the word "PNR" are trusted
/// first, even when split into groups (`852 463 1907`, `852-463-1907`).
/// Only when the text never says "PNR" are other standalone 10-digit numbers
/// offered, leaving out ones that look like phone numbers.
public enum TicketText {
    public static func pnrs(in text: String) -> [String] {
        let chars = Array(text)
        let labelled = afterLabel(chars)
        let found = labelled.isEmpty ? standalone(chars) : labelled
        var seen = Set<String>()
        return found.filter { seen.insert($0).inserted }
    }

    /// Ten digits following "PNR" (and maybe "No.", ":" and the like).
    private static func afterLabel(_ chars: [Character]) -> [String] {
        let lower = chars.map { Character($0.lowercased()) }
        var found: [String] = []
        var index = 0
        while index + 3 <= lower.count {
            defer { index += 1 }
            guard lower[index] == "p", lower[index + 1] == "n", lower[index + 2] == "r" else { continue }
            // "PNR" as a word, not inside one.
            if index > 0, lower[index - 1].isLetter { continue }
            var cursor = index + 3
            // Skip the label's tail ("No.", ":", "-", spaces), at most 20 characters.
            let limit = min(lower.count, cursor + 20)
            while cursor < limit, !lower[cursor].isNumber { cursor += 1 }
            guard cursor < lower.count, lower[cursor].isNumber else { continue }
            if let pnr = groupedDigits(chars, from: cursor) { found.append(pnr) }
        }
        return found
    }

    /// Reads digit groups split by single spaces or hyphens from `start` and
    /// returns them when they add up to exactly 10 digits at a group's end.
    private static func groupedDigits(_ chars: [Character], from start: Int) -> String? {
        var digits = ""
        var cursor = start
        while cursor < chars.count {
            var group = ""
            while cursor < chars.count, chars[cursor].isASCII, chars[cursor].isNumber {
                group.append(chars[cursor])
                cursor += 1
            }
            digits += group
            if digits.count == 10 {
                // Not the start of a longer number.
                let next = cursor < chars.count ? chars[cursor] : " "
                return next.isNumber ? nil : digits
            }
            if digits.count > 10 || group.isEmpty { return nil }
            // One space or hyphen may separate groups.
            guard cursor + 1 < chars.count, chars[cursor] == " " || chars[cursor] == "-",
                  chars[cursor + 1].isNumber else { return nil }
            cursor += 1
        }
        return nil
    }

    /// Every run of exactly 10 digits that doesn't look like a phone number.
    private static func standalone(_ chars: [Character]) -> [String] {
        var found: [String] = []
        var index = 0
        while index < chars.count {
            guard chars[index].isASCII, chars[index].isNumber else {
                index += 1
                continue
            }
            let start = index
            while index < chars.count, chars[index].isASCII, chars[index].isNumber { index += 1 }
            guard index - start == 10 else { continue }
            let before = String(chars[max(0, start - 14)..<start]).lowercased()
            let phoneLike = ["+91", "+", "mob", "phone", "ph.", "ph:", "tel", "call", "contact", "whatsapp", "helpline"]
                .contains { before.contains($0) }
            if !phoneLike { found.append(String(chars[start..<index])) }
        }
        return found
    }
}

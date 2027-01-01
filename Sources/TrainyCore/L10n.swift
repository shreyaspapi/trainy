import Foundation

/// Translations for text built outside SwiftUI views. Keys are the English
/// text itself, in the format of `Localizable.strings`: `%@` for text, `%lld`
/// for whole numbers and `%.1f`-style for decimals. A translation may reorder
/// them as `%1$@`, `%2$lld`. The same keys are what SwiftUI looks up for
/// `Text("Arrives in \(eta)")`, and the Android app shares the catalog in
/// `localization/`.
///
///     tr("Add to My Trains")
///     tr("Arrives in %@", eta)
///     tr("%lld coaches", count)
///
/// The app and the widget extension set `lookup` at start (to
/// `Bundle.main`'s `Localizable.strings`). Without it, as in tests, the English
/// key is used.
public enum L10n {
    /// The translation of an English key in the app's language, or nil for none.
    nonisolated(unsafe) public static var lookup: (String) -> String? = { _ in nil }

    public static func tr(_ key: String, _ args: [Any]) -> String {
        format(lookup(key) ?? key, args)
    }

    /// Fills `template`'s placeholders with `args`, in order or by position.
    public static func format(_ template: String, _ args: [Any]) -> String {
        guard template.contains("%") else { return template }
        var out = ""
        var next = 0
        var rest = Substring(template)
        while let percent = rest.firstIndex(of: "%") {
            out += rest[..<percent]
            var cursor = rest.index(after: percent)
            // %N$ position
            var position: Int?
            let digits = rest[cursor...].prefix { $0.isNumber }
            if !digits.isEmpty, rest[cursor...].dropFirst(digits.count).first == "$" {
                position = Int(digits)
                cursor = rest.index(cursor, offsetBy: digits.count + 1)
            }
            // .N precision
            var precision: Int?
            if cursor < rest.endIndex, rest[cursor] == "." {
                let p = rest[rest.index(after: cursor)...].prefix { $0.isNumber }
                precision = Int(p)
                cursor = rest.index(cursor, offsetBy: p.count + 1)
            }
            // length modifiers, then the type
            while cursor < rest.endIndex, rest[cursor] == "l" { cursor = rest.index(after: cursor) }
            guard cursor < rest.endIndex else { out += rest[percent...]; rest = ""; break }
            let type = rest[cursor]
            rest = rest[rest.index(after: cursor)...]
            switch type {
            case "%":
                out += "%"
            case "@", "d", "i", "u", "f":
                let index = position.map { $0 - 1 } ?? { defer { next += 1 }; return next }()
                let value: Any? = args.indices.contains(index) ? args[index] : nil
                if type == "f", let number = value as? Double ?? (value as? Float).map(Double.init) ?? (value as? Int).map(Double.init) {
                    out += String(format: "%.\(precision ?? 6)f", number)
                } else if let value {
                    out += "\(value)"
                } else {
                    out += "nil"
                }
            default:
                out += "%"
                out.append(type)
            }
        }
        return out + rest
    }
}

/// `L10n.tr`: the app-language text for an English key.
public func tr(_ key: String, _ args: Any...) -> String { L10n.tr(key, args) }

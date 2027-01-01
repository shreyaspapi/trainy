import Foundation
import TrainyCore

/// Points `TrainyCore.tr` at the app's `Localizable.strings`, the same table
/// SwiftUI reads for `Text("…")`. The translations are generated into
/// localization/ios and copied into the app and widget bundles when the
/// release is built (see .github/workflows/testflight.yml).
public enum AppLocalization {
    public static func install() {
        let none = "\u{0}"
        L10n.lookup = { key in
            let value = Bundle.main.localizedString(forKey: key, value: none, table: nil)
            return value == none ? nil : value
        }
        // Day and month names follow the language the app is shown in.
        IST.useNames(of: Bundle.main.preferredLocalizations.first ?? "en")
    }
}

import Foundation
import Testing
@testable import TrainyCore

@Suite(.serialized) struct L10nTests {
    @Test func englishWithoutLookup() {
        #expect(tr("Add to My Trains") == "Add to My Trains")
        #expect(tr("Arrives in %@", "5 min") == "Arrives in 5 min")
        #expect(tr("%lld coaches", 16) == "16 coaches")
        #expect(tr("%.1f km", 2.5) == "2.5 km")
        #expect(tr("100%%") == "100%")
    }

    @Test func translationsCanReorder() {
        L10n.lookup = { $0 == "%@ to %@" ? "%2$@ से पहले %1$@" : nil }
        defer { L10n.lookup = { _ in nil } }
        #expect(tr("%@ to %@", "YPR", "KCG") == "KCG से पहले YPR")
    }
}

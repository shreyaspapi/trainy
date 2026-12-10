// Stand-ins until the StoreKit work lands. That branch defines the real
// `hasPro(tripID:)` on AppStore (Purchases.swift) and `TrainyProView(tripID:)`;
// delete this file when merging with it.
extension AppStore {
    func hasPro(tripID: String?) -> Bool { true }
}

extension TrainyProView {
    init(tripID: String?) { self.init() }
}

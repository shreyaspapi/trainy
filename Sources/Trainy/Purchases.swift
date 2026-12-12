import Foundation
import Observation
import StoreKit
import TrainyCore

/// Trainy Pro through StoreKit 2. `AppStore` makes one at launch, so it hears
/// about renewals, refunds, approvals and purchases made on other devices.
///
/// Access is worked out on the device from signed App Store transactions:
/// Season Ticket and Lifetime from `Transaction.currentEntitlements`, Journey
/// Passes from `Transaction.all`. Passes are consumables, which only stay in
/// the history after they are finished because Info.plist sets
/// `SKIncludeConsumableInAppPurchaseHistory`.
@MainActor
@Observable
final class Purchases {
    enum Outcome {
        case bought
        case pending
        case cancelled
        case failed(String)
    }

    private(set) var access = ProAccess()
    private(set) var products: [String: Product] = [:]
    private(set) var isLoadingProducts = false
    /// True when the last attempt to load the fares from the App Store failed or found none.
    private(set) var productsUnavailable = false

    @ObservationIgnored private var updates: Task<Void, Never>?

    init() {
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                await self?.handle(result)
            }
        }
        Task {
            await refresh()
            await loadProducts()
        }
    }

    func price(of productID: String) -> String? { products[productID]?.displayPrice }

    func loadProducts() async {
        guard !isLoadingProducts else { return }
        isLoadingProducts = true
        defer { isLoadingProducts = false }
        do {
            let list = try await Product.products(for: ProProduct.all)
            products = Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        } catch {}
        productsUnavailable = products.isEmpty
    }

    /// Reads what the App Store says this Apple Account owns.
    func refresh() async {
        var records: [PurchaseRecord] = []
        for await result in Transaction.currentEntitlements {
            if case .verified(let transaction) = result, transaction.productID != ProProduct.journey {
                records.append(Self.record(transaction))
            }
        }
        for await result in Transaction.all {
            if case .verified(let transaction) = result, transaction.productID == ProProduct.journey {
                records.append(Self.record(transaction))
            }
        }
        access = ProAccess(records)
    }

    /// Buys a fare. A Journey Pass needs the trip it is for.
    func buy(_ productID: String, tripID: String?) async -> Outcome {
        guard let product = products[productID] else {
            return .failed("This fare can't be bought right now. Please try again later.")
        }
        var options: Set<Product.PurchaseOption> = []
        if productID == ProProduct.journey {
            guard let tripID else { return .failed("A Journey Pass is bought from the screen of the train it is for.") }
            options.insert(.appAccountToken(JourneyPass.token(forTrip: tripID)))
        }
        do {
            switch try await product.purchase(options: options) {
            case .success(let verification):
                guard case .verified(let transaction) = verification else {
                    return .failed("The App Store couldn't confirm this purchase. If you were charged, tap Restore.")
                }
                await transaction.finish()
                await refresh()
                return .bought
            case .pending:
                return .pending
            case .userCancelled:
                return .cancelled
            @unknown default:
                return .failed("The purchase didn't finish. Please try again.")
            }
        } catch {
            if case StoreKitError.userCancelled = error { return .cancelled }
            return .failed(Self.describe(error))
        }
    }

    /// Asks the App Store for this Apple Account's purchases again. Returns
    /// what to tell the user, or nil if they cancelled the sign-in.
    func restore() async -> (title: String, message: String)? {
        do {
            try await StoreKit.AppStore.sync()
        } catch {
            if case StoreKitError.userCancelled = error { return nil }
            return ("Couldn't restore", Self.describe(error))
        }
        await refresh()
        if access.lifetime {
            return ("Purchases restored", "Lifetime is back. Every Pro feature is on.")
        }
        if access.isMember() {
            return ("Purchases restored", "Your Season Ticket is back. Every Pro feature is on.")
        }
        let passes = access.journeyTokens.count
        if passes > 0 {
            return ("Purchases restored", passes == 1 ? "1 Journey Pass is back on its train." : "\(passes) Journey Passes are back on their trains.")
        }
        return ("Nothing to restore", "No Trainy Pro purchases were found for this Apple Account.")
    }

    private func handle(_ result: VerificationResult<Transaction>) async {
        if case .verified(let transaction) = result {
            await transaction.finish()
        }
        await refresh()
    }

    private static func record(_ transaction: Transaction) -> PurchaseRecord {
        PurchaseRecord(
            productID: transaction.productID,
            appAccountToken: transaction.appAccountToken,
            expiration: transaction.expirationDate,
            revoked: transaction.revocationDate != nil
        )
    }

    private static func describe(_ error: Error) -> String {
        switch error {
        case Product.PurchaseError.purchaseNotAllowed:
            return "Purchases aren't allowed on this device. Check Screen Time in Settings."
        case Product.PurchaseError.productUnavailable, StoreKitError.notAvailableInStorefront:
            return "This fare isn't available in your App Store region."
        case StoreKitError.networkError:
            return "The App Store couldn't be reached. Check your connection and try again."
        default:
            return "The App Store couldn't finish this. Please try again in a moment."
        }
    }
}

extension AppStore {
    /// An active Season Ticket, or Lifetime. Unlocks everything.
    var isProMember: Bool { purchases.access.isMember() }

    /// True when Pro features are unlocked for this trip: always for a member,
    /// otherwise when the trip has a Journey Pass. `tripID` nil asks about
    /// features that aren't tied to one train, which need membership.
    func hasPro(tripID: String?) -> Bool { purchases.access.hasPro(tripID: tripID) }

    /// True when Pro is on for at least one train in My Trains: membership,
    /// or a Journey Pass. Per-train features then work for those trains.
    var hasProOnAnyTrip: Bool { isProMember || trips.contains { hasPro(tripID: $0.id) } }
}

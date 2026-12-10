import Foundation
import Testing
@testable import TrainyCore

@Suite struct ProAccessTests {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    let trip = "12951-2026-12-12"

    func hex(_ bytes: [UInt8]) -> String { bytes.map { String(format: "%02x", $0) }.joined() }

    @Test func sha256MatchesKnownDigests() {
        #expect(hex(SHA256Digest.hash([])) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        #expect(hex(SHA256Digest.hash(Array("abc".utf8))) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        // More than one 64-byte block.
        #expect(hex(SHA256Digest.hash(Array(repeating: UInt8(ascii: "a"), count: 1000))) == "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3")
    }

    @Test func journeyTokenIsStableAndMarkedAsCustomUUID() {
        // SHA-256("trainy-journey:12951-2026-12-12") starts 3208ed5a84854813 07a8701b7ecf9007.
        let token = JourneyPass.token(forTrip: trip)
        #expect(token.uuidString == "3208ED5A-8485-8813-87A8-701B7ECF9007")
        #expect(JourneyPass.token(forTrip: trip) == token)
        #expect(JourneyPass.token(forTrip: "12951-2026-12-13") != token)
    }

    @Test func nothingBoughtUnlocksNothing() {
        let access = ProAccess([])
        #expect(!access.isMember(at: now))
        #expect(!access.hasPro(tripID: nil, at: now))
        #expect(!access.hasPro(tripID: trip, at: now))
    }

    @Test func lifetimeUnlocksEverything() {
        let access = ProAccess([PurchaseRecord(productID: ProProduct.lifetime)])
        #expect(access.isMember(at: now))
        #expect(access.hasPro(tripID: nil, at: now))
        #expect(access.hasPro(tripID: trip, at: now))
    }

    @Test func seasonCountsOnlyUntilItEnds() {
        let access = ProAccess([
            PurchaseRecord(productID: ProProduct.season, expiration: now.addingTimeInterval(-400 * 86400)),
            PurchaseRecord(productID: ProProduct.season, expiration: now.addingTimeInterval(30 * 86400)),
        ])
        #expect(access.seasonUntil == now.addingTimeInterval(30 * 86400))
        #expect(access.isMember(at: now))
        #expect(access.hasPro(tripID: nil, at: now))
        #expect(!access.isMember(at: now.addingTimeInterval(31 * 86400)))
    }

    @Test func refundsAreIgnored() {
        let access = ProAccess([
            PurchaseRecord(productID: ProProduct.lifetime, revoked: true),
            PurchaseRecord(productID: ProProduct.season, expiration: now.addingTimeInterval(86400), revoked: true),
            PurchaseRecord(productID: ProProduct.journey, appAccountToken: JourneyPass.token(forTrip: trip), revoked: true),
        ])
        #expect(!access.isMember(at: now))
        #expect(!access.hasPro(tripID: trip, at: now))
    }

    @Test func journeyPassUnlocksOnlyItsTrip() {
        let access = ProAccess([
            PurchaseRecord(productID: ProProduct.journey, appAccountToken: JourneyPass.token(forTrip: trip)),
            PurchaseRecord(productID: ProProduct.journey, appAccountToken: nil),
        ])
        #expect(!access.isMember(at: now))
        #expect(access.hasPro(tripID: trip, at: now))
        #expect(!access.hasPro(tripID: "12952-2026-12-12", at: now))
        #expect(!access.hasPro(tripID: nil, at: now))
    }

    @Test func unknownProductsAreIgnored() {
        let access = ProAccess([PurchaseRecord(productID: "in.co.trainy.app.something", expiration: now.addingTimeInterval(86400))])
        #expect(access == ProAccess())
    }
}

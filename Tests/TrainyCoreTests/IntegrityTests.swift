import Foundation
import Testing
@testable import TrainyCore

/// Old readings shown as old, cancelled trains leaving My Trains, and no
/// wake-up alarm for a train that doesn't run.
@Suite struct IntegrityTests {
    let base = URL(string: "http://example.test:8787")!

    func reply(_ train: String, meta: String) -> Data {
        Data(#"{ "data": \#(train), "meta": \#(meta) }"#.utf8)
    }

    @Test func trainReadingKeepsTheServersFreshness() async throws {
        let meta = #"{ "source": "railradar", "fetchedAt": "2026-12-09T20:00:00+05:30", "readingAt": "2026-12-09T19:58:00+05:30", "cached": true, "stale": true }"#
        let api = TrainyAPI(baseURL: base, transport: StubTransport(reply(Fixtures.runningTrain, meta: meta)))
        let (train, got) = try await api.trainReading(number: "12951", date: "2026-12-09")
        #expect(train.number == "12951")
        let read = try #require(got)
        #expect(read.stale == true)
        #expect(read.readingAt == Fixtures.date("2026-12-09T19:58:00+05:30"))
        // An old reading is dated when it was taken, not when it arrived.
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        #expect(read.readingTime(now: now) == Fixtures.date("2026-12-09T19:58:00+05:30"))
    }

    @Test func freshReadingsCountAsNow() async throws {
        let api = TrainyAPI(baseURL: base, transport: StubTransport(Fixtures.envelope(Fixtures.runningTrain)))
        let (_, got) = try await api.trainReading(number: "12951")
        let read = try #require(got)
        #expect(read.stale == false)
        let now = Fixtures.date("2026-12-09T22:15:00+05:30")
        #expect(read.readingTime(now: now) == now)
        // A server without `readingAt` falls back to when it fetched.
        #expect(ResponseMeta(fetchedAt: Fixtures.date("2026-12-09T20:00:00+05:30"), readingAt: nil, stale: true).readingTime(now: now) == Fixtures.date("2026-12-09T20:00:00+05:30"))
    }

    @Test func aBareAnswerHasNoMeta() async throws {
        let api = TrainyAPI(baseURL: base, transport: StubTransport(Data(Fixtures.runningTrain.utf8)))
        let (train, meta) = try await api.trainReading(number: "12951")
        #expect(train.number == "12951")
        #expect(meta == nil)
    }

    func cancelledTrain() throws -> TrainDTO {
        let json = Fixtures.runningTrain.replacingOccurrences(of: #""status": "running""#, with: #""status": "cancelled""#)
        return try Fixtures.decode(TrainDTO.self, json)
    }

    @Test func aCancelledTripSaysSo() throws {
        let trip = TripBuilder.trip(train: try cancelledTrain(), pnr: nil, now: Fixtures.date("2026-12-09T22:10:00+05:30"))
        #expect(trip.isCancelled)
        #expect(!trip.hasArrived)
        let running = TripBuilder.trip(train: try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain), pnr: nil, now: Fixtures.date("2026-12-09T22:10:00+05:30"))
        #expect(!running.isCancelled)
    }

    @Test func aCancelledTripMovesToThePassportAfterItsDay() throws {
        let train = try cancelledTrain()
        // Due at New Delhi at 08:32 on the 10th.
        let during = Fixtures.date("2026-12-10T09:00:00+05:30")
        let after = Fixtures.date("2026-12-10T12:00:00+05:30")
        #expect(!TripBuilder.belongsInPassport(TripBuilder.trip(train: train, pnr: nil, now: during), train: train, now: during))
        let trip = TripBuilder.trip(train: train, pnr: nil, now: after)
        #expect(TripBuilder.belongsInPassport(trip, train: train, now: after))
        // And is kept there as a cancellation, not a journey made.
        #expect(TripBuilder.pastTrip(train: train, pnr: nil, now: after).cancelled == true)
    }

    @Test func aRunningTripStaysInMyTrains() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        #expect(!TripBuilder.belongsInPassport(TripBuilder.trip(train: train, pnr: nil, now: now), train: train, now: now))
    }

    @Test func noWakeUpAlarmForACancelledTrain() throws {
        // Overnight to New Delhi, reaching it at 08:32: normally worth an alarm.
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        let running = TripBuilder.trip(train: try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain), pnr: nil, now: now)
        #expect(WakeAlarm.fireDate(for: running, now: now) != nil)
        let cancelled = TripBuilder.trip(train: try cancelledTrain(), pnr: nil, now: now)
        #expect(WakeAlarm.fireDate(for: cancelled, now: now) == nil)
    }

    @Test func anAlarmAboutToRingIsKeptUnlessTheTrainIsCancelled() {
        let now = Fixtures.date("2026-12-10T07:40:00+05:30")
        let soon = now.addingTimeInterval(5 * 60)
        #expect(WakeAlarm.keeps(fire: soon, next: nil, cancelled: false, now: now))
        #expect(!WakeAlarm.keeps(fire: soon, next: nil, cancelled: true, now: now))
        // Ringing already: left alone.
        #expect(WakeAlarm.keeps(fire: now.addingTimeInterval(-30), next: nil, cancelled: true, now: now))
        // Moved by a delay: set again.
        #expect(!WakeAlarm.keeps(fire: now.addingTimeInterval(3600), next: now.addingTimeInterval(2 * 3600), cancelled: false, now: now))
        #expect(WakeAlarm.keeps(fire: now.addingTimeInterval(3600), next: now.addingTimeInterval(3660), cancelled: false, now: now))
    }
}

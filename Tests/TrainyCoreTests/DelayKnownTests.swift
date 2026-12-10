import Foundation
import Testing
@testable import TrainyCore

@Suite struct DelayKnownTests {
    private func past(_ number: String, delay: Int, unknown: Bool? = nil, cancelled: Bool? = nil) -> PastTrip {
        PastTrip(
            number: number, name: "Test Exp", fromCode: "CSMT", toCode: "AWB", fromCity: "Mumbai", toCity: "Sambhajinagar",
            date: "2026-12-0\(number.suffix(1))", distanceKm: 375, durationMinutes: 420, delayMinutes: delay, classCode: "CC",
            cancelled: cancelled, delayUnknown: unknown
        )
    }

    /// The running fixture with its live part taken out: what the provider
    /// sends for a run that is already over.
    private func timetableOnly() throws -> TrainDTO {
        var json = try #require(JSONSerialization.jsonObject(with: Data(Fixtures.runningTrain.utf8)) as? [String: Any])
        json["live"] = nil
        let data = try JSONSerialization.data(withJSONObject: json)
        return try Fixtures.decode(TrainDTO.self, String(decoding: data, as: UTF8.self))
    }

    @Test func aRunWithoutALiveReadingHasAnUnknownDelay() throws {
        let trip = TripBuilder.pastTrip(train: try timetableOnly(), pnr: nil, now: Fixtures.date("2026-12-11T10:00:00+05:30"))
        #expect(trip.delayUnknown == true)
        #expect(trip.delayMinutes == 0)
    }

    @Test func theLastDelaySeenLiveIsUsedWhenTheFinalReadingHasNone() throws {
        let trip = TripBuilder.pastTrip(train: try timetableOnly(), pnr: nil, now: Fixtures.date("2026-12-11T10:00:00+05:30"), seenDelay: 75)
        #expect(trip.delayUnknown == nil)
        #expect(trip.delayMinutes == 75)
    }

    @Test func arrivalDelayNeedsALiveReading() throws {
        #expect(TripBuilder.arrivalDelay(train: try timetableOnly(), toCode: "NDLS") == nil)
        let running = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        #expect(TripBuilder.arrivalDelay(train: running, toCode: "NDLS") == 0)
        #expect(TripBuilder.arrivalDelay(train: running, toCode: "RTM") == 2)
    }

    @Test func aTimetableOnlyReadingAfterArrivalTimeCountsAsArrived() throws {
        // The provider drops the live part once the run is over; the train must still reach the Passport.
        let trip = TripBuilder.trip(train: try timetableOnly(), pnr: nil, now: Fixtures.date("2026-12-10T12:00:00+05:30"))
        #expect(trip.hasArrived)
    }

    @Test func aRunSeenLiveKeepsItsDelay() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let trip = TripBuilder.pastTrip(train: train, pnr: nil, now: Fixtures.date("2026-12-11T10:00:00+05:30"))
        #expect(trip.delayUnknown == nil)
    }

    @Test func unknownDelaysAreLeftOutOfTheReport() {
        let report = DelayReport([past("11", delay: 90), past("12", delay: 0, unknown: true), past("13", delay: 0)])
        #expect(report.journeys == 2)
        #expect(report.unknown == 1)
        #expect(report.late == 1)
        #expect(report.latePercent == 50)
        #expect(report.bands.first { $0.label == "On Time" }?.count == 1)
    }

    @Test func aReportOfOnlyUnknownDelaysHasNoJourneys() {
        let report = DelayReport([past("11", delay: 0, unknown: true)])
        #expect(report.journeys == 0)
        #expect(report.unknown == 1)
        #expect(report.latePercent == 0)
    }

    @Test func cancelledTripsStillCount() {
        let report = DelayReport([past("11", delay: 0, unknown: true, cancelled: true), past("12", delay: 20)])
        #expect(report.journeys == 2)
        #expect(report.unknown == 0)
        #expect(report.bands.last?.count == 1)
    }

    @Test func passportDelayLeavesUnknownTripsOut() {
        let stats = Passport.stats([past("11", delay: 45, unknown: true), past("12", delay: 30)], year: nil)
        #expect(stats.delayHours == "30m")
    }

    @Test func oldSavedTripsWithoutTheFieldStillDecode() throws {
        let json = """
        {"number":"12071","name":"Jan Shatabdi","fromCode":"CSMT","toCode":"AWB","fromCity":"Mumbai","toCity":"Sambhajinagar",
         "date":"2026-12-01","distanceKm":375,"durationMinutes":400,"delayMinutes":0,"classCode":"CC"}
        """
        let trip = try JSONDecoder().decode(PastTrip.self, from: Data(json.utf8))
        #expect(trip.delayUnknown == nil)
    }
}

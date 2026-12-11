import Foundation
import Testing
@testable import TrainyCore

@Suite struct UnitsTests {
    private let fivePM = Fixtures.date("2026-12-09T17:00:00+05:30")
    private let justAfterMidnight = Fixtures.date("2026-12-10T00:25:00+05:30")

    @Test func formatsTimesBothWays() {
        #expect(IST.time(fivePM, clock: .twentyFour) == "17:00")
        #expect(IST.time(fivePM, clock: .twelve) == "5:00 pm")
        #expect(IST.time(justAfterMidnight, clock: .twentyFour) == "00:25")
        #expect(IST.time(justAfterMidnight, clock: .twelve) == "12:25 am")
        #expect(IST.time(Fixtures.date("2026-12-10T12:05:00+05:30"), clock: .twelve) == "12:05 pm")
    }

    @Test func formatsDistancesAndSpeedsBothWays() {
        #expect(Format.distance(km: 1386, unit: .km) == "1,386 km")
        #expect(Format.distance(km: 1386, unit: .miles) == "861 mi")
        #expect(Format.distance(km: 0, unit: .miles) == "0 mi")
        #expect(Format.speed(kmh: 118, unit: .km) == "118 km/h")
        #expect(Format.speed(kmh: 118, unit: .miles) == "73 mph")
    }

    @Test func defaultsTo24HourAndKm() {
        #expect(DisplayUnits.standard == DisplayUnits(clock: .twentyFour, distance: .km))
        #expect(DisplayUnits.standard.summary == "24-hour · km")
        #expect(DisplayUnits(clock: .twelve, distance: .miles).summary == "12-hour · miles")
    }

    @Test func keepsTheChoiceInUserDefaults() throws {
        let name = "trainy-units-test-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(DisplayUnits.read(from: defaults) == .standard)
        DisplayUnits(clock: .twelve, distance: .miles).write(to: defaults)
        #expect(DisplayUnits.read(from: defaults) == DisplayUnits(clock: .twelve, distance: .miles))
        defaults.set("furlongs", forKey: DisplayUnits.distanceKey)
        #expect(DisplayUnits.read(from: defaults).distance == .km)
    }

    @Test func tripRowsFollowTheChoice() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.confirmedPNR)
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")

        let metric = DisplayUnits.$scoped.withValue(.standard) { TripBuilder.trip(train: train, pnr: pnr, now: now) }
        #expect(metric.dep == "17:00")
        #expect(metric.distance == "1,386 km")
        #expect(metric.speed == "118 km/h")
        #expect(metric.stops.first?.time == "17:00")

        let imperial = DisplayUnits.$scoped.withValue(DisplayUnits(clock: .twelve, distance: .miles)) {
            TripBuilder.trip(train: train, pnr: pnr, now: now)
        }
        #expect(imperial.dep == "5:00 pm")
        #expect(imperial.arr == "8:32 am")
        #expect(imperial.distance == "861 mi")
        #expect(imperial.speed == "73 mph")
        #expect(imperial.stops.first?.time == "5:00 pm")
    }
}

@Suite struct CalendarPlanTests {
    @Test func titleAndNotes() {
        #expect(CalendarPlan.title(number: "12951", name: "Mumbai Rajdhani", fromCode: "MMCT", toCode: "NDLS")
            == "12951 Mumbai Rajdhani · MMCT to NDLS")
        let full = CalendarPlan.notes(fromStation: "Mumbai Central", toStation: "New Delhi", pnr: "852 463 1907", coach: "B4", berth: 23, berthType: "Side Lower")
        #expect(full == """
        Mumbai Central to New Delhi
        PNR 852 463 1907
        Coach B4, Berth 23 (Side Lower)
        Timetable times when this was added. Open Trainy for live running.
        """)
        let bare = CalendarPlan.notes(fromStation: "New Delhi", toStation: "KSR Bengaluru", pnr: "", coach: nil, berth: nil, berthType: nil)
        #expect(bare == "New Delhi to KSR Bengaluru\nTimetable times when this was added. Open Trainy for live running.")
    }

    @Test func draftUsesTheTimetableForTheTravellersOwnStops() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let now = Fixtures.date("2026-12-16T10:00:00+05:30")
        let trip = TripBuilder.trip(train: train, pnr: nil, now: now)
        let draft = try #require(CalendarPlan.draft(trip: trip, train: train))
        #expect(draft.tripID == "12628-2026-12-18")
        #expect(draft.title == "12628 Karnataka Express · NDLS to SBC")
        #expect(draft.start == Fixtures.date("2026-12-18T20:20:00+05:30"))
        #expect(draft.end == Fixtures.date("2026-12-20T13:40:00+05:30"))
        #expect(draft.location == "New Delhi")
        #expect(draft.url.absoluteString == "trainy://train/12628/2026-12-18")
    }

    @Test func draftKeepsScheduledTimesWhenRunningLate() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.confirmedPNR)
        let trip = TripBuilder.trip(train: train, pnr: pnr, now: Fixtures.date("2026-12-09T12:00:00+05:30"))
        let draft = try #require(CalendarPlan.draft(trip: trip, train: train))
        #expect(draft.start == Fixtures.date("2026-12-09T17:00:00+05:30"))
        #expect(draft.end == Fixtures.date("2026-12-10T08:32:00+05:30"))
        #expect(draft.notes.contains("PNR 852 463 1907"))
        #expect(draft.notes.contains("Coach B4, Berth 23 (Side Lower)"))
    }

    @Test func addsOnlyTrainsNotYetLeftAndNotAddedBefore() {
        let now = Fixtures.date("2026-12-10T09:00:00+05:30")
        func draft(_ id: String, hoursFromNow: Double) -> CalendarEventDraft {
            CalendarEventDraft(
                tripID: id, title: id, start: now.addingTimeInterval(hoursFromNow * 3600),
                end: now.addingTimeInterval((hoursFromNow + 5) * 3600), location: "", notes: "",
                url: URL(string: "trainy://train/1/2")!
            )
        }
        let drafts = [
            draft("12951-2026-12-09", hoursFromNow: -16),   // already left
            draft("12628-2026-12-18", hoursFromNow: 200),   // added before
            draft("12302-2026-12-11", hoursFromNow: 30),
            draft("12302-2026-12-11", hoursFromNow: 30),    // the same train twice
        ]
        let pending = CalendarPlan.pending(drafts, added: ["12628-2026-12-18"], now: now)
        #expect(pending.map(\.tripID) == ["12302-2026-12-11"])
    }

    @Test func forgetsTripsLongPast() {
        let added: Set<String> = ["12951-2026-12-09", "12628-2026-08-01", "odd"]
        #expect(CalendarPlan.prune(added, today: "2026-12-10") == ["12951-2026-12-09", "odd"])
    }
}

@Suite struct TicketTextTests {
    @Test func readsAnIRCTCSMS() {
        let sms = "PNR:8524631907,TRN:12951,DOJ:09-12-26,3A,MMCT-NDLS,Dep:17:00,\nAarav,B4 23,\nFare:3085,SC+PG:35.4\nCustomer care 14646"
        #expect(TicketText.pnrs(in: sms) == ["8524631907"])
    }

    @Test func readsAnEmailWithGroupedDigitsAndAPhoneNumber() {
        let email = """
        Booking confirmed. PNR No. : 852 463 1907
        Train No./Name: 12951 / MUMBAI RAJDHANI
        Contact: 9834547140
        """
        #expect(TicketText.pnrs(in: email) == ["8524631907"])
    }

    @Test func findsSeveralBookingsOnceEach() {
        let text = "PNR 8524631907 confirmed. PNR-6312084475 waitlisted. Again: pnr 8524631907"
        #expect(TicketText.pnrs(in: text) == ["8524631907", "6312084475"])
    }

    @Test func withoutTheWordPNRTakesStandaloneTenDigitNumbersButNotPhones() {
        let text = "Your booking 2457719036 for 18 Dec. Mob: 9834547140. Ref 123456789012."
        #expect(TicketText.pnrs(in: text) == ["2457719036"])
    }

    @Test func ignoresNumbersOfTheWrongLength() {
        #expect(TicketText.pnrs(in: "PNR 85246319").isEmpty)
        #expect(TicketText.pnrs(in: "PNR 852463190712").isEmpty)
        #expect(TicketText.pnrs(in: "Nothing to see here").isEmpty)
        // "PNR" inside another word is not the label.
        #expect(TicketText.pnrs(in: "XPNR 12345 and 2457719036") == ["2457719036"])
    }
}

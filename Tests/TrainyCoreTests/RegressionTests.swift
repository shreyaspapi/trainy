import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import TrainyCore

// Each test here pins down a bug that was found in review, so it stays fixed.

@Suite struct SegmentTests {
    let now = Fixtures.date("2026-12-09T22:10:00+05:30")

    /// A friend who got off at Vadodara has arrived, even though the train runs on to Delhi.
    @Test func friendOnPartOfTheRouteArrivesAtTheirStop() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let friend = TripBuilder.friend(id: "f", name: "Priya Nair", fromCode: "MMCT", toCode: "BRC", train: train, now: now)
        #expect(!friend.travelling)
        #expect(friend.status == "Arrived")
        #expect(friend.train == "12951 Mumbai Rajdhani · Arrived")
        #expect(friend.fromCode == "MMCT")
        #expect(friend.toCode == "BRC")
        #expect(friend.arr == "21:04")
        #expect(friend.fromCoordinate == Coordinate(latitude: 18.97, longitude: 72.82))
        #expect(friend.toCoordinate == Coordinate(latitude: 22.31, longitude: 73.18))
        // The whole line is still drawn; only the pins mark their own stops.
        #expect(friend.route.count == 5)
    }

    /// A friend boarding at Ratlam is not travelling yet while the train is still short of it.
    @Test func friendNotYetBoardedIsNotTravelling() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let friend = TripBuilder.friend(id: "f", name: "Rohan", fromCode: "RTM", toCode: "NDLS", train: train, now: now)
        #expect(!friend.travelling)
        #expect(friend.status.hasPrefix("in "))
        #expect(friend.dep == "00:28")
    }

    @Test func cancelledFriendTrainIsMarkedBad() throws {
        let json = Fixtures.upcomingTrain.replacingOccurrences(of: "\"not_started\"", with: "\"cancelled\"")
        let train = try Fixtures.decode(TrainDTO.self, json)
        let friend = TripBuilder.friend(id: "f", name: "Aarav Mehta", fromCode: "NDLS", toCode: "SBC", train: train, now: now)
        #expect(friend.status == "Cancelled")
        #expect(friend.kind == .bad)
        #expect(friend.train == "12628 Karnataka Express · Cancelled")
        #expect(!friend.travelling)
    }

    @Test func tripBetweenTwoCodesMatchesATicketForThem() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.midRoutePNR)
        let byCodes = TripBuilder.trip(train: train, fromCode: "BRC", toCode: "RTM", pnr: nil, now: now)
        let byTicket = TripBuilder.trip(train: train, pnr: pnr, now: now)
        #expect(byCodes.fromCode == byTicket.fromCode)
        #expect(byCodes.toCode == byTicket.toCode)
        #expect(byCodes.isLive && byTicket.isLive)
        #expect(byCodes.distance == byTicket.distance)
        // Codes that are not on the route, or in the wrong order, fall back to the whole train.
        #expect(TripBuilder.trip(train: train, fromCode: "RTM", toCode: "BRC", pnr: nil, now: now).fromCode == "MMCT")
        #expect(TripBuilder.trip(train: train, fromCode: "XYZ", toCode: nil, pnr: nil, now: now).toCode == "NDLS")
    }

    @Test func endsOfATrain() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let ends = TripBuilder.ends(of: train, fromCode: "brc", toCode: "rtm")
        #expect(ends.origin?.code == "BRC")
        #expect(ends.dest?.code == "RTM")
        let whole = TripBuilder.ends(of: train, fromCode: nil, toCode: nil)
        #expect(whole.origin?.code == "MMCT")
        #expect(whole.dest?.code == "NDLS")
    }

    /// A Passport record for a ticket covering part of the route measures only that part.
    @Test func pastTripForPartOfTheRoute() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.midRoutePNR)
        let record = TripBuilder.pastTrip(train: train, pnr: pnr, now: Fixtures.date("2026-12-10T09:00:00+05:30"))
        #expect(record.fromCode == "BRC")
        #expect(record.toCode == "RTM")
        #expect(record.distanceKm == 653 - 392)
        // Vadodara 21:06 to Ratlam 00:25.
        #expect(record.durationMinutes == 199)
        #expect(record.delayMinutes == 2)
    }

    /// An origin the server gives only an arrival time for still yields a
    /// duration from the stop times, as `trip` does, not the train's rough figure.
    @Test func pastTripDurationFallsBackToTheOnlyTimesAStopHas() throws {
        let json = Fixtures.runningTrain
            .replacingOccurrences(of: #""scheduledArrival": null, "scheduledDeparture": "2026-12-09T17:00:00+05:30""#,
                                  with: #""scheduledArrival": "2026-12-09T17:00:00+05:30", "scheduledDeparture": null"#)
            .replacingOccurrences(of: #""durationMinutes": 932"#, with: #""durationMinutes": 900"#)
        let record = TripBuilder.pastTrip(train: try Fixtures.decode(TrainDTO.self, json), pnr: nil, now: now)
        #expect(record.durationMinutes == 932)
    }
}

@Suite struct LateNotStartedTests {
    /// Two hours past its scheduled arrival the server still says the train
    /// has not started: it is badly late, not arrived.
    @Test func severelyDelayedNotStartedTrainIsNotArrived() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let now = Fixtures.date("2026-12-20T15:40:00+05:30")
        let trip = TripBuilder.trip(train: train, pnr: nil, now: now)
        #expect(!trip.hasArrived)
        #expect(!trip.isLive)
        #expect(trip.countdownSmall != "ARRIVED")

        let state = TrainLiveState.make(train: train, fromCode: nil, toCode: nil, now: now)
        #expect(state.status == .upcoming)
    }

    /// A day after it should have arrived, with the live feed never catching
    /// up, the trip is taken as over so it can move to the Passport.
    @Test func notStartedTrainLongPastArrivalCountsAsArrived() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let now = Fixtures.date("2026-12-21T14:00:00+05:30")
        #expect(TripBuilder.trip(train: train, pnr: nil, now: now).hasArrived)
        #expect(TrainLiveState.make(train: train, fromCode: nil, toCode: nil, now: now).status == .arrived)
    }

    /// With no live data at all the old rule stands: past the arrival time means arrived.
    @Test func trainWithoutLiveDataArrivesOnSchedule() throws {
        let json = """
        { "number": "12628", "name": "Karnataka Express", "date": "2026-12-18",
          "from": { "code": "NDLS", "name": "New Delhi" }, "to": { "code": "SBC", "name": "KSR Bengaluru" },
          "distanceKm": 2392, "durationMinutes": 2480,
          "stops": [
            { "code": "NDLS", "name": "New Delhi", "lat": 28.64, "lon": 77.22, "distanceKm": 0, "day": 1,
              "scheduledArrival": null, "scheduledDeparture": "2026-12-18T20:20:00+05:30",
              "expectedArrival": null, "expectedDeparture": null, "delayMinutes": null, "platform": "5", "status": "upcoming" },
            { "code": "SBC", "name": "KSR Bengaluru", "lat": 12.98, "lon": 77.57, "distanceKm": 2392, "day": 3,
              "scheduledArrival": "2026-12-20T13:40:00+05:30", "scheduledDeparture": null,
              "expectedArrival": null, "expectedDeparture": null, "delayMinutes": null, "platform": "8", "status": "upcoming" }
          ],
          "route": [], "live": null, "formation": [] }
        """
        let train = try Fixtures.decode(TrainDTO.self, json)
        #expect(train.live == nil)
        #expect(TripBuilder.trip(train: train, pnr: nil, now: Fixtures.date("2026-12-20T15:40:00+05:30")).hasArrived)
        #expect(!TripBuilder.trip(train: train, pnr: nil, now: Fixtures.date("2026-12-20T13:00:00+05:30")).hasArrived)
    }

    @Test func runningTrainWithoutStopsIsRunning() throws {
        let json = """
        { "number": "00000", "name": "Unknown", "date": "2026-12-09",
          "from": { "code": "A", "name": "A" }, "to": { "code": "B", "name": "B" },
          "distanceKm": null, "durationMinutes": null, "stops": [], "route": [],
          "live": { "status": "running", "lat": null, "lon": null, "speedKmh": null, "delayMinutes": 12,
                    "lastStationCode": null, "nextStationCode": null, "description": null, "updatedAt": null },
          "formation": [] }
        """
        let train = try Fixtures.decode(TrainDTO.self, json)
        let state = TrainLiveState.make(train: train, fromCode: nil, toCode: nil, now: Date())
        #expect(state.status == .running)
        #expect(state.delayMinutes == 12)
    }
}

@Suite struct PassportCancelledTests {
    private func trip(_ number: String, date: String, km: Int, minutes: Int, to: String = "NDLS", cancelled: Bool? = nil) -> PastTrip {
        PastTrip(number: number, name: "Train \(number)", fromCode: "MMCT", toCode: to, fromCity: "Mumbai", toCity: "New Delhi",
                 date: date, distanceKm: km, durationMinutes: minutes, delayMinutes: 0, classCode: "3A", cancelled: cancelled)
    }

    @Test func cancelledTripsCountTowardsNothing() {
        let trips = [
            trip("12951", date: "2026-07-08", km: 1386, minutes: 932),
            trip("12951", date: "2026-08-14", km: 1386, minutes: 932, cancelled: true),
            trip("12627", date: "2026-11-23", km: 2392, minutes: 2480, to: "SBC", cancelled: true),
        ]
        let stats = Passport.stats(trips, year: nil)
        #expect(stats.trips == "1")
        #expect(stats.distance == "1,386 km")
        #expect(stats.time == Format.span(minutes: 932))
        #expect(stats.stations == "2")
        #expect(stats.states == "2")
        #expect(stats.topTrainTrips == "1 trip")

        let insights = Passport.insights(trips)
        #expect(insights.trips == 1)
        #expect(insights.distanceKm == 1386)
        #expect(insights.longest?.date == "2026-07-08")
        #expect(insights.stationTrail == ["MMCT", "NDLS"])
        #expect(Passport.travelled(trips).count == 1)
    }
}

@Suite struct BoardSortingTests {
    @Test func rowsCarryTheirScheduledTime() throws {
        let rows = TripBuilder.board(try Fixtures.decode(BoardDTO.self, Fixtures.board), arrivals: false)
        #expect(rows.allSatisfy { $0.scheduledTime != nil })
        #expect(rows[0].scheduledTime == Fixtures.date("2026-12-09T16:25:00+05:30"))
    }

    /// At 22:30 a train due at 00:15 comes after one due at 22:45, which the clock text alone gets backwards.
    @Test func rowsAcrossMidnightSortByDateNotClockText() throws {
        let json = Fixtures.board
            .replacingOccurrences(of: "2026-12-09T16:25:00+05:30", with: "2026-12-10T00:15:00+05:30")
            .replacingOccurrences(of: "2026-12-09T17:15:00+05:30", with: "2026-12-09T22:45:00+05:30")
            .replacingOccurrences(of: "2026-12-09T17:40:00+05:30", with: "2026-12-09T23:10:00+05:30")
        let rows = TripBuilder.board(try Fixtures.decode(BoardDTO.self, json), arrivals: false)
        let byText = rows.sorted { $0.time < $1.time }
        let byDate = rows.sorted { ($0.scheduledTime ?? .distantPast) < ($1.scheduledTime ?? .distantPast) }
        #expect(byText.first?.time == "00:15")
        #expect(byDate.last?.time == "00:15")
        #expect(byDate.first?.time == "16:50")
    }
}

@Suite struct DeepLinkTests {
    @Test func oddCharactersMakeALinkInsteadOfCrashing() {
        let ref = PushTripRef(trainNumber: "12 951", date: "2026-12-09 x")
        let url = ref.url
        #expect(url.scheme == "trainy")
        #expect(url.host == "train")
        #expect(url.absoluteString == "trainy://train/12%20951/2026-12-09%20x")
        #expect(PushTripRef(url: url) == ref)
    }

    @Test func plainLinkIsUnchanged() {
        let ref = PushTripRef(trainNumber: "12951", date: "2026-12-09")
        #expect(ref.url.absoluteString == "trainy://train/12951/2026-12-09")
    }
}

@Suite struct CancellationTests {
    let base = URL(string: "https://api.example.test")!

    @Test func cancelledRequestIsNotReportedAsOffline() async {
        let transport = StubTransport()
        transport.failure = URLError(.cancelled)
        do {
            _ = try await TrainyAPI(baseURL: base, transport: transport).health()
            Issue.record("Expected an error")
        } catch is CancellationError {
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }

    @Test func taskCancellationPassesThrough() async {
        let transport = StubTransport()
        transport.failure = CancellationError()
        do {
            _ = try await TrainyAPI(baseURL: base, transport: transport).train(number: "12951")
            Issue.record("Expected an error")
        } catch is CancellationError {
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }

    @Test func otherNetworkFailuresAreStillOffline() async {
        let transport = StubTransport()
        transport.failure = URLError(.timedOut)
        do {
            _ = try await TrainyAPI(baseURL: base, transport: transport).health()
            Issue.record("Expected an error")
        } catch let error as APIError {
            #expect(error.kind == .offline)
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }
}

@Suite struct ShortNameTests {
    @Test func superfastSuffixIsDroppedWhole() {
        #expect(Format.shortTrainName("Konark SF Express") == "Konark")
        #expect(Format.shortTrainName("Karnataka Express") == "Karnataka")
        #expect(Format.shortTrainName("Udyan Exp") == "Udyan")
        #expect(Format.shortTrainName("Udyan Exp.") == "Udyan")
        #expect(Format.shortTrainName("Express") == "Express")
    }
}

/// From the December 2026 iOS audit.
@Suite struct AuditTests {
    let now = Fixtures.date("2026-12-09T22:10:00+05:30")

    /// A booking may only fall back to an undated run when that run is the
    /// booked one: same boarding station, same day.
    @Test func undatedRunStandsInOnlyForTheBookedDay() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        #expect(TripBuilder.run(train, leaves: "MMCT", on: "2026-12-09"))
        // Ratlam is reached after midnight, on day 2 of the run.
        #expect(TripBuilder.run(train, leaves: "RTM", on: "2026-12-10"))
        #expect(!TripBuilder.run(train, leaves: "RTM", on: "2026-12-09"))
        // Today's train for a ticket on another day, or for a station it doesn't call at.
        #expect(!TripBuilder.run(train, leaves: "MMCT", on: "2026-12-16"))
        #expect(!TripBuilder.run(train, leaves: "BPL", on: "2026-12-09"))
    }

    /// Two trains added for the same friend make one row: the one on its way first.
    @Test func friendWithTwoTrainsShowsTheRunningOne() throws {
        let running = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let upcoming = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let trips = [
            TripBuilder.trip(train: upcoming, fromCode: nil, toCode: nil, pnr: nil, now: now),
            TripBuilder.trip(train: running, fromCode: nil, toCode: nil, pnr: nil, now: now),
        ]
        #expect(TripBuilder.shownFriendTrip(trips) == 1)
        #expect(TripBuilder.shownFriendTrip([]) == nil)
        #expect(TripBuilder.friendKey("  Maa ") == TripBuilder.friendKey("maa"))
    }

    /// Nothing on its way: the next train to leave, not the one that arrived.
    @Test func friendWithNoTrainRunningShowsTheNextOne() throws {
        let running = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let upcoming = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let trips = [
            // Got off at Vadodara, so this one has arrived though the train runs on.
            TripBuilder.trip(train: running, fromCode: "MMCT", toCode: "BRC", pnr: nil, now: now),
            TripBuilder.trip(train: upcoming, fromCode: nil, toCode: nil, pnr: nil, now: now),
        ]
        #expect(trips[0].hasArrived)
        #expect(TripBuilder.shownFriendTrip(trips) == 1)
        // Only arrived ones left: the one that arrived last.
        #expect(TripBuilder.shownFriendTrip([trips[0]]) == 0)
    }

    @Test func oneHourLostIsSingular() {
        func stats(_ hours: String) -> PassportStats {
            PassportStats(title: "", trips: "1", tripsNote: "", distance: "", distanceNote: "", time: "", stations: "", states: "",
                          delayHours: hours, delayNote: "", topTrain: "", topTrainTrips: "")
        }
        #expect(Passport.delayLabel(stats("1")) == "hour lost to delays")
        #expect(Passport.delayLabel(stats("3")) == "hours lost to delays")
        #expect(Passport.delayLabel(stats("45m")) == "lost to delays")
    }
}

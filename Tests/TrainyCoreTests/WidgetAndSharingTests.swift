import Foundation
import Testing
@testable import TrainyCore

@Suite struct WidgetLinesTests {
    static let info = TrainActivityAttributes(
        trainNumber: "12951", trainName: "Mumbai Rajdhani", date: "2026-12-09",
        fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi"
    )
    /// 17:00 IST on 9 Dec 2026.
    static let departure = IST.date(isoDay: "2026-12-09")!.addingTimeInterval(17 * 3600)
    static let arrival = departure.addingTimeInterval((15 * 60 + 32) * 60)

    static func state(_ status: TrainLiveState.Status, next: String? = "Ratlam Jn", nextAt: Date? = nil, delay: Int = 0, platform: String? = "3", progress: Double = 0.4) -> TrainLiveState {
        TrainLiveState(
            status: status, delayMinutes: delay, nextStopName: next,
            nextStopArrival: (nextAt ?? departure.addingTimeInterval(7 * 3600 + 25 * 60)).timeIntervalSince1970,
            destinationArrival: arrival.timeIntervalSince1970, platform: platform, progress: progress, updatedAt: 0
        )
    }

    @Test func runningTrainReadsLikeTheDepartureBoard() {
        let now = arrivalMinus(minutes: 10 * 60 + 22)
        let lines = WidgetLines(info: Self.info, state: Self.state(.running), departure: Self.departure.timeIntervalSince1970, now: now)
        #expect(lines.phase == .running)
        #expect(lines.status == "On time")
        #expect(lines.countdownLabel == "Arrives in")
        #expect(lines.countdown == "10h 22m")
        #expect(lines.departureLine == "Left 17:00")
        #expect(lines.arrivalLine == "Arrives 08:32")
        #expect(lines.stopLabel == "Next stop")
        #expect(lines.stop == "Ratlam Jn 00:25")
        #expect(lines.nextLine == "Next Ratlam Jn 00:25")
        #expect(lines.platformLine == "Platform 3 · in 10h 22m")
        #expect(lines.progress == 0.4)
    }

    @Test func nextStopThatIsYoursShowsJustItsName() {
        let state = Self.state(.running, next: "New Delhi", nextAt: Self.arrival, progress: 0.97)
        let lines = WidgetLines(info: Self.info, state: state, departure: nil, now: arrivalMinus(minutes: 14))
        #expect(lines.stop == "New Delhi")
        #expect(lines.countdown == "14m")
        #expect(lines.departureLine == "")
        #expect(lines.nextLine == "Next New Delhi")
    }

    @Test func beforeDepartureCountsToLeaving() {
        let now = Self.departure.addingTimeInterval(-(42 * 3600))
        let state = Self.state(.upcoming, next: "Mumbai Central", nextAt: Self.departure, platform: "5", progress: 0)
        let lines = WidgetLines(info: Self.info, state: state, departure: Self.departure.timeIntervalSince1970, now: now)
        #expect(lines.phase == .upcoming)
        #expect(lines.countdownLabel == "Leaves in")
        #expect(lines.countdown == "1d 18h")
        #expect(lines.departureLine == "Leaves 17:00")
        #expect(lines.stopLabel == "Boarding")
        #expect(lines.stop == "Mumbai Central")
        #expect(lines.platformLine == "Platform 5 · in 1d 18h")
    }

    @Test func anOldReadingAfterDepartureCountsAsOnTheWay() {
        let now = Self.departure.addingTimeInterval(3600)
        let state = Self.state(.upcoming, next: "Mumbai Central", nextAt: Self.departure, progress: 0)
        let lines = WidgetLines(info: Self.info, state: state, departure: Self.departure.timeIntervalSince1970, now: now)
        #expect(lines.phase == .running)
        #expect(lines.countdownLabel == "Arrives in")
        #expect(lines.stop == "New Delhi")
        #expect(lines.progress == 0)
    }

    @Test func arrivedAndCancelled() {
        let after = Self.arrival.addingTimeInterval(600)
        let arrived = WidgetLines(info: Self.info, state: Self.state(.arrived, progress: 1), departure: nil, now: after)
        #expect(arrived.status == "Arrived")
        #expect(arrived.countdown == "–")
        #expect(arrived.arrivalLine == "Arrived 08:32")
        #expect(arrived.platformLine == "Platform 3 · Arrived")
        #expect(arrived.progress == 1)

        let cancelled = WidgetLines(info: Self.info, state: Self.state(.cancelled, platform: nil), departure: nil, now: after)
        #expect(cancelled.status == "Cancelled")
        #expect(cancelled.arrivalLine == "Not running")
        #expect(cancelled.platformLine == "Cancelled")
    }

    @Test func dueNowSaysSo() {
        let lines = WidgetLines(info: Self.info, state: Self.state(.running, platform: nil), departure: nil, now: Self.arrival.addingTimeInterval(20))
        #expect(lines.countdown == "Now")
        #expect(lines.platformLine == "Arriving now")
    }

    private func arrivalMinus(minutes: Int) -> Date {
        Self.arrival.addingTimeInterval(-Double(minutes) * 60)
    }
}

@Suite struct WidgetSnapshotListTests {
    static func train(_ number: String, departure: Double, arrival: Double, status: TrainLiveState.Status) -> WidgetTrain {
        WidgetTrain(
            info: TrainActivityAttributes(trainNumber: number, trainName: "T", date: "2026-12-09", fromCode: "A", toCode: "B", fromName: "A", toName: "B"),
            departure: departure,
            state: TrainLiveState(status: status, delayMinutes: 0, nextStopName: nil, nextStopArrival: nil,
                                  destinationArrival: arrival, platform: nil, progress: 0, updatedAt: 0)
        )
    }

    @Test func laterTrainsLeaveOutTheOneShownAndFinishedOnes() {
        let now = 1_000_000.0
        let snapshot = WidgetSnapshot(trains: [
            Self.train("12302", departure: now + 42 * 3600, arrival: now + 59 * 3600, status: .upcoming),
            Self.train("12951", departure: now - 3600, arrival: now + 10 * 3600, status: .running),
            Self.train("12628", departure: now + 9 * 86400, arrival: now + 10 * 86400, status: .upcoming),
            Self.train("11111", departure: now - 86400, arrival: now - 50000, status: .arrived),
        ], writtenAt: now)
        let date = Date(timeIntervalSince1970: now)
        #expect(snapshot.current(at: date)?.info.trainNumber == "12951")
        #expect(snapshot.remaining(at: date).map(\.info.trainNumber) == ["12951", "12302", "12628"])
        #expect(snapshot.later(at: date, limit: 2).map(\.info.trainNumber) == ["12302", "12628"])
        #expect(snapshot.later(at: date, limit: 1).map(\.info.trainNumber) == ["12302"])
    }

    @Test func timelineRedrawsEveryMinuteAtFirst() {
        let now = Date(timeIntervalSince1970: 1_000_030)
        let event = now.timeIntervalSince1970 + 7 * 3600 + 17
        let dates = WidgetSnapshot.timelineDates(from: now, events: [event, now.timeIntervalSince1970 - 5, now.timeIntervalSince1970 + 13 * 3600])
        #expect(dates.first == now)
        #expect(dates[1].timeIntervalSince1970 == 1_000_020 + 60)
        #expect(dates.contains(Date(timeIntervalSince1970: event)))
        #expect(!dates.contains(Date(timeIntervalSince1970: now.timeIntervalSince1970 + 13 * 3600)))
        #expect(dates == dates.sorted())
        #expect(dates.count < 160)
    }

    @Test func oldSnapshotsWithoutABookingStillDecode() throws {
        let json = """
        {"trains":[{"info":{"trainNumber":"12951","trainName":"Mumbai Rajdhani","date":"2026-12-09","fromCode":"MMCT","toCode":"NDLS","fromName":"Mumbai Central","toName":"New Delhi"},
        "departure":1797000000,"state":{"status":"upcoming","delayMinutes":0,"destinationArrival":1797050000,"progress":0,"updatedAt":0}}],"writtenAt":1797000000}
        """
        let snapshot = try JSONDecoder().decode(WidgetSnapshot.self, from: Data(json.utf8))
        #expect(snapshot.trains.first?.booking == nil)
        #expect(snapshot.trains.first?.info.departure == nil)
    }
}

@Suite struct PassportSharingTests {
    static let summary = SharePassportDTO(
        updatedAt: "2026-11-23T00:00:00+05:30",
        firstTrip: "2025-03-03",
        periods: [
            PassportPeriodDTO(key: "all", trips: 24, distanceKm: 18420, minutes: 19000, stations: 41, states: 14, overnight: 6, delayedTrips: 5, delayMinutes: 472, knownDelays: 7),
            PassportPeriodDTO(key: "2026", trips: 20, distanceKm: 15000, minutes: 15000, stations: 30, states: 10, overnight: 5, delayedTrips: 4, delayMinutes: 300, knownDelays: 6),
        ],
        stationCodes: ["MMCT", "NDLS"],
        recent: [PassportRecentDTO(month: "2026-11", trainNumber: "12951", trainName: "Mumbai Rajdhani", fromCode: "MMCT", toCode: "NDLS", delayMinutes: 19, cancelled: false)]
    )

    @Test func everythingByDefault() {
        #expect(PassportSharing.standard.applied(to: Self.summary) == Self.summary)
        #expect(PassportSharing.standard.summary == "Friends")
    }

    @Test func onlyMeSendsNothing() {
        let sharing = PassportSharing(audience: .onlyMe)
        #expect(sharing.applied(to: Self.summary) == nil)
        #expect(sharing.summary == "Only me")
        #expect(PassportSharing(stats: false, pastTrips: false).applied(to: Self.summary) == nil)
    }

    @Test func eachPartCanBeLeftOut() throws {
        let noDelays = try #require(PassportSharing(delays: false).applied(to: Self.summary))
        #expect(noDelays.periods.allSatisfy { $0.delayMinutes == 0 && $0.delayedTrips == 0 && $0.knownDelays == 0 })
        #expect(noDelays.periods.first?.distanceKm == 18420)
        #expect(noDelays.recent.first?.delayMinutes == nil)

        let noTrips = try #require(PassportSharing(pastTrips: false).applied(to: Self.summary))
        #expect(noTrips.recent.isEmpty)
        #expect(noTrips.periods.count == 2)

        let noStats = try #require(PassportSharing(stats: false).applied(to: Self.summary))
        #expect(noStats.periods.isEmpty)
        #expect(noStats.stationCodes.isEmpty)
        #expect(noStats.firstTrip == nil)
        #expect(noStats.recent.count == 1)

        let offBoard = try #require(PassportSharing(leaderboard: false).applied(to: Self.summary))
        #expect(offBoard.hideFromLeaderboards == true)
    }

    @Test func leaderboardFlagIsSentOnlyWhenSet() throws {
        let plain = try JSONSerialization.jsonObject(with: JSONEncoder().encode(Self.summary)) as? [String: Any]
        #expect(plain?["hideFromLeaderboards"] == nil)
        var hidden = Self.summary
        hidden.hideFromLeaderboards = true
        let flagged = try JSONSerialization.jsonObject(with: JSONEncoder().encode(hidden)) as? [String: Any]
        #expect(flagged?["hideFromLeaderboards"] as? Bool == true)
    }

    @Test func onlyMeRemovesThePassportOnTheServer() throws {
        let request = ShareRequest(name: "Shreyas", trips: [], passport: nil, removesPassport: true)
        let data = try JSONEncoder().encode(request)
        let object = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(object.keys.contains("passport"))
        #expect(object["passport"] is NSNull)
        // Kept on the phone as the last request sent, and read back the same.
        #expect(try JSONDecoder().decode(ShareRequest.self, from: data) == request)

        let keep = try JSONSerialization.jsonObject(with: JSONEncoder().encode(ShareRequest(name: "Shreyas", trips: []))) as? [String: Any]
        #expect(keep?.keys.contains("passport") == false)
        let full = ShareRequest(name: "Shreyas", trips: [], passport: Self.summary)
        #expect(try JSONDecoder().decode(ShareRequest.self, from: JSONEncoder().encode(full)) == full)
    }
}

@Suite struct PassportLeaderboardTests {
    static func passport(_ km: Double, trips: Int, year: Int = 2026) -> SharePassportDTO {
        SharePassportDTO(
            updatedAt: "2026-11-23T00:00:00+05:30", firstTrip: "2026-01-01",
            periods: [
                PassportPeriodDTO(key: "all", trips: trips + 3, distanceKm: km + 1000, minutes: 0, stations: 0, states: 0, overnight: 0, delayedTrips: 0, delayMinutes: 0, knownDelays: 0),
                PassportPeriodDTO(key: String(year), trips: trips, distanceKm: km, minutes: 0, stations: 0, states: 0, overnight: 0, delayedTrips: 0, delayMinutes: 0, knownDelays: 0),
            ],
            stationCodes: [], recent: []
        )
    }

    static let me = PassportPeriodDTO(key: "2026", trips: 24, distanceKm: 18420, minutes: 0, stations: 0, states: 0, overnight: 0, delayedTrips: 0, delayMinutes: 0, knownDelays: 0)

    @Test func rankedByDistanceWithYouAmongThem() {
        let rows = PassportLeaderboard.rows(me: Self.me, friends: [
            .init(id: "PN", name: "Priya Nair", passport: Self.passport(9870, trips: 14)),
            .init(id: "AM", name: "Aarav Mehta", passport: Self.passport(21300, trips: 31)),
            .init(id: "RG", name: "Rohan Gupta", passport: Self.passport(4150, trips: 6)),
        ], year: 2026)
        #expect(rows.map(\.name) == ["Aarav", "You", "Priya", "Rohan"])
        #expect(rows.map(\.rank) == [1, 2, 3, 4])
        #expect(rows[0].share == 1)
        #expect(abs(rows[1].share - 18420.0 / 21300.0) < 0.0001)
        #expect(rows[1].isMe)
        #expect(rows[2].tripsText == "14 trips")
    }

    @Test func friendsWithoutAPassportAreLeftOut() {
        var hidden = Self.passport(30000, trips: 40)
        hidden.hideFromLeaderboards = true
        var statsOff = Self.passport(1, trips: 1)
        statsOff.periods = []
        let rows = PassportLeaderboard.rows(me: nil, friends: [
            .init(id: "A", name: "A", passport: nil),
            .init(id: "B", name: "B", passport: hidden),
            .init(id: "C", name: "C", passport: statsOff),
        ], year: 2026)
        #expect(rows.isEmpty)
    }

    @Test func aQuietYearCountsAsZero() {
        let rows = PassportLeaderboard.rows(me: nil, friends: [
            .init(id: "AM", name: "Aarav", passport: Self.passport(500, trips: 1, year: 2025)),
        ], year: 2026)
        #expect(rows.count == 2)
        #expect(rows.allSatisfy { $0.distanceKm == 0 && $0.share == 0 })
        #expect(rows.first?.isMe == true)
    }
}

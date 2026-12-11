import Foundation
import Testing
@testable import TrainyCore

@Suite struct FriendPassportTests {
    private func past(_ date: String, number: String = "12951", from: String = "MMCT", to: String = "NDLS", km: Int = 1384, minutes: Int = 960, delay: Int = 0, unknown: Bool? = nil, cancelled: Bool? = nil) -> PastTrip {
        PastTrip(
            number: number, name: "Rajdhani Exp", fromCode: from, toCode: to, fromCity: "Mumbai", toCity: "New Delhi",
            date: date, distanceKm: km, durationMinutes: minutes, delayMinutes: delay, classCode: "3A",
            cancelled: cancelled, delayUnknown: unknown
        )
    }

    private func json(_ value: some Encodable) throws -> [String: Any] {
        try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any])
    }

    // MARK: Summary

    @Test func summaryHasAllTimeAndEachYear() {
        let summary = Passport.summary([
            past("2025-06-01", delay: 30),
            past("2026-01-10", from: "NDLS", to: "MMCT", delay: 0),
            past("2026-03-02", number: "12002", from: "NDLS", to: "BPL", km: 700, minutes: 480, unknown: true),
        ])
        #expect(summary.periods.map(\.key) == ["all", "2026", "2025"])
        #expect(summary.years == [2026, 2025])
        let all = summary.period(nil)
        #expect(all?.trips == 3)
        #expect(all?.knownDelays == 2)
        #expect(all?.delayedTrips == 1)
        #expect(all?.delayMinutes == 30)
        #expect(summary.period(2026)?.trips == 2)
        #expect(summary.firstTrip == "2025-06-01")
        #expect(summary.updatedAt == "2026-03-02T00:00:00+05:30")
        // Consecutive repeats are dropped from the trail.
        #expect(summary.stationCodes == ["MMCT", "NDLS", "MMCT", "NDLS", "BPL"])
    }

    @Test func recentIsNewestFirstWithMonthOnly() {
        let summary = Passport.summary([past("2026-01-10"), past("2026-03-02", delay: 12, cancelled: true)])
        #expect(summary.recent.map(\.month) == ["2026-03", "2026-01"])
        #expect(summary.recent.first?.cancelled == true)
    }

    @Test func unknownDelayIsSentAsNull() throws {
        let summary = Passport.summary([past("2026-01-10", unknown: true)])
        let encoded = try json(summary)
        let recent = try #require((encoded["recent"] as? [[String: Any]])?.first)
        #expect(recent["delayMinutes"] is NSNull)
    }

    @Test func emptyPassportSendsNullFirstTrip() throws {
        let encoded = try json(Passport.summary([]))
        #expect(encoded["firstTrip"] is NSNull)
        #expect((encoded["periods"] as? [Any])?.count == 1)
    }

    @Test func summaryRoundTrips() throws {
        let summary = Passport.summary([past("2026-01-10", unknown: true), past("2026-02-01", delay: 5)])
        let decoded = try JSONDecoder().decode(SharePassportDTO.self, from: JSONEncoder().encode(summary))
        #expect(decoded == summary)
    }

    @Test func badCodesStayOutOfTheTrail() {
        let summary = Passport.summary([past("2026-01-10", number: "ABC", from: "mmct", to: "NDLS")])
        #expect(summary.stationCodes == ["NDLS"])
        #expect(summary.recent.isEmpty)
    }

    @Test func cancelledTripsCountForNothingButStayInRecent() {
        let summary = Passport.summary([past("2026-01-10"), past("2026-02-01", cancelled: true)])
        #expect(summary.period(nil)?.trips == 1)
        #expect(summary.period(nil)?.distanceKm == 1384)
        #expect(summary.recent.count == 2)
        #expect(summary.recent.first?.cancelled == true)
        // The same figures the owner's own card shows.
        #expect(Passport.stats(summary.period(nil)!, recent: summary.recent).trips == Passport.stats([past("2026-01-10"), past("2026-02-01", cancelled: true)], year: nil).trips)
    }

    @Test func namesAreCutByWhatTheServerCounts() {
        // Devanagari with combining marks: fewer characters than UTF-16 units.
        let long = String(repeating: "क्षि", count: 30)
        let cut = long.prefix(utf16: 60)
        #expect(cut.utf16.count <= 60)
        #expect(long.hasPrefix(cut))
        #expect("Rajdhani".prefix(utf16: 60) == "Rajdhani")
        let trip = PastTrip(number: "12951", name: long, fromCode: "MMCT", toCode: "NDLS", fromCity: "Mumbai", toCity: "Delhi",
                            date: "2026-01-10", distanceKm: 1384, durationMinutes: 960, delayMinutes: 0, classCode: "3A")
        #expect(Passport.summary([trip]).recent.first!.trainName.utf16.count <= 60)
        #expect(DeviceFriendTrip(trainNumber: "12951", date: "2026-12-11", fromCode: "MMCT", toCode: "NDLS", name: long, friendID: "ABC123", level: .basics).name.utf16.count <= 40)
    }

    // MARK: Showing it

    @Test func statsForAFriendsPeriod() throws {
        let summary = Passport.summary([past("2026-01-10", delay: 90), past("2026-02-01", delay: 30)])
        let period = try #require(summary.period(2026))
        let stats = Passport.stats(period, recent: summary.recent)
        #expect(stats.title == "2026 TRAINY PASSPORT")
        #expect(stats.trips == "2")
        #expect(stats.delayHours == "2")
        #expect(stats.topTrain == "Rajdhani Exp")
        let insights = Passport.insights(period, stationCodes: summary.stationCodes)
        #expect(insights.distanceKm == 2768)
        #expect(insights.averageKm == 1384)
    }

    @Test func comparisonRowsAndHeadline() {
        let mine = Passport.period([past("2026-01-10")], key: "all")
        let theirs = Passport.period([past("2026-01-10"), past("2026-02-01")], key: "all")
        let rows = PassportComparison.rows(mine: mine, theirs: theirs)
        #expect(rows.first?.label == "Distance")
        #expect(abs((rows.first?.myShare ?? 0) - 1.0 / 3.0) < 0.001)
        #expect(PassportComparison.headline(mine: mine, theirs: theirs, name: "Aarav") == "Aarav is 1,384 km ahead of you")
        #expect(PassportComparison.headline(mine: theirs, theirs: mine, name: "Aarav") == "You're 1,384 km ahead of Aarav")
        #expect(PassportComparison.headline(mine: mine, theirs: mine, name: "Aarav") == nil)
        let empty = Passport.period([], key: "all")
        #expect(PassportComparison.rows(mine: empty, theirs: empty).allSatisfy { $0.myShare == 0.5 })
    }

    // MARK: Alerts

    @Test func registrationCarriesFriendTripsButNotNone() throws {
        let trips = [
            DeviceFriendTrip(trainNumber: "12951", date: "2026-12-11", fromCode: "MMCT", toCode: "NDLS", name: "Aarav", friendID: "ABC123", level: .basics),
            DeviceFriendTrip(trainNumber: "12002", date: "2026-12-11", fromCode: "NDLS", toCode: "BPL", name: "Meera", friendID: "XYZ789", level: .none),
        ]
        let registration = DeviceRegistration(
            environment: .production,
            prefs: DevicePrefs(platform: false, delays: false, chart: false, arrival: false),
            trips: [],
            friendTrips: trips
        )
        #expect(registration.friendTrips.count == 1)
        #expect(registration.isWorthSending)
        let encoded = try json(registration)
        let first = try #require((encoded["friendTrips"] as? [[String: Any]])?.first)
        #expect(first["level"] as? String == "basics")
        #expect(first["friendID"] as? String == "ABC123")
    }

    @Test func journeyPrefIsSent() throws {
        let prefs = DevicePrefs(platform: false, delays: false, chart: false, arrival: false, journey: true)
        #expect(prefs.any)
        #expect(try json(prefs)["journey"] as? Bool == true)
    }

    @Test func friendAlertNamesItsFriend() {
        let ref = PushTripRef(userInfo: [
            "trip": ["trainNumber": "12951", "date": "2026-12-11"],
            "friend": ["name": "Aarav", "friendID": "ABC123"],
        ])
        #expect(ref?.friendID == "ABC123")
        #expect(PushTripRef(userInfo: ["trip": ["trainNumber": "12951", "date": "2026-12-11"]])?.friendID == nil)
    }

    @Test func everythingNeedsPro() {
        #expect(FriendAlertLevel.allCases.filter(\.needsPro) == [.everything])
    }

    // MARK: Wake-up alarm

    @Test func wakeAlarmOnlyForOvernightArrivals() {
        let now = Fixtures.date("2026-12-11T12:00:00+05:30")
        let dep = Fixtures.date("2026-12-11T16:00:00+05:30")
        let earlyMorning = Fixtures.date("2026-12-12T05:30:00+05:30")
        #expect(WakeAlarm.fireDate(departure: dep, arrival: earlyMorning, now: now) == Fixtures.date("2026-12-12T04:45:00+05:30"))
        // Reaching in the evening: awake, no alarm.
        #expect(WakeAlarm.fireDate(departure: dep, arrival: Fixtures.date("2026-12-11T21:00:00+05:30"), now: now) == nil)
        // A short hop at night: no alarm.
        #expect(WakeAlarm.fireDate(departure: Fixtures.date("2026-12-11T23:00:00+05:30"), arrival: Fixtures.date("2026-12-12T01:00:00+05:30"), now: now) == nil)
        // Already past the ringing time.
        #expect(WakeAlarm.fireDate(departure: dep, arrival: earlyMorning, now: Fixtures.date("2026-12-12T05:00:00+05:30")) == nil)
        #expect(WakeAlarm.fireDate(departure: nil, arrival: earlyMorning, now: now) == nil)
    }
}

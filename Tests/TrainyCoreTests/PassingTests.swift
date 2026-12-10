import Foundation
import Testing
@testable import TrainyCore

/// Stations the train runs through without stopping.
@Suite struct PassingTests {
    /// The running 12951 with three stations without a stop between Vadodara and Ratlam.
    static let json = Fixtures.runningTrain.replacingOccurrences(
        of: #""platform": "1", "status": "departed" }"#,
        with: #"""
        "platform": "1", "status": "departed",
          "passing": [
            { "code": "GDA", "name": "Godhra Jn", "lat": 22.78, "lon": 73.61, "distanceKm": 466,
              "scheduledPass": "2026-12-09T22:02:00+05:30", "expectedPass": "2026-12-09T22:04:00+05:30", "status": "passed" },
            { "code": "DHD", "name": "Dahod", "lat": null, "lon": null, "distanceKm": 540,
              "scheduledPass": "2026-12-09T22:59:00+05:30", "expectedPass": "2026-12-09T23:01:00+05:30", "status": "next" },
            { "code": "MGN", "name": "Meghnagar", "lat": null, "lon": null, "distanceKm": 567,
              "scheduledPass": "2026-12-09T23:19:00+05:30", "expectedPass": null, "status": "upcoming" }
          ] }
        """#
    )

    let now = Fixtures.date("2026-12-09T22:10:00+05:30")

    private func train() throws -> TrainDTO { try Fixtures.decode(TrainDTO.self, Self.json) }

    @Test func decodesThemAndToleratesServersWithout() throws {
        let passing = try #require(try train().stops[1].passing)
        #expect(passing.map(\.code) == ["GDA", "DHD", "MGN"])
        #expect(passing[0].lat == 22.78)
        #expect(passing[1].expectedPass == Fixtures.date("2026-12-09T23:01:00+05:30"))
        #expect(passing[2].expectedPass == nil)

        // The fixture without the field, as older servers send it.
        let old = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        #expect(old.stops.allSatisfy { $0.passing == nil })
        let stops = TripBuilder.trip(train: old, pnr: nil, now: now).stops
        #expect(stops.allSatisfy { $0.passing.isEmpty })
    }

    @Test func showsThemUnderTheStopBefore() throws {
        let trip = TripBuilder.trip(train: try train(), pnr: nil, now: now)
        let passing = trip.stops[1].passing
        #expect(passing.map(\.name) == ["Godhra Jn", "Dahod", "Meghnagar"])
        // Expected time when there is one, else the scheduled one.
        #expect(passing.map(\.time) == ["22:04", "23:01", "23:19"])
        #expect(passing.map(\.km) == [466, 540, 567])
        #expect(passing.map(\.state) == [.passed, .next, .upcoming])
        // The stops themselves are unchanged.
        #expect(trip.stops.map(\.state) == [.departed, .departed, .next, .upcoming])
        #expect(trip.nextStop?.code == "RTM")
    }

    @Test func nextStationLineWhileBetweenTwoStops() throws {
        let trip = TripBuilder.trip(train: try train(), pnr: nil, now: now)
        #expect(trip.nextPassingStation?.code == "DHD")
        #expect(trip.nextStationText == "Next station: Dahod · 23:01")
        // The halt keeps its own line.
        #expect(trip.nextText == "Next Ratlam Jn 00:27")

        // A late train stays where the server put it, even after Dahod's time has gone by.
        let later = TripBuilder.trip(train: try train(), pnr: nil, now: Fixtures.date("2026-12-09T23:05:00+05:30"))
        #expect(later.stops[1].passing.map(\.state) == [.passed, .next, .upcoming])
        #expect(later.nextStationText == "Next station: Dahod · 23:01")
    }

    @Test func clockMovesOnOnlyWithoutAServerPosition() throws {
        let unplaced = try Fixtures.decode(TrainDTO.self, Self.json.replacingOccurrences(
            of: #""expectedPass": "2026-12-09T23:01:00+05:30", "status": "next""#,
            with: #""expectedPass": "2026-12-09T23:01:00+05:30", "status": "upcoming""#
        ))
        // Once Dahod's time has come, Meghnagar is next.
        let later = TripBuilder.trip(train: unplaced, pnr: nil, now: Fixtures.date("2026-12-09T23:05:00+05:30"))
        #expect(later.stops[1].passing.map(\.state) == [.passed, .passed, .next])
        #expect(later.nextStationText == "Next station: Meghnagar · 23:19")

        // Past them all, the next station is the stop: no extra line.
        let past = TripBuilder.trip(train: unplaced, pnr: nil, now: Fixtures.date("2026-12-09T23:40:00+05:30"))
        #expect(past.nextPassingStation == nil)
        #expect(past.nextStationText == "")
    }

    @Test func noNextStationLineWhenNotTravelling() throws {
        let arrived = try Fixtures.decode(TrainDTO.self, Self.json.replacingOccurrences(of: "\"running\"", with: "\"arrived\""))
        let trip = TripBuilder.trip(train: arrived, pnr: nil, now: Fixtures.date("2026-12-10T09:00:00+05:30"))
        #expect(!trip.isLive)
        #expect(trip.nextStationText == "")
    }

    @Test func statesFollowTheLeg() {
        let stations = [
            PassingDTO(code: "A", name: "A", expectedPass: Fixtures.date("2026-12-09T22:00:00+05:30"), status: "upcoming"),
            PassingDTO(code: "B", name: "B", scheduledPass: Fixtures.date("2026-12-09T22:30:00+05:30"), status: "next"),
            PassingDTO(code: "C", name: "C", status: "upcoming"),
        ]
        // Behind the train: all passed. Ahead of it: all upcoming, whatever the server said.
        #expect(Passing.states(stations, from: "departed", to: "departed", now: now) == [.passed, .passed, .passed])
        #expect(Passing.states(stations, from: "next", to: "upcoming", now: now) == [.upcoming, .upcoming, .upcoming])
        #expect(Passing.states(stations, from: "upcoming", to: "upcoming", now: now) == [.upcoming, .upcoming, .upcoming])
        // On this leg the server's next station wins, whatever the clock says.
        #expect(Passing.states(stations, from: "departed", to: "next", now: now) == [.passed, .next, .upcoming])
        #expect(Passing.states(stations, from: "departed", to: "next", now: Fixtures.date("2026-12-09T23:00:00+05:30")) == [.passed, .next, .upcoming])
        // Without a server position: by the clock, and a station without a time
        // is passed only when the server says so.
        let unplaced = stations.map { PassingDTO(code: $0.code, name: $0.name, scheduledPass: $0.scheduledPass, expectedPass: $0.expectedPass, status: "upcoming") }
        #expect(Passing.states(unplaced, from: "departed", to: "next", now: now) == [.passed, .next, .upcoming])
        #expect(Passing.states(unplaced, from: "departed", to: "next", now: Fixtures.date("2026-12-09T23:00:00+05:30")) == [.passed, .passed, .next])
        let reported = [unplaced[0], unplaced[1], PassingDTO(code: "C", name: "C", status: "passed")]
        #expect(Passing.states(reported, from: "departed", to: "next", now: Fixtures.date("2026-12-09T23:00:00+05:30")) == [.passed, .passed, .passed])
    }

    // MARK: Timeline layout

    private let three = [
        PassingStation(code: "GDA", name: "Godhra Jn", time: "22:04", km: 466, state: .passed),
        PassingStation(code: "DHD", name: "Dahod", time: "23:01", km: 540, state: .next),
        PassingStation(code: "MGN", name: "Meghnagar", time: "23:19", km: 567, state: .upcoming),
    ]

    @Test func closedGroupAlwaysShowsTheNextStation() {
        #expect(Passing.rows(for: three, expanded: false, showsLive: true) == [
            .toggle(count: 3, expanded: false), .livePosition, .station(index: 1, highlighted: true),
        ])
        #expect(Passing.rows(for: three, expanded: false, showsLive: false) == [
            .toggle(count: 3, expanded: false), .station(index: 1, highlighted: true),
        ])
        let ahead = three.map { PassingStation(code: $0.code, name: $0.name, time: $0.time, km: $0.km, state: .upcoming) }
        #expect(Passing.rows(for: ahead, expanded: false, showsLive: false) == [.toggle(count: 3, expanded: false)])
    }

    @Test func openGroupListsEveryStationWithTheTrainBeforeTheNextOne() {
        #expect(Passing.rows(for: three, expanded: true, showsLive: true) == [
            .toggle(count: 3, expanded: true),
            .station(index: 0, highlighted: false),
            .livePosition,
            .station(index: 1, highlighted: true),
            .station(index: 2, highlighted: false),
        ])
        let passed = three.map { PassingStation(code: $0.code, name: $0.name, time: $0.time, km: $0.km, state: .passed) }
        #expect(Passing.rows(for: passed, expanded: true, showsLive: true) == [
            .toggle(count: 3, expanded: true),
            .station(index: 0, highlighted: false),
            .station(index: 1, highlighted: false),
            .station(index: 2, highlighted: false),
            .livePosition,
        ])
        #expect(Passing.rows(for: passed, expanded: false, showsLive: true) == [.toggle(count: 3, expanded: false), .livePosition])
    }

    @Test func noStationsLeavesTheTimelineAsItWas() {
        #expect(Passing.rows(for: [], expanded: false, showsLive: true) == [.livePosition])
        #expect(Passing.rows(for: [], expanded: true, showsLive: false) == [])
    }

    @Test func summary() {
        #expect(Passing.summary(count: 1) == "1 station without a stop")
        #expect(Passing.summary(count: 12) == "12 stations without a stop")
    }

    @Test func sampleTripShowsTheFeature() {
        let rajdhani = SampleData.trips[0]
        #expect(rajdhani.nextStationText == "Next station: Dahod · 23:01")
    }
}

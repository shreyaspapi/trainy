import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import TrainyCore

@Suite struct LiveActivityStateTests {
    /// Exactly what the server puts in `content-state` of a Live Activity push.
    static let pushedState = """
    { "status": "running", "delayMinutes": 25, "nextStopName": "Ratlam Jn", "nextStopArrival": 1797017820,
      "destinationArrival": 1797047520, "platform": "3", "progress": 0.42, "updatedAt": 1797012000 }
    """

    @Test func decodesTheContractWithAPlainDecoder() throws {
        // ActivityKit uses a default JSONDecoder: no date strategy, no key strategy.
        let state = try JSONDecoder().decode(TrainLiveState.self, from: Data(Self.pushedState.utf8))
        #expect(state.status == .running)
        #expect(state.delayMinutes == 25)
        #expect(state.nextStopName == "Ratlam Jn")
        #expect(state.nextStopDate == Date(timeIntervalSince1970: 1_797_017_820))
        #expect(state.destinationDate == Date(timeIntervalSince1970: 1_797_047_520))
        #expect(state.platform == "3")
        #expect(state.progress == 0.42)
        #expect(state.updatedDate == Date(timeIntervalSince1970: 1_797_012_000))
        #expect(state.delayText == "25m late")
    }

    @Test func roundTripsWithExactlyTheContractKeys() throws {
        let state = try JSONDecoder().decode(TrainLiveState.self, from: Data(Self.pushedState.utf8))
        let encoded = try JSONEncoder().encode(state)
        let object = try #require(try JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        #expect(Set(object.keys) == [
            "status", "delayMinutes", "nextStopName", "nextStopArrival",
            "destinationArrival", "platform", "progress", "updatedAt",
        ])
        #expect(object["status"] as? String == "running")
        #expect((object["destinationArrival"] as? NSNumber)?.doubleValue == 1_797_047_520)
        #expect(try JSONDecoder().decode(TrainLiveState.self, from: encoded) == state)
    }

    @Test func acceptsNullsAndMissingOptionals() throws {
        let json = """
        { "status": "upcoming", "delayMinutes": 0, "nextStopName": null, "nextStopArrival": null,
          "destinationArrival": 1797047520, "progress": 0, "updatedAt": 1797012000 }
        """
        let state = try JSONDecoder().decode(TrainLiveState.self, from: Data(json.utf8))
        #expect(state.nextStopName == nil)
        #expect(state.nextStopArrival == nil)
        #expect(state.platform == nil)
        #expect(state.delayText == "On time")
        let unknown = json.replacingOccurrences(of: "upcoming", with: "diverted")
        #expect(try JSONDecoder().decode(TrainLiveState.self, from: Data(unknown.utf8)).status == .running)
    }

    @Test func delayWording() {
        var state = TrainLiveState(status: .running, delayMinutes: 0, nextStopName: nil, nextStopArrival: nil,
                                   destinationArrival: 0, platform: nil, progress: 0, updatedAt: 0)
        #expect(state.delayText == "On time")
        state.delayMinutes = -3
        #expect(state.delayText == "On time")
        state.delayMinutes = 65
        #expect(state.delayText == "1h 5m late")
        state.status = .cancelled
        #expect(state.delayText == "Cancelled")
        #expect(state.isFinished)
    }

    @Test func runningTrainOnTheWholeRoute() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        let state = TrainLiveState.make(train: train, fromCode: "MMCT", toCode: "NDLS", now: now)
        #expect(state.status == .running)
        #expect(state.delayMinutes == 0)
        #expect(state.nextStopName == "Ratlam Jn")
        #expect(state.nextStopDate == Fixtures.date("2026-12-10T00:27:00+05:30"))
        #expect(state.destinationDate == Fixtures.date("2026-12-10T08:32:00+05:30"))
        #expect(state.platform == "3")
        #expect(state.progress > 0.3 && state.progress < 0.4)
        #expect(state.updatedAt == now.timeIntervalSince1970)

        let info = TrainActivityAttributes.make(train: train, fromCode: "MMCT", toCode: "NDLS")
        #expect(info == TrainActivityAttributes(trainNumber: "12951", trainName: "Mumbai Rajdhani", date: "2026-12-09",
                                                fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi"))
        #expect(info.tripID == "12951-2026-12-09")
    }

    @Test func runningTrainOnPartOfTheRoute() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        let state = TrainLiveState.make(train: train, fromCode: "BRC", toCode: "RTM", now: now)
        #expect(state.status == .running)
        #expect(state.nextStopName == "Ratlam Jn")
        #expect(state.destinationDate == Fixtures.date("2026-12-10T00:27:00+05:30"))
        #expect(state.platform == "4")
        #expect(state.progress > 0.25 && state.progress < 0.35)

        // After Ratlam, that ticket is done even though the train runs on.
        let later = TrainLiveState.make(train: train, fromCode: "MMCT", toCode: "BRC", now: now)
        #expect(later.status == .arrived)
        #expect(later.progress == 1)
        #expect(later.nextStopName == nil)
    }

    @Test func upcomingTrainShowsWhereYouBoard() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let now = Fixtures.date("2026-12-16T09:00:00+05:30")
        let state = TrainLiveState.make(train: train, fromCode: nil, toCode: nil, now: now)
        #expect(state.status == .upcoming)
        #expect(state.nextStopName == "New Delhi")
        #expect(state.nextStopDate == Fixtures.date("2026-12-18T20:20:00+05:30"))
        #expect(state.destinationDate == Fixtures.date("2026-12-20T13:40:00+05:30"))
        #expect(state.platform == "5")
        #expect(state.progress == 0)
    }

    @Test func newerOptionalKeysDecodeAndRoundTrip() throws {
        let json = Self.pushedState.replacingOccurrences(
            of: "\"updatedAt\": 1797012000 }",
            with: "\"updatedAt\": 1797012000, \"originDeparture\": 1796990400, \"originDelayMinutes\": 4, \"destinationDelayMinutes\": 24 }"
        )
        let state = try JSONDecoder().decode(TrainLiveState.self, from: Data(json.utf8))
        #expect(state.originDeparture == 1_796_990_400)
        #expect(state.originDelayMinutes == 4)
        #expect(state.destinationDelayMinutes == 24)
        #expect(try JSONDecoder().decode(TrainLiveState.self, from: JSONEncoder().encode(state)) == state)

        // Without them (every push so far) they are nil.
        let old = try JSONDecoder().decode(TrainLiveState.self, from: Data(Self.pushedState.utf8))
        #expect(old.originDeparture == nil && old.originDelayMinutes == nil && old.destinationDelayMinutes == nil)
    }

    @Test func eachEndGetsItsOwnTimeAndDelay() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let now = Fixtures.date("2026-12-09T22:10:00+05:30")
        let whole = TrainLiveState.make(train: train, fromCode: "MMCT", toCode: "NDLS", now: now)
        #expect(whole.originDeparture == Fixtures.date("2026-12-09T17:00:00+05:30").timeIntervalSince1970)
        #expect(whole.originDelayMinutes == 0)
        #expect(whole.destinationDelayMinutes == 0)

        let part = TrainLiveState.make(train: train, fromCode: "BRC", toCode: "RTM", now: now)
        #expect(part.originDeparture == Fixtures.date("2026-12-09T21:10:00+05:30").timeIntervalSince1970)
        #expect(part.originDelayMinutes == 4)
        #expect(part.destinationDelayMinutes == 2)
        let lines = WidgetLines(info: TrainActivityAttributes.make(train: train, fromCode: "BRC", toCode: "RTM"), state: part, departure: nil, now: now)
        #expect(lines.departureTime == Fixtures.date("2026-12-09T21:10:00+05:30"))
        #expect(lines.departureStatus == "4m late")
        #expect(lines.arrivalStatus == "2m late")
        #expect(lines.destinationLine == "To Ratlam Jn · Platform 4")
        #expect(lines.endedTitle == nil)
    }

    @Test func lockScreenCardWorksFromAnOlderPush() {
        let info = TrainActivityAttributes(trainNumber: "12951", trainName: "Mumbai Rajdhani", date: "2026-12-09",
                                           fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi")
        let now = Date(timeIntervalSince1970: 10_000)
        var state = TrainLiveState(status: .upcoming, delayMinutes: 12, nextStopName: "Mumbai Central", nextStopArrival: 20_000,
                                   destinationArrival: 60_000, platform: "5", progress: 0, updatedAt: 9_000)
        var lines = WidgetLines(info: info, state: state, departure: nil, now: now)
        #expect(lines.departureTime == Date(timeIntervalSince1970: 20_000))
        #expect(lines.departureStatus == "12m late")
        #expect(lines.arrivalStatus == "12m late")
        #expect(lines.bandLine == "From Mumbai Central")

        // On its way, the delay now stands in for the arrival; the departure's is not known.
        state.status = .running
        state.delayMinutes = 24
        state.platform = "3"
        lines = WidgetLines(info: info, state: state, departure: 5_000, now: now)
        #expect(lines.departureTime == Date(timeIntervalSince1970: 5_000))
        #expect(lines.departureStatus == nil)
        #expect(lines.arrivalStatus == "24m late")
        #expect(lines.destinationLine == "To New Delhi · Platform 3")

        // Read before departure but past it now: the platform is still the boarding one.
        state.status = .upcoming
        lines = WidgetLines(info: info, state: state, departure: 5_000, now: now)
        #expect(lines.phase == .running)
        #expect(lines.destinationLine == "To New Delhi")

        state.status = .arrived
        #expect(WidgetLines(info: info, state: state, departure: nil, now: now).endedTitle == "Arrived 24m late")
        state.delayMinutes = 0
        #expect(WidgetLines(info: info, state: state, departure: nil, now: now).endedTitle == "Arrived on time")
        state.status = .cancelled
        lines = WidgetLines(info: info, state: state, departure: nil, now: now)
        #expect(lines.endedTitle == "Cancelled")
        #expect(lines.departureStatus == nil && lines.arrivalStatus == nil)
    }

    @Test func essentialsIgnoreTheClock() {
        let a = TrainLiveState(status: .running, delayMinutes: 5, nextStopName: "X", nextStopArrival: 1,
                               destinationArrival: 2, platform: "1", progress: 0.401, updatedAt: 10)
        var b = a
        b.updatedAt = 99
        b.progress = 0.405
        #expect(a.essentials == b.essentials)
        b.delayMinutes = 6
        #expect(a.essentials != b.essentials)
    }
}

@Suite struct WidgetSnapshotTests {
    private func train(_ number: String, status: TrainLiveState.Status, departure: Double, arrival: Double) -> WidgetTrain {
        WidgetTrain(
            info: TrainActivityAttributes(trainNumber: number, trainName: "T", date: "2026-12-09", fromCode: "A", toCode: "B", fromName: "A", toName: "B"),
            departure: departure,
            state: TrainLiveState(status: status, delayMinutes: 0, nextStopName: nil, nextStopArrival: nil,
                                  destinationArrival: arrival, platform: nil, progress: 0, updatedAt: 0)
        )
    }

    @Test func picksTheTrainOnItsWayThenTheNextOne() {
        let now = Date(timeIntervalSince1970: 10_000)
        let snapshot = WidgetSnapshot(trains: [
            train("1", status: .upcoming, departure: 20_000, arrival: 30_000),
            train("2", status: .upcoming, departure: 15_000, arrival: 25_000),
            train("3", status: .arrived, departure: 1_000, arrival: 5_000),
        ], writtenAt: 0)
        #expect(snapshot.current(at: now)?.info.trainNumber == "2")

        var withRunning = snapshot
        withRunning.trains.append(train("4", status: .running, departure: 8_000, arrival: 12_000))
        #expect(withRunning.current(at: now)?.info.trainNumber == "4")

        // Written before train 2 left: by 16 000 it is on its way.
        #expect(snapshot.current(at: Date(timeIntervalSince1970: 16_000))?.info.trainNumber == "2")
        #expect(snapshot.current(at: Date(timeIntervalSince1970: 40_000)) == nil)
    }

    @Test func buildsFromBackendData() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let item = WidgetTrain.make(train: train, fromCode: "NDLS", toCode: "BPL", now: Fixtures.date("2026-12-16T09:00:00+05:30"))
        #expect(item.info.toName == "Bhopal Jn")
        #expect(item.departureDate == Fixtures.date("2026-12-18T20:20:00+05:30"))
        #expect(item.state.destinationDate == Fixtures.date("2026-12-19T06:40:00+05:30"))
        let snapshot = WidgetSnapshot(trains: [item], writtenAt: 1)
        let decoded = try JSONDecoder().decode(WidgetSnapshot.self, from: JSONEncoder().encode(snapshot))
        #expect(decoded == snapshot)
    }

    @Test func appGroupFollowsTheBundleID() {
        #expect(AppGroup.identifier(bundleID: "in.co.trainy.app") == "group.in.co.trainy.app")
        #expect(AppGroup.identifier(bundleID: "in.co.trainy.app.widgets") == "group.in.co.trainy.app")
        #expect(AppGroup.identifier(bundleID: "XTL-1234ABCD.in.co.trainy.app.widgets") == "group.XTL-1234ABCD.in.co.trainy.app")
    }
}

@Suite struct PushRegistrationTests {
    let base = URL(string: "https://api.example.test")!

    @Test func deviceBodyMatchesTheContract() throws {
        let trips = (0..<25).map { DeviceTrip(trainNumber: "129\($0)", date: "2026-12-09", fromCode: "MMCT", toCode: "NDLS", pnr: $0 == 0 ? "8524631907" : nil) }
        let body = DeviceRegistration(environment: .sandbox, prefs: DevicePrefs(platform: false, delays: true, chart: true, arrival: false), trips: trips)
        #expect(body.trips.count == 20)
        let object = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        #expect(Set(object.keys) == ["environment", "prefs", "trips", "friendTrips"])
        #expect(object["environment"] as? String == "sandbox")
        let prefs = try #require(object["prefs"] as? [String: Bool])
        #expect(prefs == ["platform": false, "delays": true, "chart": true, "arrival": false, "journey": false])
        #expect((object["friendTrips"] as? [Any])?.isEmpty == true)
        let list = try #require(object["trips"] as? [[String: Any]])
        #expect(Set(list[0].keys) == ["trainNumber", "date", "fromCode", "toCode", "pnr"])
        #expect(list[0]["pnr"] as? String == "8524631907")
        #expect(list[1]["pnr"] is NSNull)
        #expect(body.isWorthSending)
        #expect(!DeviceRegistration(environment: .production, prefs: DevicePrefs(platform: false, delays: false, chart: false, arrival: false), trips: trips).isWorthSending)
    }

    @Test func platformPreferenceIsOnlySentAtDeviceLevel() throws {
        let trips = [
            DeviceTrip(trainNumber: "12951", date: "2026-12-09", fromCode: "MMCT", toCode: "NDLS", pnr: nil),
            DeviceTrip(trainNumber: "12002", date: "2026-12-09", fromCode: "NDLS", toCode: "RKMP", pnr: nil),
        ]
        let body = DeviceRegistration(environment: .production, prefs: DevicePrefs(platform: true, delays: true, chart: false, arrival: false), trips: trips)
        let object = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        let list = try #require(object["trips"] as? [[String: Any]])
        #expect(Set(list[0].keys) == ["trainNumber", "date", "fromCode", "toCode", "pnr"])
        #expect(list.allSatisfy { $0["platform"] == nil })
    }

    @Test func endpoints() async throws {
        let stub = StubTransport(Data(), status: 204)
        let api = TrainyAPI(baseURL: base, transport: stub)
        let token = PushToken.hex(Data([0x0a, 0xff, 0x10]))
        #expect(token == "0aff10")
        try await api.registerDevice(token: token, DeviceRegistration(environment: .production, prefs: DevicePrefs(platform: true, delays: true, chart: true, arrival: true), trips: []))
        try await api.unregisterDevice(token: token)
        try await api.registerLiveActivity(token: "abcd", LiveActivityRegistration(environment: .production, deviceToken: token, trainNumber: "12951", date: "2026-12-09", fromCode: "MMCT", toCode: "NDLS"))
        try await api.unregisterLiveActivity(token: "abcd")
        let trips = (0..<25).map { ActivityTrip(trainNumber: "129\($0)", date: "2026-12-09", fromCode: "MMCT", toCode: "NDLS") }
        try await api.registerStartToken(token: "beef", StartTokenRegistration(environment: .sandbox, deviceToken: token, trips: trips))
        try await api.unregisterStartToken(token: "beef")
        #expect(stub.requests.map { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" } == [
            "PUT /v1/devices/0aff10", "DELETE /v1/devices/0aff10",
            "PUT /v1/live-activities/abcd", "DELETE /v1/live-activities/abcd",
            "PUT /v1/live-activities/start-tokens/beef", "DELETE /v1/live-activities/start-tokens/beef",
        ])
        let live = try #require(stub.requests[2].httpBody)
        let object = try #require(try JSONSerialization.jsonObject(with: live) as? [String: String])
        #expect(object == ["environment": "production", "deviceToken": "0aff10", "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS"])
        let startBody = try #require(stub.requests[4].httpBody)
        let start = try #require(try JSONSerialization.jsonObject(with: startBody) as? [String: Any])
        #expect(Set(start.keys) == ["environment", "deviceToken", "trips"])
        let startTrips = try #require(start["trips"] as? [[String: String]])
        #expect(startTrips.count == 20)
        #expect(startTrips[0] == ["trainNumber": "1290", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS"])
        #expect(trips[0].tripID == "1290-2026-12-09")
    }

    /// The `attributes` and `content-state` a push-to-start push carries, as the
    /// server writes them (backend/test/push/watcher.test.ts), decoded the way
    /// ActivityKit does: a plain `JSONDecoder`.
    @Test func pushToStartPayloadDecodes() throws {
        let attributes = """
        { "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09", "fromCode": "MMCT",
          "toCode": "NDLS", "fromName": "Mumbai Central", "toName": "New Delhi" }
        """
        let info = try JSONDecoder().decode(TrainActivityAttributes.self, from: Data(attributes.utf8))
        #expect(info == TrainActivityAttributes(trainNumber: "12951", trainName: "Mumbai Rajdhani", date: "2026-12-09",
                                                fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi"))
        #expect(info.tripID == "12951-2026-12-09")
        let keys = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(info)) as? [String: String]).keys
        #expect(Set(keys) == ["trainNumber", "trainName", "date", "fromCode", "toCode", "fromName", "toName"])

        let state = """
        { "status": "upcoming", "delayMinutes": 0, "nextStopName": "Mumbai Central", "nextStopArrival": 1796817600,
          "destinationArrival": 1796872920, "platform": null, "progress": 0, "updatedAt": 1796821200 }
        """
        let decoded = try JSONDecoder().decode(TrainLiveState.self, from: Data(state.utf8))
        #expect(decoded.status == .upcoming)
        #expect(decoded.platform == nil)
        #expect(decoded.nextStopArrival == 1796817600)
    }

    @Test func tripReferences() throws {
        let ref = try #require(PushTripRef(userInfo: ["aps": ["alert": "x"], "trip": ["trainNumber": "12951", "date": "2026-12-09"]]))
        #expect(ref.tripID == "12951-2026-12-09")
        #expect(PushTripRef(userInfo: ["aps": [:]]) == nil)
        #expect(ref.url.absoluteString == "trainy://train/12951/2026-12-09")
        #expect(PushTripRef(url: ref.url) == ref)
        #expect(PushTripRef(url: URL(string: "https://trainy.co.in/train/1/2")!) == nil)
    }
}

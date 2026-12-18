import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import TrainyCore

/// End-to-end check of the app's client against a running Trainy backend that
/// serves its sample data with PNR_PREDICTION=on. Skipped unless the address is given:
///
///     TRAINY_BACKEND_URL=http://127.0.0.1:8787 TRAINY_CORE_ONLY=1 swift test
///
/// This is what proves the app and the backend agree on the JSON contract.
@Suite(.enabled(if: ProcessInfo.processInfo.environment["TRAINY_BACKEND_URL"] != nil))
struct LiveBackendTests {
    let api = TrainyAPI(baseURL: URL(string: ProcessInfo.processInfo.environment["TRAINY_BACKEND_URL"] ?? "http://127.0.0.1:8787")!)

    @Test func health() async throws {
        let health = try await api.health()
        #expect(health.status == "ok")
        #expect(health.provider == "sample")
        #expect(health.budget != nil)
    }

    @Test func runningTrainBecomesALiveTrip() async throws {
        let train = try await api.train(number: "12951")
        #expect(train.name == "Mumbai Rajdhani")
        #expect(train.stops.count == 7)
        #expect(train.stops.filter { $0.status == "next" }.count == 1)
        #expect(train.route.count >= 2)
        #expect(train.live?.status == "running")
        let running = try await api.runningTrains()
        let position = try #require(running.first { $0.number == train.number && $0.date == train.date })
        #expect(position.position != nil)
        #expect(position.live.estimated == train.live?.estimated)
        #expect(!train.formation.isEmpty)

        let pnr = try await api.pnr("852 463 1907")
        #expect(pnr.trainNumber == "12951")
        #expect(pnr.passengers.first?.coach == "B4")

        let trip = TripBuilder.trip(train: train, pnr: pnr, now: Date())
        #expect(trip.isLive)
        #expect(!trip.hasArrived)
        #expect(trip.fromCode == "MMCT")
        #expect(trip.toCode == "NDLS")
        #expect(trip.depPlatform == "5")
        #expect(trip.arrPlatform == "3")
        #expect(trip.statusLabel == "Arrives")
        #expect(trip.headline.hasPrefix("Arrives in "))
        #expect(trip.progress > 0.2 && trip.progress < 0.5)
        #expect(trip.position != nil)
        #expect(trip.liveIndex != nil)
        #expect(trip.nextStop?.code == "RTM")
        #expect(trip.nextStop?.platform == "4")
        #expect(trip.seat?.coach == "B4")
        #expect(trip.seat?.berth == 23)
        #expect(trip.pnr == "852 463 1907")
        #expect(trip.fare == "₹3,085")
        #expect(trip.distance == "1,386 km")
        #expect(trip.stops.allSatisfy { $0.coordinate.latitude != 0 })
    }

    @Test func upcomingTrainsAndTickets() async throws {
        let confirmed = try await api.pnr("6312084475")
        let howrah = try await api.train(number: confirmed.trainNumber, date: confirmed.date)
        let first = TripBuilder.trip(train: howrah, pnr: confirmed, now: Date())
        #expect(!first.isLive)
        #expect(first.statusValue == "Confirmed")
        #expect(first.headline.hasPrefix("Departs in 1d"))
        #expect(first.passengers.count == 2)
        #expect(first.toCity == "Howrah")

        let waitlisted = try await api.pnr("2457719036")
        let karnataka = try await api.train(number: waitlisted.trainNumber, date: waitlisted.date)
        let second = TripBuilder.trip(train: karnataka, pnr: waitlisted, now: Date())
        #expect(second.statusLabel == "Waitlist")
        #expect(second.statusValue == "WL 12")
        #expect(second.confirmChance == 0.82)
        #expect(second.seat == nil)
        #expect(second.headline.hasPrefix("Departs in 9d"))
        #expect(second.stops.allSatisfy { $0.delay == "Scheduled" })
    }

    @Test func stationBoards() async throws {
        for code in ["NDLS", "MMCT"] {
            for arrivals in [false, true] {
                let board = try await api.board(station: code, arrivals: arrivals)
                #expect(board.station.code == code)
                #expect(!board.rows.isEmpty)
                let rows = TripBuilder.board(board, arrivals: arrivals)
                #expect(rows.count == board.rows.count)
                #expect(rows.allSatisfy { $0.time.count == 5 && !$0.name.isEmpty && !$0.status.isEmpty })
                #expect(rows.contains { $0.platform != "–" })
            }
        }
    }

    /// Tapping any row of a board or of the search results must open a train.
    @Test func everyListedTrainCanBeOpened() async throws {
        var numbers = Set<String>()
        for code in ["NDLS", "MMCT"] {
            for arrivals in [false, true] {
                numbers.formUnion(try await api.board(station: code, arrivals: arrivals, hours: 8).rows.map(\.trainNumber))
            }
        }
        for (from, to) in [("NDLS", "MMCT"), ("MMCT", "NDLS"), ("NDLS", "HWH"), ("HWH", "NDLS")] {
            numbers.formUnion(try await api.trainsBetween(from: from, to: to, date: IST.isoDay(Date())).map(\.number))
        }
        numbers.formUnion(try await api.searchTrains("express").map(\.number))
        #expect(numbers.count >= 20)

        for number in numbers.sorted() {
            // Without a date, as when following from a board: the current run.
            let train = try await api.train(number: number)
            let now = Date()
            let trip = TripBuilder.trip(train: train, pnr: nil, now: now)
            #expect(trip.number == number)
            #expect(trip.stops.count >= 3, "\(number)")
            #expect(trip.route.count >= 2, "\(number)")
            // The sample provider has one-off trains. On another date the
            // timetable can be in progress without any position reading.
            if let live = train.live {
                #expect(trip.isLive == (live.status == "running"), "\(number)")
            } else {
                let start = try #require(train.stops.first?.scheduledDeparture)
                let end = try #require(train.stops.last?.scheduledArrival)
                #expect(trip.isLive == (start <= now && now < end), "\(number)")
                #expect(RunningTrain(train) == nil)
            }
            if trip.isLive {
                #expect(trip.position != nil, "\(number)")
                #expect(trip.stops.filter { $0.state == .next }.count == 1, "\(number)")
            }
            // With a date, as when following from the route search.
            let tomorrow = IST.isoDay(Date().addingTimeInterval(86_400))
            let dated = try await api.train(number: number, date: tomorrow)
            #expect(dated.date == tomorrow, "\(number)")
            _ = try await api.punctuality(number: number)
        }
    }

    @Test func trainsBetweenStations() async throws {
        let list = try await api.trainsBetween(from: "ndls", to: "mmct", date: IST.isoDay(Date()))
        #expect(!list.isEmpty)
        let results = TripBuilder.results(list)
        #expect(results.count == list.count)
        #expect(results.allSatisfy { $0.times.contains("→") && $0.number.count == 5 })
    }

    @Test func punctuality() async throws {
        let value = TripBuilder.punctuality(try await api.punctuality(number: "12951"))
        #expect(!value.stations.isEmpty)
        #expect(!value.lastRuns.isEmpty)
        #expect(value.lastRuns.allSatisfy { $0.day.count == 3 })
    }

    @Test func search() async throws {
        let trains = try await api.searchTrains("rajdhani")
        #expect(trains.contains { $0.number == "12951" })
        let stations = try await api.searchStations("delhi")
        #expect(stations.contains { $0.code == "NDLS" })
    }

    @Test func unknownThingsAreNotFound() async {
        await expectError(.notFound) { _ = try await api.train(number: "99999") }
        await expectError(.notFound) { _ = try await api.pnr("1234567890") }
        await expectError(.notFound) { _ = try await api.share(code: "ZZZZZZ") }
    }

    @Test func invalidRequestsAreRejected() async {
        await expectError(.badRequest) { _ = try await api.train(number: "12") }
        await expectError(.badRequest) { _ = try await api.searchTrains("a") }
        await expectError(.badRequest) { _ = try await api.trainsBetween(from: "NDLS", to: "MMCT", date: "tomorrow") }
    }

    @Test func sharingATripWithAFriend() async throws {
        let train = try await api.train(number: "12951")
        let trip = SharedTripDTO(trainNumber: "12951", date: train.date, fromCode: "MMCT", toCode: "NDLS")
        let created = try await api.createShare(ShareRequest(name: "Test Friend", trips: [trip]))
        #expect(created.code.count == 6)
        #expect(created.name == "Test Friend")

        let fetched = try await api.share(code: created.code.lowercased())
        #expect(fetched.trips == [trip])

        let friend = TripBuilder.friend(share: fetched, trip: trip, train: train, now: Date())
        #expect(friend.travelling)
        #expect(friend.initials == "TF")
        #expect(friend.position != nil)

        let emptied = try await api.updateShare(code: created.code, key: created.key, ShareRequest(name: "Test Friend", trips: []))
        #expect(emptied.trips.isEmpty)

        try await api.deleteShare(code: created.code, key: created.key)
        await expectError(.notFound) { _ = try await api.share(code: created.code) }
    }

    private func expectError(_ kind: APIError.Kind, _ body: () async throws -> Void) async {
        do {
            try await body()
            Issue.record("Expected a \(kind) error")
        } catch let error as APIError {
            #expect(error.kind == kind)
            #expect(!error.message.isEmpty)
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }
}

import Foundation
import Testing
@testable import TrainyCore

@Suite struct RailMapTests {
    @Test func ticketsScoreOncePerRoundAndMissingOneBreaksTheStreak() {
        var game = TicketRun()
        game.catchTicket()
        game.catchTicket()
        #expect(game.score == 10)
        game.advance(1.5)
        game.catchTicket()
        #expect(game.score == 30)
        game.advance(3)
        #expect(game.streak == 0)
        game.catchTicket()
        game.advance(30)
        game.catchTicket()
        #expect(game.score == 40)
        #expect(game.finished && game.secondsLeft == 0)
    }

    @Test func bundledStationsAndClustering() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Sources/Trainy/Stations.txt")
        let directory = RailDirectory(try String(contentsOf: file, encoding: .utf8))
        #expect(directory.stations.count == 8697)
        #expect(directory.matching(" ndls ").first?.name == "New Delhi")
        #expect(directory.matching("howrah").contains { $0.code == "HWH" })
        #expect(directory.matching("   ").count == directory.stations.count)
        let clusters = StationCluster.visible(directory.stations, center: Coordinate(latitude: 22, longitude: 83),
                                              latitudeSpan: 34, longitudeSpan: 32, columns: 7, rows: 6)
        #expect(clusters.count <= 2 * 8 * 7)
        // Fixed to the map: a small pan at the same zoom keeps the same groups.
        let panned = StationCluster.visible(directory.stations, center: Coordinate(latitude: 22.3, longitude: 83.2),
                                            latitudeSpan: 34, longitudeSpan: 32, columns: 7, rows: 6)
        let moved = Set(panned.map(\.id)).subtracting(clusters.map(\.id))
        #expect(moved.count <= 4)
        #expect(Set(clusters.flatMap(\.stations).map(\.code)).count == 8656)
        #expect(Set(clusters.map(\.id)).count == clusters.count)
    }

    @Test func viewportExcludesUnknownAndDistantLocations() {
        let directory = RailDirectory("A|Alpha|22|83\r\nB|Beta||\nC|Gamma|0|0\nD|Delhi|28|77")
        #expect(directory.stations.count == 4)
        let clusters = StationCluster.visible(directory.stations, center: Coordinate(latitude: 22, longitude: 83),
                                              latitudeSpan: 1, longitudeSpan: 1, columns: 6, rows: 6)
        #expect(clusters.map(\.id) == ["A"])
    }

    @Test func positionFeedDeduplicatesRunsAndExpiresAtTwentyMinutes() async throws {
        let json = """
        {"data":[{"number":"12951","name":"Mumbai Rajdhani","date":"2026-12-09",
        "live":{"status":"running","lat":21.1,"lon":73.2,"updatedAt":"2026-12-09T22:10:00+05:30","estimated":true}}]}
        """
        let stub = StubTransport(Data(json.utf8), status: 200)
        let api = TrainyAPI(baseURL: URL(string: "https://api.example.test")!, transport: stub)
        let trains = try await api.runningTrains()
        #expect(stub.requests.first?.url?.path == "/v1/trains/running")
        let time = try #require(trains.first?.live.updatedAt)
        #expect(trains.first?.live.estimated == true)
        #expect(RunningTrain.current(trains + trains, now: time).map(\.id) == ["12951:2026-12-09"])
        #expect(RunningTrain.current(trains, now: time.addingTimeInterval(1200)).isEmpty)
    }

    @Test func headingFollowsTrackDirection() {
        let point = Coordinate(latitude: 22, longitude: 80)
        #expect(point.bearing(to: point) == nil)
        #expect(point.bearing(to: Coordinate(latitude: 23, longitude: 80)) == 0)
        #expect(point.bearing(to: Coordinate(latitude: 21, longitude: 80)) == 180)
    }
}

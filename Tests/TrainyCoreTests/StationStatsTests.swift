import Foundation
import Testing
@testable import TrainyCore

@Suite struct StationStatsTests {
    /// The shape `GET /v1/stations/stats` answers with (backend contract.ts).
    static let json = """
    { "data": { "window": "3h", "region": "all", "generatedAt": "2026-12-09T22:10:00+05:30",
      "stations": [
        { "code": "NDLS", "name": "New Delhi", "region": "north", "lat": 28.64, "lon": 77.22,
          "departures": { "count": 12, "onTimePercent": 41, "averageDelayMinutes": 72, "cancelledPercent": 4 },
          "arrivals": { "count": 8, "onTimePercent": 38, "averageDelayMinutes": 52, "cancelledPercent": 0 }, "severity": "major" },
        { "code": "MMCT", "name": "Mumbai Central", "region": "west", "lat": 18.97, "lon": 72.82,
          "departures": { "count": 10, "onTimePercent": 92, "averageDelayMinutes": 3, "cancelledPercent": 0 },
          "arrivals": null, "severity": "good" },
        { "code": "XYZ", "name": "Somewhere", "region": null, "lat": null, "lon": null,
          "departures": null, "arrivals": { "count": 2, "onTimePercent": 50, "averageDelayMinutes": 20, "cancelledPercent": 0 }, "severity": "minor" }
      ] }, "meta": { "source": "trainy" } }
    """

    @Test func decodesAndAsksTheRightURL() async throws {
        let stub = StubTransport(Data(Self.json.utf8), status: 200)
        let api = TrainyAPI(baseURL: URL(string: "https://api.example.test")!, transport: stub)
        let stats = try await api.stationStats(window: .today, region: .north)
        let url = try #require(stub.requests.first?.url)
        #expect(url.path == "/v1/stations/stats")
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        #expect(Set(items.map { "\($0.name)=\($0.value ?? "")" }) == ["window=today", "region=north"])
        #expect(stats.stations.count == 3)
        let delhi = stats.stations[0]
        #expect(delhi.severity == .major)
        #expect(delhi.onTimePercent == 40)
        #expect(delhi.trains == 20)
        #expect(stats.stations[2].coordinate == nil)
        #expect(stats.stations[1].arrivals == nil)
    }

    @Test func groupsWorstFirstAndLeavesMineOut() throws {
        struct Envelope: Decodable { let data: StationStatsDTO }
        let stats = try Fixtures.decode(Envelope.self, Self.json).data
        let groups = StationBoardSummary.groups(stats.stations, mine: ["MMCT"])
        #expect(groups.map(\.title) == ["Major Issues", "Minor Delays"])
        #expect(StationBoardSummary.delay(0) == "On time")
        #expect(StatsWindow.threeHours.rawValue == "3h")
    }
}

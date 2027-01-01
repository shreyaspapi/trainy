import Foundation
import Testing
@testable import TrainyCore

@Suite struct PassportRoutesStatesTests {
    private func trip(_ from: String, _ to: String, _ date: String, cancelled: Bool? = nil) -> PastTrip {
        PastTrip(
            number: "12951", name: "Test Exp", fromCode: from, toCode: to, fromCity: from, toCity: to,
            date: date, distanceKm: 500, durationMinutes: 600, delayMinutes: 0, classCode: "3A", cancelled: cancelled
        )
    }

    @Test func routesCountBothDirectionsTogether() {
        let trips = [
            trip("NDLS", "MMCT", "2025-03-01"),
            trip("MMCT", "NDLS", "2024-01-10"),
            trip("NDLS", "MMCT", "2026-05-02"),
            trip("PUNE", "CSMT", "2026-06-01"),
            trip("CSMT", "PUNE", "2026-06-03"),
            trip("HWH", "NJP", "2026-07-01"),
            trip("SBC", "MAS", "2025-01-01"),
            // A cancelled train counts towards nothing.
            trip("HWH", "NJP", "2026-08-01", cancelled: true),
        ]
        let routes = Passport.topRoutes(trips)
        // Named in the direction of the first trip, with an en dash.
        #expect(routes.map(\.key) == ["MMCT–NDLS", "PUNE–CSMT", "HWH–NJP", "SBC–MAS"])
        #expect(routes.map(\.trips) == [3, 2, 1, 1])
        #expect(Passport.insights(trips).topRoutes == routes)
        #expect(Passport.topRoutes([]).isEmpty)
    }

    @Test func statesCountOncePerTrip() {
        let trips = [
            trip("MMCT", "NDLS", "2026-01-01"),
            // Both ends in Maharashtra: one trip for Maharashtra, not two.
            trip("PUNE", "CSMT", "2026-01-02"),
            trip("ADI", "MMCT", "2026-01-03"),
            // An unknown station counts for nothing.
            trip("XYZ", "NDLS", "2026-01-04"),
            trip("HWH", "NDLS", "2026-01-05", cancelled: true),
        ]
        let states = Passport.statesVisited(trips)
        #expect(states.map(\.name) == ["Maharashtra", "Delhi", "Gujarat"])
        #expect(states.map(\.trips) == [3, 2, 1])
        #expect(states.map(\.code) == ["MH", "DL", "GJ"])
        // Matches the states figure on the card.
        #expect(Passport.stats(trips, year: nil).states == "\(states.count)")
    }

    @Test func regionTotals() {
        let regions = Passport.regions(visited: [])
        #expect(regions.map(\.name) == ["North", "West", "South", "East", "Central", "North East"])
        #expect(regions.map(\.total) == [10, 4, 8, 4, 2, 8])
        #expect(regions.reduce(0) { $0 + $1.total } == Passport.stateCount)
        #expect(regions.allSatisfy { $0.visited == 0 })

        let all = Passport.regionStates.flatMap(\.states)
        #expect(Set(all).count == 36)
        #expect(Set(all) == Set(Passport.stateCodes.keys))
        // Every state a station is in belongs to a region, spelled the same way.
        #expect(Set(Passport.stateByStation.values).isSubset(of: Set(all)))

        let info = Passport.insights([
            trip("MMCT", "NDLS", "2026-01-01"),
            trip("HWH", "GHY", "2026-01-02"),
            trip("JAT", "BPL", "2026-01-03"),
        ])
        let visited = Dictionary(uniqueKeysWithValues: info.regions.map { ($0.name, $0.visited) })
        #expect(visited == ["North": 2, "West": 1, "South": 0, "East": 1, "Central": 1, "North East": 1])
    }
}

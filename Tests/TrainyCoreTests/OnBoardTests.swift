import Testing
@testable import TrainyCore

@Suite struct OnBoardTests {
    /// The sample Rajdhani, running near Godhra, made to look like a real trip.
    private var live: Trip {
        var trip = SampleData.trips[0]
        trip.isSample = false
        return trip
    }

    private func c(_ lat: Double, _ lon: Double) -> Coordinate { Coordinate(latitude: lat, longitude: lon) }

    @Test func distanceBetweenTwoCities() {
        // Mumbai Central to New Delhi is about 1,150 km in a straight line.
        let d = OnBoard.distance(c(18.97, 72.82), c(28.64, 77.22))
        #expect(abs(d - 1_150_000) < 20_000)
    }

    @Test func distanceToLineMeasuresToTheClosestPiece() {
        // A line running north along longitude 75. One degree of longitude
        // at latitude 20 is about 104.6 km, so 0.01 is about 1,046 m.
        let line = [c(19, 75), c(21, 75)]
        let beside = OnBoard.distance(from: c(20, 75.01), toLine: line)!
        #expect(abs(beside - 1_046) < 20)
        // Beyond the end of the line, the distance is to the end point.
        let past = OnBoard.distance(from: c(21.1, 75), toLine: line)!
        #expect(abs(past - 11_120) < 50)
        #expect(OnBoard.distance(from: c(20, 75), toLine: []) == nil)
    }

    @Test func onTheTrainIsOnBoard() {
        // Right where the train is (Vadodara to Godhra stretch).
        #expect(OnBoard.isOnBoard(live, at: live.position!))
        // About 500 m off the line, still close to the train.
        #expect(OnBoard.isOnBoard(live, at: c(22.785, 73.61)))
    }

    @Test func farFromTheLineIsNotOnBoard() {
        // About 5 km off the line next to the train.
        #expect(!OnBoard.isOnBoard(live, at: c(22.83, 73.61)))
        // At home in Bengaluru.
        #expect(!OnBoard.isOnBoard(live, at: c(12.97, 77.59)))
    }

    @Test func onTheLineButFarFromTheTrainIsNotOnBoard() {
        // Waiting at Kota, on the same line but hundreds of km ahead.
        #expect(!OnBoard.isOnBoard(live, at: c(25.18, 75.85)))
    }

    @Test func withoutATrainPositionTheLineIsEnough() {
        let line = [c(19, 75), c(21, 75)]
        #expect(OnBoard.isOnBoard(at: c(20, 75.005), isLive: true, lines: [line], trainPosition: nil))
        #expect(!OnBoard.isOnBoard(at: c(20, 75.05), isLive: true, lines: [line], trainPosition: nil))
    }

    @Test func theClosestDrawingOfTheTrackCounts() {
        // Two stops 200 km apart joined by a straight line, while the track bends
        // 20 km east through a station passed without stopping.
        let straight = [c(19, 75), c(21, 75)]
        let stations = [c(19, 75), c(20, 75.19), c(21, 75)]
        let rider = c(20, 75.19)
        #expect(!OnBoard.isOnBoard(at: rider, isLive: true, lines: [straight], trainPosition: nil))
        #expect(OnBoard.isOnBoard(at: rider, isLive: true, lines: [straight, stations], trainPosition: nil))
    }

    @Test func stationLineRunsThroughStopsAndPassedStations() {
        let trip = live
        let line = OnBoard.stationLine(trip)
        let passed = trip.stops.flatMap { $0.passing.compactMap(\.coordinate) }
        #expect(line.count == trip.stops.filter { $0.coordinate.latitude != 0 || $0.coordinate.longitude != 0 }.count + passed.count)
        #expect(line.first == trip.stops.first?.coordinate)
    }

    @Test func aTrainThatIsNotRunningHasNobodyOnBoard() {
        let line = [c(19, 75), c(21, 75)]
        #expect(!OnBoard.isOnBoard(at: c(20, 75), isLive: false, lines: [line], trainPosition: c(20, 75)))
        // An upcoming sample trip.
        var upcoming = SampleData.trips.first { !$0.isLive && !$0.route.isEmpty }!
        upcoming.isSample = false
        #expect(!OnBoard.isOnBoard(upcoming, at: upcoming.route[0]))
        // A route-less live trip has nothing to match against.
        #expect(!OnBoard.isOnBoard(at: c(20, 75), isLive: true, lines: [[]], trainPosition: nil))
    }

    @Test func sampleTripsNeverCount() {
        let sample = SampleData.trips[0]
        #expect(!OnBoard.isOnBoard(sample, at: sample.position!))
    }

    @Test func placingMovesTheTrainToThePhone() {
        let here = c(22.81, 73.95)
        let placed = OnBoard.placing(live, at: here)
        #expect(placed.position == here)
        #expect(placed.coveredRoute.last == here)
        #expect(placed.id == live.id)
    }
}

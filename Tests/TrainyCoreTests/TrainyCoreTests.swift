import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import TrainyCore

@Suite struct FormattingTests {
    @Test func spans() {
        #expect(Format.span(minutes: 0) == "0m")
        #expect(Format.span(minutes: 14) == "14m")
        #expect(Format.span(minutes: 60) == "1h")
        #expect(Format.span(minutes: 622) == "10h 22m")
        #expect(Format.span(minutes: 1440) == "1d")
        #expect(Format.span(minutes: 2520) == "1d 18h")
        #expect(Format.span(minutes: -5) == "0m")
    }

    @Test func countdowns() {
        #expect(Format.countdown(minutes: 622) == ("10h", "22 MINUTES"))
        #expect(Format.countdown(minutes: 61) == ("1h", "1 MINUTE"))
        #expect(Format.countdown(minutes: 2520) == ("1d", "18 HOURS"))
        #expect(Format.countdown(minutes: 1500) == ("1d", "1 HOUR"))
        #expect(Format.countdown(minutes: 9) == ("9m", "TO GO"))
    }

    @Test func numbers() {
        #expect(Format.grouped(0) == "0")
        #expect(Format.grouped(999) == "999")
        #expect(Format.grouped(1386) == "1,386")
        #expect(Format.grouped(1234567) == "1,234,567")
        #expect(Format.km(2392) == "2,392 km")
        #expect(Format.rupees(3085) == "₹3,085")
    }

    @Test func pnrIsGroupedOnlyWhenTenDigits() {
        #expect(Format.pnr("8524631907") == "852 463 1907")
        #expect(Format.pnr("852 463 1907") == "852 463 1907")
        #expect(Format.pnr("12345") == "12345")
    }

    @Test func names() {
        #expect(Format.city(fromStation: "Mumbai Central") == "Mumbai")
        #expect(Format.city(fromStation: "Howrah Jn") == "Howrah")
        #expect(Format.city(fromStation: "KSR Bengaluru") == "Bengaluru")
        #expect(Format.city(fromStation: "New Delhi") == "New Delhi")
        #expect(Format.shortTrainName("Karnataka Express") == "Karnataka")
        #expect(Format.shortTrainName("Mumbai Rajdhani") == "Mumbai Rajdhani")
        #expect(Format.initials("Aarav Mehta") == "AM")
        #expect(Format.initials("priya") == "P")
        #expect(Format.initials("") == "?")
    }

    @Test func timesAreAlwaysIndianTime() {
        let date = Fixtures.date("2026-12-09T11:30:00Z")
        #expect(IST.time(date) == "17:00")
        #expect(IST.weekday(date) == "Wed")
        #expect(IST.longDate(date) == "Wed, 9 Dec 2026")
        #expect(IST.isoDay(Fixtures.date("2026-12-09T20:00:00Z")) == "2026-12-10")
        #expect(IST.date(isoDay: "2026-12-10").map(IST.isoDay) == "2026-12-10")
    }
}

@Suite struct TripBuilderTests {
    let now = Fixtures.date("2026-12-09T22:10:00+05:30")

    @Test func runningTrainWithConfirmedTicket() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.confirmedPNR)
        let trip = TripBuilder.trip(train: train, pnr: pnr, now: now)

        #expect(trip.id == "12951-2026-12-09")
        #expect(trip.isLive)
        #expect(!trip.hasArrived)
        #expect(trip.fromCity == "Mumbai")
        #expect(trip.toCity == "New Delhi")
        #expect(trip.dep == "17:00")
        #expect(trip.arr == "08:32")
        #expect(trip.depDay == "Wed")
        #expect(trip.arrDay == "Thu")
        #expect(trip.depPlatform == "5")
        #expect(trip.arrPlatform == "3")
        #expect(trip.countdownBig == "10h")
        #expect(trip.countdownSmall == "22 MINUTES")
        #expect(trip.headline == "Arrives in 10h 22m")
        #expect(trip.statusLabel == "Arrives")
        #expect(trip.statusValue == "On Time")
        #expect(trip.statusKind == .good)
        #expect(trip.liveText == "Near Godhra")
        #expect(trip.nextText == "Next Ratlam Jn 00:27")
        #expect(trip.speed == "118 km/h")
        #expect(trip.distance == "1,386 km")
        #expect(trip.duration == "15h 32m")
        #expect(trip.pnr == "852 463 1907")
        #expect(trip.fare == "₹3,085")
        #expect(trip.chart == "Prepared")
        #expect(trip.confirmChance == nil)
        #expect(trip.seat?.coach == "B4")
        #expect(trip.seat?.berth == 23)
        #expect(trip.passengers.first?.current == "B4 · 23")
        #expect(trip.journeyDate == "2026-12-09")
        #expect(trip.formation == ["ENG", "A1", "B4", "B3"])

        // 60 of the 197 minutes between Vadodara (392 km) and Ratlam (653 km) have passed.
        let covered = 392 + (653 - 392) * (60.0 / 197.0)
        #expect(abs(trip.progress - covered / 1386) < 0.001)
        #expect(trip.toGo == Format.km(Int((1386 - covered).rounded())))

        // The reported position sits on the third route vertex.
        #expect(trip.position == Coordinate(latitude: 22.78, longitude: 73.61))
        #expect(trip.liveIndex == 2)
        #expect(trip.coveredRoute.count == 3)
    }

    @Test func stopsOfARunningTrain() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let trip = TripBuilder.trip(train: train, pnr: nil, now: now)

        #expect(trip.stops.map(\.state) == [.departed, .departed, .next, .upcoming])
        #expect(trip.stops[0].delay == "On time")
        #expect(trip.stops[0].eta == "Departed")
        #expect(trip.stops[1].delay == "+4 min")
        #expect(trip.stops[1].delayKind == .warn)
        #expect(trip.stops[2].delay == "ETA 00:27")
        #expect(trip.stops[2].eta == "in 2h 17m")
        #expect(trip.stops[2].platform == "4")
        #expect(trip.stops[3].time == "08:32")
        #expect(trip.stops[3].km == 1386)
        #expect(trip.nextStop?.code == "RTM")
        #expect(trip.pnr.isEmpty)
        #expect(!trip.hasTicket)
        #expect(trip.fare == "–")
    }

    @Test func upcomingTrainWithWaitlistedTicket() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.waitlistPNR)
        let trip = TripBuilder.trip(train: train, pnr: pnr, now: now)

        #expect(!trip.isLive)
        #expect(!trip.hasArrived)
        #expect(trip.countdownBig == "8d")
        #expect(trip.countdownSmall == "22 HOURS")
        #expect(trip.headline == "Departs in 8d 22h")
        #expect(trip.statusLabel == "Waitlist")
        #expect(trip.statusValue == "WL 12")
        #expect(trip.statusKind == .warn)
        #expect(trip.confirmChance == 0.82)
        #expect(trip.seat == nil)
        #expect(trip.progress == 0)
        #expect(trip.position == nil)
        #expect(trip.speed == "–")
        #expect(trip.toCity == "Bengaluru")
        #expect(trip.shortName == "Karnataka")
        #expect(trip.stops.allSatisfy { $0.delay == "Scheduled" })
        #expect(trip.stops[1].platform == "–")
        // No geometry from the backend: the line is drawn through the stops.
        #expect(trip.route.count == 3)
    }

    @Test func upcomingTrainWithoutTicketShowsDepartureTime() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain)
        let trip = TripBuilder.trip(train: train, pnr: nil, now: now)
        #expect(trip.statusLabel == "Departs")
        #expect(trip.statusValue == "20:20")
        #expect(trip.statusKind == .neutral)
    }

    @Test func ticketForPartOfTheRouteUsesThatPart() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.midRoutePNR)
        let trip = TripBuilder.trip(train: train, pnr: pnr, now: now)

        #expect(trip.fromCode == "BRC")
        #expect(trip.toCode == "RTM")
        #expect(trip.dep == "21:06")
        #expect(trip.arr == "00:27")
        #expect(trip.distance == "261 km")
        #expect(trip.headline == "Arrives in 2h 17m")
        #expect(abs(trip.progress - 60.0 / 197.0) < 0.001)
        #expect(trip.fare == "–")
    }

    @Test func ticketIsNotLiveBeforeBoarding() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        // Ratlam to New Delhi: the train is still short of Ratlam.
        let later = Fixtures.midRoutePNR
            .replacingOccurrences(of: #""RTM", "name": "Ratlam Jn""#, with: #""NDLS", "name": "New Delhi""#)
            .replacingOccurrences(of: #""BRC", "name": "Vadodara Jn""#, with: #""RTM", "name": "Ratlam Jn""#)
        let trip = TripBuilder.trip(train: train, pnr: try Fixtures.decode(PNRDTO.self, later), now: now)
        #expect(trip.fromCode == "RTM")
        #expect(!trip.isLive)
        #expect(!trip.hasArrived)
        #expect(trip.headline.hasPrefix("Departs in"))
    }

    @Test func ticketArrivesWhileTheTrainRunsOn() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        // Mumbai to Vadodara: the train has already left Vadodara.
        let earlier = Fixtures.midRoutePNR
            .replacingOccurrences(of: #""BRC", "name": "Vadodara Jn""#, with: #""MMCT", "name": "Mumbai Central""#)
            .replacingOccurrences(of: #""RTM", "name": "Ratlam Jn""#, with: #""BRC", "name": "Vadodara Jn""#)
        let trip = TripBuilder.trip(train: train, pnr: try Fixtures.decode(PNRDTO.self, earlier), now: now)
        #expect(trip.toCode == "BRC")
        #expect(trip.hasArrived)
        #expect(!trip.isLive)
        #expect(trip.countdownSmall == "ARRIVED")
    }

    @Test func arrivedTrain() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain.replacingOccurrences(of: "\"running\"", with: "\"arrived\""))
        let trip = TripBuilder.trip(train: train, pnr: nil, now: Fixtures.date("2026-12-10T09:00:00+05:30"))
        #expect(trip.hasArrived)
        #expect(!trip.isLive)
        #expect(trip.progress == 1)
        #expect(trip.countdownSmall == "ARRIVED")
        #expect(trip.headline == "Arrived at 08:32")
        #expect(trip.statusLabel == "Arrived")
    }

    @Test func cancelledTrain() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.upcomingTrain.replacingOccurrences(of: "\"not_started\"", with: "\"cancelled\""))
        let trip = TripBuilder.trip(train: train, pnr: nil, now: now)
        #expect(!trip.isLive)
        #expect(trip.statusValue == "Cancelled")
        #expect(trip.statusKind == .bad)
        #expect(trip.headline == "Cancelled")
        #expect(trip.stops.allSatisfy { $0.delay == "Cancelled" })
    }

    @Test func lateTrainIsMarkedLate() throws {
        let json = Fixtures.runningTrain.replacingOccurrences(of: "\"speedKmh\": 118, \"delayMinutes\": 0", with: "\"speedKmh\": 80, \"delayMinutes\": 75")
        let trip = TripBuilder.trip(train: try Fixtures.decode(TrainDTO.self, json), pnr: nil, now: now)
        #expect(trip.statusValue == "1h 15m Late")
        #expect(trip.statusKind == .bad)
    }

    @Test func positionIsEstimatedWhenTheBackendHasNoCoordinates() throws {
        let json = Fixtures.runningTrain.replacingOccurrences(of: "\"lat\": 22.78, \"lon\": 73.61, \"speedKmh\": 118", with: "\"lat\": null, \"lon\": null, \"speedKmh\": null")
        let trip = TripBuilder.trip(train: try Fixtures.decode(TrainDTO.self, json), pnr: nil, now: now)
        let fraction = 60.0 / 197.0
        let position = try #require(trip.position)
        #expect(abs(position.latitude - (22.31 + (23.33 - 22.31) * fraction)) < 0.0001)
        #expect(abs(position.longitude - (73.18 + (75.04 - 73.18) * fraction)) < 0.0001)
        #expect(trip.speed == "–")
        #expect(trip.liveIndex == 1)
    }

    @Test func stationBoard() throws {
        let rows = TripBuilder.board(try Fixtures.decode(BoardDTO.self, Fixtures.board), arrivals: false)
        #expect(rows.count == 4)
        #expect(rows[0].status == "Boarding now")
        #expect(rows[0].hot)
        #expect(rows[0].platform == "12")
        #expect(rows[0].place == "to Sealdah")
        #expect(rows[1].status == "Expected 17:40 · 25m late")
        #expect(rows[1].kind == .warn)
        #expect(rows[2].cancelled)
        #expect(rows[2].platform == "–")
        #expect(rows[3].status == "On Time")
        #expect(rows[3].platform == "–")

        let arrivals = TripBuilder.board(try Fixtures.decode(BoardDTO.self, Fixtures.board), arrivals: true)
        #expect(arrivals[0].place == "from New Delhi")
        #expect(arrivals[3].place == "from –")
    }

    @Test func trainsBetweenStationsAreSortedByDeparture() throws {
        let results = TripBuilder.results(try Fixtures.decode([BetweenDTO].self, Fixtures.between))
        #expect(results.map(\.number) == ["12904", "12952", "22210"])
        #expect(results[0].times == "07:20 → 05:05")
        #expect(results[0].duration == "21h 45m")
        #expect(results[0].punctuality == "Avg 35m late")
        #expect(results[0].punctualityKind == .warn)
        #expect(results[0].classes[0].kind == .warn)
        #expect(results[0].classes[1].status == "–")
        #expect(results[0].classes[1].fare == "")
        #expect(results[1].punctuality == "No delay data")
        #expect(results[1].classes.isEmpty)
        #expect(results[2].punctuality == "Avg 10m late")
        #expect(results[2].classes[0].fare == "₹2,560")
        #expect(results[2].classes[0].kind == .good)
        // The run to follow: the day it left its origin, when the server says.
        #expect(results[2].startDate == "2026-12-14")
        #expect(results[0].startDate == nil)
    }

    @Test func punctuality() throws {
        let value = TripBuilder.punctuality(try Fixtures.decode(PunctualityDTO.self, Fixtures.punctuality))
        #expect(value.averageDelay == 12)
        #expect(value.onTimePercent == 71)
        #expect(value.stations.map(\.minutes) == [9, 14])
        #expect(value.lastRuns.map(\.day) == ["Mon", "Tue"])
        #expect(value.lastRuns.map(\.delay) == ["0", "+31"])
        #expect(value.disruptions.first?.title == "Diverted")
    }

    @Test func friendFromAShare() throws {
        let share = try Fixtures.decode(ShareDTO.self, Fixtures.share)
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        #expect(share.trips.count == 2)
        let friend = TripBuilder.friend(share: share, trip: share.trips[0], train: train, now: now, moreTrips: 1)
        #expect(friend.id == "K7Q2MX")
        #expect(friend.initials == "AM")
        #expect(friend.travelling)
        #expect(friend.train == "12951 Mumbai Rajdhani · Near Godhra")
        #expect(friend.status == "On Time")
        #expect(friend.dep == "17:00")
        #expect(friend.arr == "08:32")
        #expect(friend.position != nil)
        #expect(friend.shareCode == "K7Q2MX")
        #expect(friend.moreTrips == 1)
        #expect(!friend.addedByMe)
        // The colour depends only on the code, so it is the same on every launch.
        #expect(TripBuilder.friend(share: share, trip: share.trips[0], train: train, now: now).colorHex == friend.colorHex)
        #expect(TripBuilder.idleFriend(share: share).colorHex == friend.colorHex)
    }

    @Test func idleFriendHasNoTrain() throws {
        let share = try Fixtures.decode(ShareDTO.self, Fixtures.share)
        let friend = TripBuilder.idleFriend(share: share)
        #expect(friend.name == "Aarav Mehta")
        #expect(!friend.travelling)
        #expect(friend.route.isEmpty)
        #expect(friend.position == nil)
    }

    @Test func whichFriendTrainsToTry() {
        func trip(_ date: String) -> SharedTripDTO { SharedTripDTO(trainNumber: "12951", date: date, fromCode: "MMCT", toCode: "NDLS") }
        let trips = [trip("2026-12-20"), trip("2026-12-07"), trip("2026-12-09"), trip("2026-12-08"), trip("2026-12-25")]
        let picked = TripBuilder.tripsToTry(trips, today: "2026-12-09")
        #expect(picked.recent.map(\.date) == ["2026-12-09", "2026-12-08"])
        #expect(picked.next?.date == "2026-12-20")

        let future = TripBuilder.tripsToTry([trip("2026-12-25")], today: "2026-12-09")
        #expect(future.recent.isEmpty)
        #expect(future.next?.date == "2026-12-25")
        #expect(TripBuilder.tripsToTry([], today: "2026-12-09").next == nil)
    }

    @Test func pastTripRecord() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let pnr = try Fixtures.decode(PNRDTO.self, Fixtures.confirmedPNR)
        let record = TripBuilder.pastTrip(train: train, pnr: pnr, now: now)
        #expect(record.id == "12951-2026-12-09")
        #expect(record.distanceKm == 1386)
        #expect(record.durationMinutes == 932)
        #expect(record.classCode == "3A")
        #expect(record.fromCity == "Mumbai")
    }

    @Test func emptyTrainDoesNotCrash() throws {
        let json = """
        { "number": "00000", "name": "Unknown", "date": "2026-12-09",
          "from": { "code": "A", "name": "A" }, "to": { "code": "B", "name": "B" },
          "distanceKm": null, "durationMinutes": null, "stops": [], "route": [], "live": null, "formation": [] }
        """
        let trip = TripBuilder.trip(train: try Fixtures.decode(TrainDTO.self, json), pnr: nil, now: now)
        #expect(trip.stops.isEmpty)
        #expect(trip.route.isEmpty)
        #expect(trip.dep == "–")
        #expect(trip.position == nil)
    }
}

@Suite struct APITests {
    let base = URL(string: "http://example.test:8787")!

    @Test func readsTheEnvelope() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        let api = TrainyAPI(baseURL: base, transport: transport)
        let train = try await api.train(number: "12951", date: "2026-12-09")
        #expect(train.name == "Mumbai Rajdhani")
        #expect(train.stops.count == 4)
        let request = try #require(transport.requests.first)
        #expect(request.url?.absoluteString == "http://example.test:8787/v1/trains/12951?date=2026-12-09")
        #expect(request.httpMethod == "GET")
    }

    @Test func leavesOutMissingQueryValues() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        _ = try await TrainyAPI(baseURL: base, transport: transport).train(number: "12951")
        #expect(transport.requests.first?.url?.absoluteString == "http://example.test:8787/v1/trains/12951")
    }

    @Test func asksForABookingByItsBoardingStation() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        let api = TrainyAPI(baseURL: base, transport: transport)
        _ = try await api.train(number: "12951", date: "2026-12-10", from: "kota")
        #expect(transport.requests.last?.url?.absoluteString == "http://example.test:8787/v1/trains/12951?date=2026-12-10&from=KOTA")
        // A station without a date means nothing to the server, so it is not sent.
        _ = try await api.train(number: "12951", from: "KOTA")
        #expect(transport.requests.last?.url?.absoluteString == "http://example.test:8787/v1/trains/12951")
    }

    @Test func boardAndBetweenQueries() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.board))
        let api = TrainyAPI(baseURL: base, transport: transport)
        _ = try await api.board(station: "ndls", arrivals: true, hours: 2)
        #expect(transport.requests.last?.url?.absoluteString == "http://example.test:8787/v1/stations/NDLS/board?hours=2&type=arrivals")

        transport.reply = (Fixtures.envelope(Fixtures.between), 200)
        let list = try await api.trainsBetween(from: "ndls", to: "mmct", date: "2026-12-15")
        #expect(list.count == 3)
        #expect(transport.requests.last?.url?.absoluteString == "http://example.test:8787/v1/trains/between?date=2026-12-15&from=NDLS&to=MMCT")
    }

    @Test func pnrIsSentAsDigitsOnly() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.confirmedPNR))
        let pnr = try await TrainyAPI(baseURL: base, transport: transport).pnr("852 463 1907")
        #expect(pnr.passengers.count == 1)
        #expect(transport.requests.first?.url?.path == "/v1/pnr/8524631907")
    }

    @Test func mapsServerErrors() async {
        let cases: [(Int, String, APIError.Kind)] = [
            (404, #"{"error":{"code":"not_found","message":"No such train."}}"#, .notFound),
            (404, #"{"error":{"code":"not_running","message":"It leaves on Mon, Fri."}}"#, .notRunning),
            (400, #"{"error":{"code":"bad_request","message":"Bad number."}}"#, .badRequest),
            (429, #"{"error":{"code":"rate_limited","message":"Monthly limit reached."}}"#, .rateLimited),
            (502, #"{"error":{"code":"upstream_unavailable","message":"Railway data is down."}}"#, .upstreamUnavailable),
            (500, "not json", .server),
            (404, "", .notFound),
        ]
        for (status, body, kind) in cases {
            let api = TrainyAPI(baseURL: base, transport: StubTransport(Data(body.utf8), status: status))
            do {
                _ = try await api.train(number: "99999")
                Issue.record("Expected an error for status \(status)")
            } catch let error as APIError {
                #expect(error.kind == kind)
                #expect(!error.message.isEmpty)
            } catch {
                Issue.record("Unexpected error type: \(error)")
            }
        }
    }

    @Test func networkFailureBecomesOffline() async {
        let transport = StubTransport()
        transport.failure = URLError(.notConnectedToInternet)
        do {
            _ = try await TrainyAPI(baseURL: base, transport: transport).health()
            Issue.record("Expected an error")
        } catch let error as APIError {
            #expect(error.kind == .offline)
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }

    @Test func unreadableAnswerBecomesDecodingError() async {
        let api = TrainyAPI(baseURL: base, transport: StubTransport(Data(#"{"data":{"nope":true}}"#.utf8)))
        do {
            _ = try await api.train(number: "12951")
            Issue.record("Expected an error")
        } catch let error as APIError {
            #expect(error.kind == .decoding)
        } catch {
            Issue.record("Unexpected error type: \(error)")
        }
    }

    @Test func healthHasNoEnvelope() async throws {
        let transport = StubTransport(Data(#"{"status":"ok","provider":"sample","budget":{"used":3,"limit":100}}"#.utf8))
        let health = try await TrainyAPI(baseURL: base, transport: transport).health()
        #expect(health.provider == "sample")
        #expect(health.budget?.used == 3)
        #expect(transport.requests.first?.url?.path == "/health")
    }

    @Test func createsAShare() async throws {
        // The backend may answer with or without the envelope; both are read.
        let trip = SharedTripDTO(trainNumber: "12951", date: "2026-12-09", fromCode: "MMCT", toCode: "NDLS")
        for body in [Data(Fixtures.createdShare.utf8), Fixtures.envelope(Fixtures.createdShare)] {
            let transport = StubTransport(body, status: 201)
            let api = TrainyAPI(baseURL: base, transport: transport)
            let share = try await api.createShare(ShareRequest(name: "Aarav Mehta", trips: [trip]))
            #expect(share.code == "K7Q2MX")
            #expect(share.key.count == 43)
            let request = try #require(transport.requests.first)
            #expect(request.httpMethod == "POST")
            #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
            #expect(request.value(forHTTPHeaderField: "X-Share-Key") == nil)
            let sent = try JSONDecoder().decode(ShareRequest.self, from: try #require(request.httpBody))
            #expect(sent.trips == [trip])
        }
    }

    @Test func updatesAndDeletesAShareWithItsKey() async throws {
        let transport = StubTransport(Fixtures.envelope(Fixtures.share))
        let api = TrainyAPI(baseURL: base, transport: transport)
        let share = try await api.updateShare(code: "k7q2mx", key: "secret-key", ShareRequest(name: "Aarav Mehta", trips: []))
        #expect(share.trips.count == 2)
        let update = try #require(transport.requests.first)
        #expect(update.httpMethod == "PUT")
        #expect(update.url?.path == "/v1/shares/K7Q2MX")
        #expect(update.value(forHTTPHeaderField: "X-Share-Key") == "secret-key")

        let deleting = StubTransport(Data(), status: 204)
        try await TrainyAPI(baseURL: base, transport: deleting).deleteShare(code: "K7Q2MX", key: "secret-key")
        #expect(deleting.requests.first?.httpMethod == "DELETE")
        #expect(deleting.requests.first?.value(forHTTPHeaderField: "X-Share-Key") == "secret-key")
    }

    @Test func datesWithFractionalSecondsAreRead() {
        #expect(TrainyAPI.parseDate("2026-12-09T17:00:00.000+05:30") == TrainyAPI.parseDate("2026-12-09T17:00:00+05:30"))
        #expect(TrainyAPI.parseDate("2026-12-09T11:30:00Z") == TrainyAPI.parseDate("2026-12-09T17:00:00+05:30"))
        #expect(TrainyAPI.parseDate("yesterday") == nil)
    }
}

@Suite struct PassportTests {
    @Test func allTimeStats() {
        let stats = Passport.stats(SampleData.pastTrips, year: nil)
        #expect(stats.title == "ALL-TIME TRAINY PASSPORT")
        #expect(stats.trips == "12")
        let distance = SampleData.pastTrips.reduce(0) { $0 + $1.distanceKm }
        #expect(stats.distance == Format.km(distance))
        #expect(stats.topTrain == "Rajdhani Express")
        #expect(stats.topTrainTrips == "5 trips")
        #expect(Passport.delayIsInHours(stats))
        #expect(stats.delayNote.hasPrefix("Delayed trains averaged "))
    }

    @Test func oneYear() {
        let stats = Passport.stats(SampleData.pastTrips, year: 2026)
        #expect(stats.title == "2026 TRAINY PASSPORT")
        #expect(stats.trips == "6")
        #expect(stats.tripsNote == "Longest 2,392 km")
        // MMCT, NDLS, HWH, SBC, RKMP, BSB, MAS
        #expect(stats.stations == "7")
        // Maharashtra, Delhi, West Bengal, Karnataka, Madhya Pradesh, Uttar Pradesh, Tamil Nadu
        #expect(stats.states == "7")
        #expect(Passport.years(SampleData.pastTrips) == [2026, 2025, 2024])
    }

    @Test func noTrips() {
        let stats = Passport.stats([], year: nil)
        #expect(stats.trips == "0")
        #expect(stats.distance == "0 km")
        #expect(stats.delayHours == "0m")
        #expect(!Passport.delayIsInHours(stats))
        #expect(stats.delayNote == "No delayed trains so far")
        #expect(stats.topTrain == "–")
    }

    @Test func sorting() {
        let trips = SampleData.pastTrips
        #expect(Passport.sorted(trips, by: .date).first?.date == "2026-11-23")
        #expect(Passport.sorted(trips, by: .distance).first?.distanceKm == 2845)
        #expect(Passport.sorted(trips, by: .from).first?.fromCity == "Bengaluru")
        #expect(Passport.sorted(trips, by: .train).first?.number == "12002")
    }
}

@Suite struct ArrivalForecastTests {
    @Test func bands() {
        let forecast = ArrivalForecast(delays: [4, 0, 22, 9, 0, 31, 12, 75])
        #expect(forecast.observed == 8)
        #expect(forecast.lateShare == 5.0 / 8)
        // (22 + 9 + 31 + 12 + 75) / 5 = 29.8
        #expect(forecast.averageLate == 30)
        let expected: [Double] = [0.375, 0.25, 0.125, 0.125, 0.125]
        #expect(forecast.bands.map(\.share) == expected)
        #expect(abs(forecast.bands.map(\.share).reduce(0, +) - 1) < 0.0001)
        #expect(SampleData.punctuality.forecast.observed == 7)
    }

    @Test func noRuns() {
        let forecast = ArrivalForecast(delays: [])
        #expect(forecast.observed == 0)
        #expect(forecast.lateShare == 0)
        #expect(forecast.bands.allSatisfy { $0.share == 0 })
    }
}

@Suite struct PassportInsightTests {
    @Test func breakdownOfTheSampleYear() {
        let trips = SampleData.pastTrips.filter { $0.date.hasPrefix("2026-") }
        let info = Passport.insights(trips)
        #expect(info.trips == 6)
        #expect(info.dayTrips + info.overnight + info.multiDay == 6)
        #expect(info.dayTrips == 0)
        #expect(info.multiDay == 2)
        #expect(info.perWeekday.reduce(0, +) == 6)
        #expect(info.perMonth.reduce(0, +) == 6)
        // 23 Nov, 14 Sep and 2 Feb 2026 are Mondays.
        #expect(info.perWeekday[1] == 3)
        #expect(info.perMonth[10] == 1)
        #expect(info.distanceKm == 1386 + 1451 + 2392 + 707 + 759 + 1661)
        #expect(info.averageKm == Int((Double(info.distanceKm) / 6).rounded()))
        #expect(info.shortest?.number == "12002")
        #expect(info.longest?.number == "12627")
        #expect(abs(info.aroundEarth - Double(info.distanceKm) / 40_075) < 0.0001)
        #expect(abs(info.days * 24 * 60 - Double(info.minutes)) < 0.001)
        #expect(info.stationTrail.first == "MAS")
        #expect(info.stationTrail.last == "NDLS")
    }

    @Test func emptyPassport() {
        let info = Passport.insights([])
        #expect(info.trips == 0)
        #expect(info.averageKm == 0)
        #expect(info.shortest == nil)
        #expect(info.stationTrail.isEmpty)
        #expect(Passport.ratio(0) == "0")
    }

    @Test func ratios() {
        #expect(Passport.ratio(0.2134) == "0.21")
        #expect(Passport.ratio(0.02) == "0.02")
        #expect(Passport.ratio(0.0021) == "0.0021")
        #expect(Passport.ratio(3.45) == "3.5" || Passport.ratio(3.45) == "3.4")
        #expect(Passport.ratio(12.4) == "12")
        #expect(Passport.ratio(1) == "1")
    }

    @Test func machineReadableStrip() {
        let issued = Fixtures.date("2026-12-10T11:00:00+05:30")
        let lines = Passport.machineLines(name: "Shreyas Papinwar", period: "All-Time", firstTrip: "2024-12-21", home: "NDLS", issued: issued)
        #expect(lines.count == 2)
        #expect(lines.allSatisfy { $0.count == 44 })
        // The name is shortened so the member date always fits.
        #expect(lines[0] == "ALL<TIME<<SHREYAS<PA<<MEMBER21DEC24<<@TRAINY")
        let short = Passport.machineLines(name: "Shreyas P", period: "2026", firstTrip: "2024-12-21", home: nil, issued: issued)
        #expect(short[0] == "2026<<SHREYAS<P<<MEMBER21DEC24<<<<<<<@TRAINY")
        #expect(lines[1].hasPrefix("ISSUED10DEC26NDLS<"))
        #expect(lines[1].hasSuffix("TRAINY.CO.IN"))
        // A very long name is cut, never overflows.
        let long = Passport.machineLines(name: String(repeating: "A", count: 80), period: "2026", firstTrip: nil, home: nil, issued: issued)
        #expect(long.allSatisfy { $0.count == 44 })
    }
}

@Suite struct SampleDataTests {
    @Test func sampleTripsAreConsistent() {
        #expect(SampleData.trips.count == 3)
        for trip in SampleData.trips {
            #expect(trip.isSample)
            #expect(trip.stops.filter { $0.state == .next }.count == 1)
            #expect(trip.stops.first?.code == trip.fromCode)
            #expect(trip.stops.last?.code == trip.toCode)
            #expect(trip.route.count >= 2)
        }
        #expect(SampleData.trips[0].position != nil)
        #expect(SampleData.trip(forPNR: "852 463 1907")?.number == "12951")
        #expect(SampleData.trip(forPNR: "0000000000") == nil)
    }

    @Test func everyNamedSampleTrainCanBeFollowed() {
        var numbers = Set(SampleData.trains.map(\.number))
        numbers.formUnion(SampleData.results.map(\.number))
        for code in ["NDLS", "MMCT"] {
            for arrivals in [false, true] {
                numbers.formUnion(SampleData.board(code, arrivals: arrivals).map(\.number))
            }
        }
        #expect(numbers.count > 25)
        for number in numbers.sorted() {
            let trip = SampleData.trip(forNumber: number) ?? SampleData.generatedTrip(number: number)
            #expect(trip != nil, "train \(number) cannot be followed")
            guard let trip else { continue }
            #expect(trip.number == number)
            #expect(trip.isSample)
            #expect(trip.stops.count >= 3)
            #expect(trip.stops.first?.code == trip.fromCode)
            #expect(trip.stops.last?.code == trip.toCode)
            #expect(trip.route.count == trip.stops.count || SampleData.trips.contains { $0.id == trip.id })
            #expect(!trip.formation.isEmpty)
        }
        // The hand-written trips are never replaced by generated ones.
        #expect(Set(SampleData.generatedTrainNumbers).isDisjoint(with: SampleData.trips.map(\.number)))
        #expect(SampleData.generatedTrip(number: "99999") == nil)
    }

    @Test func generatedTrainOnTheWay() throws {
        // 12952 leaves New Delhi at 16:55 every day and takes 15 h 40 min.
        let evening = Fixtures.date("2026-12-09T22:10:00+05:30")
        let train = try #require(SampleData.train(number: "12952", now: evening))
        #expect(train.date == "2026-12-09")
        #expect(train.from.code == "NDLS")
        #expect(train.to.code == "MMCT")
        #expect(train.stops.map(\.code) == ["NDLS", "KOTA", "RTM", "BRC", "ST", "MMCT"])
        #expect(train.stops.map(\.status) == ["departed", "departed", "next", "upcoming", "upcoming", "upcoming"])
        #expect(train.stops.first?.scheduledDeparture == Fixtures.date("2026-12-09T16:55:00+05:30"))
        #expect(train.stops.last?.scheduledArrival == Fixtures.date("2026-12-10T08:35:00+05:30"))
        #expect(train.stops.last?.day == 2)
        #expect(train.live?.status == "running")
        #expect(train.live?.description == "Between Kota Jn and Ratlam Jn")

        let trip = try #require(SampleData.generatedTrip(number: "12952", now: evening))
        #expect(trip.id == "12952-2026-12-09")
        #expect(trip.isLive)
        #expect(trip.dep == "16:55")
        #expect(trip.arr == "08:35")
        #expect(trip.headline == "Arrives in 10h 25m")
        #expect(trip.stops.filter { $0.state == .next }.map(\.code) == ["RTM"])
        // Placed between the last and the next stop.
        let position = try #require(trip.position)
        #expect((23.33...25.18).contains(position.latitude))
        #expect((75.04...75.85).contains(position.longitude))
        #expect(trip.progress > 0.2 && trip.progress < 0.6)
    }

    @Test func generatedTrainPicksTheRightRun() throws {
        // Still yesterday's run in the small hours.
        let night = try #require(SampleData.train(number: "12952", now: Fixtures.date("2026-12-10T03:00:00+05:30")))
        #expect(night.date == "2026-12-09")
        #expect(night.live?.status == "running")

        // After it has arrived, the next run is today's.
        let noon = Fixtures.date("2026-12-10T12:00:00+05:30")
        let next = try #require(SampleData.train(number: "12952", now: noon))
        #expect(next.date == "2026-12-10")
        #expect(next.live == nil)
        #expect(next.stops.map(\.status).first == "next")
        let waiting = try #require(SampleData.generatedTrip(number: "12952", now: noon))
        #expect(!waiting.isLive)
        #expect(waiting.headline == "Departs in 4h 55m")

        // A chosen day keeps the clock time.
        let later = try #require(SampleData.train(number: "12952", date: "2026-12-20", now: noon))
        #expect(later.date == "2026-12-20")
        #expect(later.stops.first?.scheduledDeparture == Fixtures.date("2026-12-20T16:55:00+05:30"))
        #expect(later.live == nil)

        // A followed run that has finished shows as arrived.
        let done = try #require(SampleData.generatedTrip(number: "12952", date: "2026-12-08", now: noon))
        #expect(done.hasArrived)
        #expect(done.stops.allSatisfy { $0.state == .departed })
    }

    @Test func search() {
        #expect(SampleData.searchStations("ndls").first?.name == "New Delhi")
        #expect(SampleData.searchStations("mumbai").count == 2)
        #expect(SampleData.searchTrains("1295").map(\.number) == ["12951", "12952", "12953"])
        #expect(SampleData.searchTrains("karnataka").count == 2)
        #expect(SampleData.searchStations("").count == SampleData.stations.count)
    }
}

@Suite struct ReportTests {
    private func trip(_ number: String, _ name: String, to: String = "NDLS", date: String = "2026-01-01", minutes: Int = 600, km: Int = 1000, delay: Int = 0, cls: String = "3A", berth: String? = nil, cancelled: Bool? = nil) -> PastTrip {
        PastTrip(number: number, name: name, fromCode: "MMCT", toCode: to, fromCity: "Mumbai", toCity: to == "NDLS" ? "New Delhi" : to,
                 date: date, distanceKm: km, durationMinutes: minutes, delayMinutes: delay, classCode: cls, berthType: berth, cancelled: cancelled)
    }

    private var trips: [PastTrip] {
        [
            trip("12951", "Mumbai Rajdhani", date: "2026-07-08", delay: 42, berth: "LB"),
            trip("12951", "Mumbai Rajdhani", date: "2026-08-14", delay: 65, berth: "SU"),
            trip("12951", "Mumbai Rajdhani", date: "2026-09-01", delay: 3, cls: "2A", berth: "LB"),
            trip("12627", "Karnataka Express", date: "2026-11-23", minutes: 2030, delay: 211, cls: "SL", berth: "UB"),
            trip("12009", "Shatabdi Express", to: "ADI", date: "2026-03-03", minutes: 385, delay: 18, cls: "CC", berth: "WS"),
            trip("22439", "Vande Bharat Express", to: "SVDK", minutes: 480, delay: 0, cls: "CC"),
            trip("12301", "Howrah Rajdhani", cancelled: true),
        ]
    }

    @Test func kinds() {
        #expect(TrainKind.of(name: "Mumbai Rajdhani", number: "12951") == .rajdhani)
        #expect(TrainKind.of(name: "Vande Bharat Express", number: "22439") == .vandeBharat)
        #expect(TrainKind.of(name: "Karnataka Express", number: "12627") == .superfast)
        #expect(TrainKind.of(name: "Golden Temple Mail", number: "12903") == .superfast)
        #expect(TrainKind.of(name: "Udyan Express", number: "11301") == .express)
        #expect(TrainKind.of(name: "Pune Local", number: "66101") == .local)
    }

    @Test func delayReport() {
        let r = DelayReport(trips)
        #expect(r.journeys == 7)
        #expect(r.late == 4) // 42, 65, 211, 18; 3 minutes counts as on time
        #expect(r.latePercent == 57)
        #expect(r.lateMinutes == 336)
        #expect(r.averageLateMinutes == 84)
        #expect(r.worst?.number == "12627")
        #expect(r.bands.map(\.count) == [2, 0, 2, 1, 1, 1])
        #expect(r.bands.last?.label == "Cancelled")
        #expect(r.mostDelayed.map(\.number) == ["12627", "12951", "12009"])
        #expect(r.mostDelayed[1].minutes == 107)
        #expect(r.byTrain.first { $0.code == "12951" }.map { ($0.late, $0.total) } ?? (0, 0) == (2, 3))
        #expect(r.byTrain.last?.code == "22439")
        #expect(r.worstStation?.code == "ADI")
        #expect(r.lateTrips.map(\.delayMinutes) == [211, 65, 42, 18])
    }

    @Test func emptyDelayReport() {
        let r = DelayReport([])
        #expect(r.journeys == 0 && r.late == 0 && r.latePercent == 0 && r.worst == nil)
        #expect(r.bands.allSatisfy { $0.percent == 0 })
    }

    @Test func trainStats() {
        let s = TrainStats(trips)
        #expect(s.journeys == 6) // the cancelled trip is left out
        #expect(s.mostRidden?.number == "12951")
        #expect(s.mostRidden?.journeys == 3)
        #expect(s.regulars.map(\.number) == ["12951"])
        #expect(s.kinds.first?.kind == .rajdhani)
        #expect(s.topKindShare == "50% Rajdhani")
        #expect(s.longest?.number == "12627")
        #expect(s.shortest?.number == "12009")
        #expect(s.classes.first { $0.name.hasSuffix("(CC)") }?.count == 2)
        #expect(s.berths.map(\.count) == [2, 0, 1, 0, 1, 1])
    }

    @Test func berthNames() {
        #expect(TrainStats.berth("Side Lower") == "Side Lower")
        #expect(TrainStats.berth("sl") == "Side Lower")
        #expect(TrainStats.berth("WS") == "Seat")
        #expect(TrainStats.berth("??") == nil)
        #expect(TrainStats.berth(nil) == nil)
    }
}

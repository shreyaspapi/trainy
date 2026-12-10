import Foundation
import Testing
@testable import TrainyCore

@Suite struct AccountTests {
    let base = URL(string: "http://example.test:8787")!

    func past(_ number: String, _ date: String, points: Int = 2) -> PastTrip {
        PastTrip(
            number: number, name: "Train \(number)", fromCode: "MMCT", toCode: "NDLS", fromCity: "Mumbai", toCity: "New Delhi",
            date: date, distanceKm: 1384, durationMinutes: 960, delayMinutes: 10, classCode: "3A",
            route: (0..<points).map { Coordinate(latitude: 19 + Double($0) / 100, longitude: 72 + Double($0) / 100) }
        )
    }

    func data(
        name: String = "",
        trips: [SyncTripDTO] = [],
        codes: [String] = [],
        friendTrains: [SyncFriendTrainDTO] = [],
        past: [PastTrip] = [],
        share: SyncShareDTO? = nil
    ) -> SyncDataDTO {
        SyncDataDTO(name: name, savedTrips: trips, friendCodes: codes, friendTrains: friendTrains, pastTrips: past, myShare: share)
    }

    @Test func mergeWithNothingOnTheServerKeepsThisPhone() {
        let local = data(name: "Shreyas", trips: [SyncTripDTO(trainNumber: "12951", date: "2026-12-12", pnr: nil)])
        #expect(SyncDataDTO.merge(local: local, remote: nil) == local)
    }

    @Test func mergeLosesNothingFromEitherSide() {
        let local = data(
            name: "",
            trips: [SyncTripDTO(trainNumber: "12951", date: "2026-12-12", pnr: "8524631907"), SyncTripDTO(trainNumber: "12002", date: "2026-12-14", pnr: nil)],
            codes: ["AAAAAA", "BBBBBB"],
            friendTrains: [SyncFriendTrainDTO(id: "f2", name: "Appa", trainNumber: "12627", date: "2026-12-15", fromCode: "SBC", toCode: "NDLS")],
            past: [past("12951", "2026-11-01", points: 500)]
        )
        let remote = data(
            name: "Shreyas",
            trips: [SyncTripDTO(trainNumber: "12951", date: "2026-12-12", pnr: nil), SyncTripDTO(trainNumber: "22436", date: "2026-12-20", pnr: nil)],
            codes: ["BBBBBB", "CCCCCC"],
            friendTrains: [SyncFriendTrainDTO(id: "f1", name: "Amma", trainNumber: "12002", date: "2026-12-13", fromCode: "NDLS", toCode: "RKMP")],
            past: [past("12951", "2026-11-01", points: 64), past("22436", "2026-11-20")],
            share: SyncShareDTO(code: "K7Q2MX", key: String(repeating: "k", count: 43))
        )
        let merged = SyncDataDTO.merge(local: local, remote: remote)
        #expect(merged.name == "Shreyas")
        #expect(merged.savedTrips.map(\.id) == ["12951-2026-12-12", "22436-2026-12-20", "12002-2026-12-14"])
        #expect(merged.savedTrips[0].pnr == "8524631907")
        #expect(merged.friendCodes == ["BBBBBB", "CCCCCC", "AAAAAA"])
        #expect(merged.friendTrains.map(\.id) == ["f1", "f2"])
        #expect(merged.pastTrips.map(\.id) == ["22436-2026-11-20", "12951-2026-11-01"])
        // This phone's copy of a shared journey wins, with its full route.
        #expect(merged.pastTrips.last?.route?.count == 500)
        #expect(merged.myShare?.code == "K7Q2MX")
    }

    @Test func thisPhonesNameAndShareWin() {
        let mine = SyncShareDTO(code: "MINE22", key: String(repeating: "m", count: 43))
        let merged = SyncDataDTO.merge(
            local: data(name: "Shreyas P", share: mine),
            remote: data(name: "Shreyas", share: SyncShareDTO(code: "THEIRS", key: String(repeating: "t", count: 43)))
        )
        #expect(merged.name == "Shreyas P")
        #expect(merged.myShare == mine)
    }

    @Test func routesAreThinnedForSync() {
        let long = past("12951", "2026-11-01", points: 1000)
        let thin = long.thinnedForSync()
        #expect(thin.route?.count == PastTrip.syncRoutePoints)
        #expect(thin.route?.first == long.route?.first)
        #expect(thin.route?.last == long.route?.last)
        #expect(past("1", "2026-11-01", points: 10).thinnedForSync().route?.count == 10)
    }

    @Test func missingValuesAreSentAsNull() throws {
        let json = try #require(String(data: JSONEncoder().encode(data(trips: [SyncTripDTO(trainNumber: "12951", date: "2026-12-12", pnr: nil)])), encoding: .utf8))
        #expect(json.contains(#""pnr":null"#))
        #expect(json.contains(#""myShare":null"#))
    }

    @Test func accountCallsCarryTheSession() async throws {
        let session = #"{"data":{"token":"tok","account":{"id":"8f1c2d9e-1111-4222-8333-444455556666","createdAt":"2026-12-10T12:00:00+05:30"},"isNew":true}}"#
        let signIn = StubTransport(Data(session.utf8))
        let created = try await TrainyAPI(baseURL: base, transport: signIn).signInWithApple(identityToken: "id-token", authorizationCode: "code")
        #expect(created.isNew)
        #expect(signIn.requests.first?.url?.path == "/v1/auth/apple")
        #expect(signIn.requests.first?.value(forHTTPHeaderField: "Authorization") == nil)

        let synced = StubTransport(Data(#"{"data":{"data":null,"updatedAt":null}}"#.utf8))
        let empty = try await TrainyAPI(baseURL: base, transport: synced).syncedData(token: "tok")
        #expect(empty.data == nil)
        #expect(synced.requests.first?.value(forHTTPHeaderField: "Authorization") == "Bearer tok")

        let gone = StubTransport(Data(#"{"error":{"code":"unauthorized","message":"Please sign in again."}}"#.utf8), status: 401)
        do {
            _ = try await TrainyAPI(baseURL: base, transport: gone).account(token: "old")
            Issue.record("Expected unauthorized")
        } catch let error as APIError {
            #expect(error.kind == .unauthorized)
        }

        let deleting = StubTransport(Data(), status: 204)
        try await TrainyAPI(baseURL: base, transport: deleting).deleteAccount(token: "tok")
        #expect(deleting.requests.first?.httpMethod == "DELETE")
        #expect(deleting.requests.first?.url?.path == "/v1/me")
    }
}

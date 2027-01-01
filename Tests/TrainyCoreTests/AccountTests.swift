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

    @Test func thisPhonesNameButTheAccountsShareWin() {
        let mine = SyncShareDTO(code: "MINE22", key: String(repeating: "m", count: 43))
        let account = SyncShareDTO(code: "THEIRS", key: String(repeating: "t", count: 43))
        let merged = SyncDataDTO.merge(local: data(name: "Shreyas P", share: mine), remote: data(name: "Shreyas", share: account))
        #expect(merged.name == "Shreyas P")
        // The account's code is the one its friends follow.
        #expect(merged.myShare == account)
        #expect(SyncDataDTO.merge(local: data(share: mine), remote: data()).myShare == mine)
    }

    func trip(_ number: String, _ pnr: String? = nil) -> SyncTripDTO {
        SyncTripDTO(trainNumber: number, date: "2026-12-12", pnr: pnr)
    }

    @Test func threeWayMergeKeepsWhatEachPhoneAddedAndRemoved() {
        let base = data(trips: [trip("11111"), trip("22222"), trip("33333")], codes: ["AAAAAA", "BBBBBB"])
        // This phone removed 22222 and added 44444; the other removed 33333 and added 55555.
        let local = data(trips: [trip("11111"), trip("33333"), trip("44444")], codes: ["AAAAAA", "BBBBBB", "CCCCCC"])
        let remote = data(trips: [trip("11111"), trip("22222"), trip("55555")], codes: ["BBBBBB"])
        let merged = SyncDataDTO.merge(base: base, local: local, remote: remote)
        #expect(merged.savedTrips.map(\.trainNumber) == ["11111", "55555", "44444"])
        // AAAAAA was removed on the other phone, CCCCCC added here.
        #expect(merged.friendCodes == ["BBBBBB", "CCCCCC"])
    }

    @Test func threeWayMergeTakesOnlyWhatThisPhoneChanged() {
        let share = SyncShareDTO(code: "K7Q2MX", key: String(repeating: "k", count: 43))
        let base = data(name: "Shreyas", trips: [trip("11111"), trip("22222")], past: [past("11111", "2026-11-01")], share: share)
        // Unchanged here: the other phone's edits all go through.
        let remote = data(name: "Shreyas P", trips: [trip("22222", "8524631907")], past: [past("22222", "2026-11-05"), past("11111", "2026-11-01")], share: nil)
        let merged = SyncDataDTO.merge(base: base, local: base, remote: remote)
        #expect(merged == remote)
        // A PNR added here on a train both still follow is kept.
        let local = data(name: "Shreyas", trips: [trip("11111"), trip("22222", "1234567890")], past: base.pastTrips, share: share)
        #expect(SyncDataDTO.merge(base: base, local: local, remote: remote).savedTrips == [trip("22222", "1234567890")])
    }

    @Test func threeWayMergeWithoutABaseJoinsBoth() {
        let local = data(trips: [trip("11111")])
        let remote = data(trips: [trip("22222")])
        #expect(SyncDataDTO.merge(base: nil, local: local, remote: remote) == SyncDataDTO.merge(local: local, remote: remote))
    }

    @Test func savingOverACopyNamesIt() async throws {
        let stub = StubTransport(Data(#"{"data":{"data":null,"updatedAt":"2026-12-10T12:00:01+05:30"}}"#.utf8))
        let api = TrainyAPI(baseURL: base, transport: stub)
        _ = try await api.saveData(data(), token: "tok", replacing: "2026-12-10T12:00:00+05:30")
        #expect(stub.requests.last?.value(forHTTPHeaderField: "If-Match") == "\"2026-12-10T12:00:00+05:30\"")
        #expect(stub.requests.last?.value(forHTTPHeaderField: "Authorization") == "Bearer tok")
        _ = try await api.saveData(data(), token: "tok", replacing: nil)
        #expect(stub.requests.last?.value(forHTTPHeaderField: "If-None-Match") == "*")
        #expect(stub.requests.last?.value(forHTTPHeaderField: "If-Match") == nil)

        stub.reply = (Data(#"{"error":{"code":"conflict","message":"Changed on another device."}}"#.utf8), 409)
        do {
            _ = try await api.saveData(data(), token: "tok", replacing: "2026-12-10T12:00:00+05:30")
            Issue.record("Expected a conflict")
        } catch let error as APIError {
            #expect(error.kind == .conflict)
        }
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

    @Test func supportEmailIsSetAndRemoved() async throws {
        let reply = #"{"data":{"id":"8f1c2d9e-1111-4222-8333-444455556666","createdAt":"2026-12-10T12:00:00+05:30","email":"me@example.com"}}"#
        let stub = StubTransport(Data(reply.utf8))
        let api = TrainyAPI(baseURL: base, transport: stub)
        let account = try await api.setEmail("me@example.com", token: "tok")
        #expect(account.email == "me@example.com")
        #expect(stub.requests.last?.httpMethod == "PUT")
        #expect(stub.requests.last?.url?.path == "/v1/me/email")
        #expect(stub.requests.last?.value(forHTTPHeaderField: "Authorization") == "Bearer tok")
        #expect(String(data: stub.requests.last?.httpBody ?? Data(), encoding: .utf8) == #"{"email":"me@example.com"}"#)
        _ = try await api.setEmail(nil, token: "tok")
        #expect(String(data: stub.requests.last?.httpBody ?? Data(), encoding: .utf8) == #"{"email":null}"#)
        // Older servers leave it out.
        let old = try Fixtures.decode(AccountDTO.self, #"{"id":"x","createdAt":"2026-12-10T12:00:00+05:30"}"#)
        #expect(old.email == nil)
    }
}

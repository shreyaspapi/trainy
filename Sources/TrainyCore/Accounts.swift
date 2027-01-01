import Foundation

/// A Trainy account (Sign in with Apple).
public struct AccountDTO: Codable, Hashable, Sendable {
    public let id: String
    public let createdAt: String
    /// Where Trainy may reply to the user's support requests: typed in the
    /// app, or else shared through Sign in with Apple. Missing from older servers.
    public let email: String?
}

private struct ContactEmailRequest: Encodable {
    let email: String?

    // `"email": null` removes it, so the key is always sent.
    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(["email": email])
    }
}

public struct SessionDTO: Codable, Sendable {
    public let token: String
    public let account: AccountDTO
    public let isNew: Bool
}

public struct SyncTripDTO: Codable, Hashable, Sendable {
    public var trainNumber: String
    public var date: String
    public var pnr: String?

    public init(trainNumber: String, date: String, pnr: String?) {
        self.trainNumber = trainNumber
        self.date = date
        self.pnr = pnr
    }

    public var id: String { "\(trainNumber)-\(date)" }

    // The server wants `"pnr": null`, not a missing key.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(trainNumber, forKey: .trainNumber)
        try container.encode(date, forKey: .date)
        try container.encode(pnr, forKey: .pnr)
    }
}

public struct SyncFriendTrainDTO: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var trainNumber: String
    public var date: String
    public var fromCode: String
    public var toCode: String

    public init(id: String, name: String, trainNumber: String, date: String, fromCode: String, toCode: String) {
        self.id = id
        self.name = name
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
    }
}

public struct SyncShareDTO: Codable, Hashable, Sendable {
    public var code: String
    public var key: String

    public init(code: String, key: String) {
        self.code = code
        self.key = key
    }
}

/// Everything kept for a signed-in user so it follows them to a new phone.
public struct SyncDataDTO: Codable, Hashable, Sendable {
    public var name: String
    public var savedTrips: [SyncTripDTO]
    public var friendCodes: [String]
    public var friendTrains: [SyncFriendTrainDTO]
    public var pastTrips: [PastTrip]
    public var myShare: SyncShareDTO?

    public init(name: String, savedTrips: [SyncTripDTO], friendCodes: [String], friendTrains: [SyncFriendTrainDTO], pastTrips: [PastTrip], myShare: SyncShareDTO?) {
        self.name = name
        self.savedTrips = savedTrips
        self.friendCodes = friendCodes
        self.friendTrains = friendTrains
        self.pastTrips = pastTrips
        self.myShare = myShare
    }

    // The server wants `"myShare": null`, not a missing key.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(name, forKey: .name)
        try container.encode(savedTrips, forKey: .savedTrips)
        try container.encode(friendCodes, forKey: .friendCodes)
        try container.encode(friendTrains, forKey: .friendTrains)
        try container.encode(pastTrips, forKey: .pastTrips)
        try container.encode(myShare, forKey: .myShare)
    }

    /// The server's limits; anything beyond is dropped, oldest first.
    public static let maxTrips = 200, maxFriends = 200, maxPastTrips = 3000

    /// What a phone that was used signed out and a signed-in account become
    /// together: nothing on either side is lost. A train in both keeps the
    /// PNR from whichever has one; this phone's name wins when set, and the
    /// account's share code wins over one made on this phone, since the
    /// account's is the one its friends follow.
    public static func merge(local: SyncDataDTO, remote: SyncDataDTO?) -> SyncDataDTO {
        guard let remote else { return local.trimmed() }

        var trips = remote.savedTrips
        for trip in local.savedTrips {
            if let index = trips.firstIndex(where: { $0.id == trip.id }) {
                if trip.pnr != nil { trips[index].pnr = trip.pnr }
            } else {
                trips.append(trip)
            }
        }

        var codes = remote.friendCodes
        for code in local.friendCodes where !codes.contains(code) { codes.append(code) }

        var friendTrains = remote.friendTrains
        for train in local.friendTrains where !friendTrains.contains(where: { $0.id == train.id }) {
            friendTrains.append(train)
        }

        // This phone's copy of a journey wins: its route line is the full one.
        var past = local.pastTrips
        for trip in remote.pastTrips where !past.contains(where: { $0.id == trip.id }) { past.append(trip) }
        past.sort { $0.date > $1.date }

        return SyncDataDTO(
            name: local.name.trimmingCharacters(in: .whitespaces).isEmpty ? remote.name : local.name,
            savedTrips: trips,
            friendCodes: codes,
            friendTrains: friendTrains,
            pastTrips: past,
            myShare: remote.myShare ?? local.myShare
        ).trimmed()
    }

    /// Joins this phone's unsent changes with what another phone saved since.
    /// `base` is the account's copy as this phone last read it: whatever this
    /// phone added or removed since then is done again on top of `remote`, and
    /// everything else is taken from `remote`, so a train removed on the other
    /// phone stays removed and one removed here doesn't come back. Without a
    /// base nothing can be told apart, and the two are joined as `merge` does.
    public static func merge(base: SyncDataDTO?, local: SyncDataDTO, remote: SyncDataDTO?) -> SyncDataDTO {
        guard let base, let remote else { return merge(local: local, remote: remote) }

        var trips = Changes.apply(base: base.savedTrips, local: local.savedTrips, to: remote.savedTrips, id: \.id)
        // A PNR added (or changed) here on a train both still have.
        for trip in local.savedTrips {
            let before = base.savedTrips.first { $0.id == trip.id }
            guard let before, before.pnr != trip.pnr, let index = trips.firstIndex(where: { $0.id == trip.id }) else { continue }
            trips[index].pnr = trip.pnr ?? trips[index].pnr
        }
        let codes = Changes.apply(base: base.friendCodes, local: local.friendCodes, to: remote.friendCodes, id: \.self)
        let friendTrains = Changes.apply(base: base.friendTrains, local: local.friendTrains, to: remote.friendTrains, id: \.id)
        var past = Changes.apply(base: base.pastTrips, local: local.pastTrips, to: remote.pastTrips, id: \.id)
        // This phone's copy of a journey wins: its route line is the full one.
        past = past.map { trip in local.pastTrips.first { $0.id == trip.id } ?? trip }
        past.sort { $0.date > $1.date }

        return SyncDataDTO(
            name: local.name != base.name ? local.name : remote.name,
            savedTrips: trips,
            friendCodes: codes,
            friendTrains: friendTrains,
            pastTrips: past,
            myShare: local.myShare != base.myShare ? local.myShare : remote.myShare
        ).trimmed()
    }
}

/// What one side added to and removed from a list since `base`, done again on another copy of it.
private enum Changes {
    static func apply<T, ID: Hashable>(base: [T], local: [T], to remote: [T], id: KeyPath<T, ID>) -> [T] {
        let before = Set(base.map { $0[keyPath: id] })
        let now = Set(local.map { $0[keyPath: id] })
        var result = remote.filter { before.contains($0[keyPath: id]) ? now.contains($0[keyPath: id]) : true }
        var present = Set(result.map { $0[keyPath: id] })
        for item in local where !before.contains(item[keyPath: id]) && present.insert(item[keyPath: id]).inserted {
            result.append(item)
        }
        return result
    }
}

extension SyncDataDTO {

    public func trimmed() -> SyncDataDTO {
        var copy = self
        copy.name = name.prefix(utf16: 40)
        copy.savedTrips = Array(savedTrips.suffix(Self.maxTrips))
        copy.friendCodes = Array(friendCodes.suffix(Self.maxFriends))
        copy.friendTrains = Array(friendTrains.suffix(Self.maxFriends))
        copy.pastTrips = Array(pastTrips.prefix(Self.maxPastTrips))
        return copy
    }
}

extension PastTrip {
    /// Route lines can run to thousands of points; 64 draw the same line at
    /// passport scale and keep a big passport well inside the sync limit.
    public static let syncRoutePoints = 64

    public func thinnedForSync() -> PastTrip {
        guard let route, route.count > Self.syncRoutePoints else { return self }
        var copy = self
        let last = route.count - 1
        copy.route = (0..<Self.syncRoutePoints).map { route[$0 * last / (Self.syncRoutePoints - 1)] }
        return copy
    }
}

public struct SyncedDTO: Codable, Sendable {
    public let data: SyncDataDTO?
    public let updatedAt: String?
}

private struct AppleSignInRequest: Encodable {
    let identityToken: String
    let authorizationCode: String?
}

extension TrainyAPI {
    public func signInWithApple(identityToken: String, authorizationCode: String?) async throws -> SessionDTO {
        try await send("POST", "v1/auth/apple", AppleSignInRequest(identityToken: identityToken, authorizationCode: authorizationCode))
    }

    public func account(token: String) async throws -> AccountDTO {
        try await send("GET", "v1/me", token: token)
    }

    /// Sets the email to reply to for support; `nil` removes it.
    public func setEmail(_ email: String?, token: String) async throws -> AccountDTO {
        try await send("PUT", "v1/me/email", ContactEmailRequest(email: email), token: token)
    }

    public func syncedData(token: String) async throws -> SyncedDTO {
        try await send("GET", "v1/me/data", token: token)
    }

    public func saveData(_ data: SyncDataDTO, token: String) async throws -> SyncedDTO {
        try await send("PUT", "v1/me/data", data, token: token)
    }

    /// Saves only over the copy this phone last read: the one saved at
    /// `updatedAt`, or none yet when it is nil. Throws `.conflict` when
    /// another phone saved since, so its changes aren't written over.
    public func saveData(_ data: SyncDataDTO, token: String, replacing updatedAt: String?) async throws -> SyncedDTO {
        var headers = ["Authorization": "Bearer \(token)"]
        if let updatedAt {
            headers["If-Match"] = "\"\(updatedAt)\""
        } else {
            headers["If-None-Match"] = "*"
        }
        let (body, status) = try await rawRequest("PUT", "v1/me/data", body: try JSONEncoder().encode(data), headers: headers)
        guard (200..<300).contains(status) else { throw Self.error(from: body, status: status) }
        return try Self.unwrap(SyncedDTO.self, from: body)
    }

    public func signOut(token: String) async throws {
        try await sendEmpty("POST", "v1/auth/signout", token: token)
    }

    public func deleteAccount(token: String) async throws {
        try await sendEmpty("DELETE", "v1/me", token: token)
    }
}

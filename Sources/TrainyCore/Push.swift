import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Push notifications and Live Activity updates come from the Trainy server.
// The app tells it which trains this phone follows and which alerts it wants:
//
//     PUT    /v1/devices/:token                        DeviceRegistration       -> 204
//     DELETE /v1/devices/:token                                                -> 204
//     PUT    /v1/live-activities/:token                LiveActivityRegistration -> 204
//     DELETE /v1/live-activities/:token                                        -> 204
//     PUT    /v1/live-activities/start-tokens/:token   StartTokenRegistration   -> 204
//     DELETE /v1/live-activities/start-tokens/:token                           -> 204
//
// `:token` is the APNs token (device, Live Activity or push-to-start) as
// lowercase hex. Live Activity and push-to-start registrations name the
// phone's device token, which must be registered first.

/// Which APNs gateway the server must use for this phone's tokens.
public enum PushEnvironment: String, Codable, Hashable, Sendable {
    case sandbox, production
}

/// The alerts the phone wants. Mirrors the toggles on the Alerts screen.
public struct DevicePrefs: Codable, Hashable, Sendable {
    public var platform: Bool
    public var delays: Bool
    public var chart: Bool
    /// 30 minutes before the user's stop, and on arrival.
    public var arrival: Bool
    /// Along the way: leaving the boarding station, and the user's stop being next.
    public var journey: Bool

    public init(platform: Bool, delays: Bool, chart: Bool, arrival: Bool, journey: Bool = false) {
        self.platform = platform
        self.delays = delays
        self.chart = chart
        self.arrival = arrival
        self.journey = journey
    }

    public var any: Bool { platform || delays || chart || arrival || journey }
}

/// One followed train, so the server knows what to watch.
public struct DeviceTrip: Codable, Hashable, Sendable {
    public var trainNumber: String
    /// `yyyy-MM-dd`, the day the train leaves its origin.
    public var date: String
    public var fromCode: String
    public var toCode: String
    public var pnr: String?
    /// Platform alerts (Pro) are unlocked for this train. The server sends
    /// them only when this and `DevicePrefs.platform` are both true; left
    /// out, it follows `DevicePrefs.platform`.
    public var platform: Bool?

    public init(trainNumber: String, date: String, fromCode: String, toCode: String, pnr: String?, platform: Bool? = nil) {
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
        self.pnr = pnr
        self.platform = platform
    }

    private enum CodingKeys: String, CodingKey { case trainNumber, date, fromCode, toCode, pnr, platform }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(trainNumber, forKey: .trainNumber)
        try container.encode(date, forKey: .date)
        try container.encode(fromCode, forKey: .fromCode)
        try container.encode(toCode, forKey: .toCode)
        // The contract says `"pnr": null` when there is none, not a missing key.
        try container.encode(pnr, forKey: .pnr)
        try container.encodeIfPresent(platform, forKey: .platform)
    }
}

/// Body of `PUT /v1/devices/:token`.
public struct DeviceRegistration: Codable, Hashable, Sendable {
    public static let maxTrips = 20

    public var environment: PushEnvironment
    public var prefs: DevicePrefs
    public var trips: [DeviceTrip]
    /// Friends' trains to send alerts about, each at its own level.
    public var friendTrips: [DeviceFriendTrip]

    /// Keeps at most `maxTrips` trains of each kind, as the server allows.
    /// Friends' trains with the level `none` are left out.
    public init(environment: PushEnvironment, prefs: DevicePrefs, trips: [DeviceTrip], friendTrips: [DeviceFriendTrip] = []) {
        self.environment = environment
        self.prefs = prefs
        self.trips = Array(trips.prefix(Self.maxTrips))
        self.friendTrips = Array(friendTrips.filter { $0.level != .none }.prefix(DeviceFriendTrip.maxTrips))
    }

    /// True when the server has something to tell this phone about.
    public var isWorthSending: Bool { (prefs.any && !trips.isEmpty) || !friendTrips.isEmpty }
}

/// Body of `PUT /v1/live-activities/:token`.
public struct LiveActivityRegistration: Codable, Hashable, Sendable {
    public var environment: PushEnvironment
    /// This phone's device token, already registered with `PUT /v1/devices/:token`.
    public var deviceToken: String
    public var trainNumber: String
    public var date: String
    public var fromCode: String
    public var toCode: String

    public init(environment: PushEnvironment, deviceToken: String, trainNumber: String, date: String, fromCode: String, toCode: String) {
        self.environment = environment
        self.deviceToken = deviceToken
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
    }
}

/// One journey whose Live Activity the server may start.
public struct ActivityTrip: Codable, Hashable, Sendable {
    public var trainNumber: String
    /// `yyyy-MM-dd`, the day the train leaves its origin.
    public var date: String
    public var fromCode: String
    public var toCode: String

    public init(trainNumber: String, date: String, fromCode: String, toCode: String) {
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
    }

    /// Same id as the app's `Trip.id`.
    public var tripID: String { "\(trainNumber)-\(date)" }
}

/// Body of `PUT /v1/live-activities/start-tokens/:token`: the trips whose Live
/// Activity the server starts by push about 3 hours before departure.
public struct StartTokenRegistration: Codable, Hashable, Sendable {
    public static let maxTrips = 20

    public var environment: PushEnvironment
    public var deviceToken: String
    public var trips: [ActivityTrip]

    /// Keeps at most `maxTrips` trains, as the server allows.
    public init(environment: PushEnvironment, deviceToken: String, trips: [ActivityTrip]) {
        self.environment = environment
        self.deviceToken = deviceToken
        self.trips = Array(trips.prefix(Self.maxTrips))
    }
}

/// The `"trip"` an alert push carries next to `aps`.
public struct PushTripRef: Hashable, Sendable {
    public let trainNumber: String
    public let date: String
    /// Set on alerts about a friend's train: the friend's row on this phone.
    public var friendID: String? = nil

    public var tripID: String { "\(trainNumber)-\(date)" }

    /// Reads it from a notification's `userInfo`.
    public init?(userInfo: [AnyHashable: Any]) {
        guard let trip = userInfo["trip"] as? [String: Any],
              let number = trip["trainNumber"] as? String,
              let date = trip["date"] as? String else { return nil }
        trainNumber = number
        self.date = date
        friendID = (userInfo["friend"] as? [String: Any])?["friendID"] as? String
    }

    public init(trainNumber: String, date: String) {
        self.trainNumber = trainNumber
        self.date = date
    }

    /// `trainy://train/12951/2026-12-09`, opened from the Live Activity and widget.
    /// Anything odd in the number or date is percent-encoded rather than
    /// making a link that cannot be built.
    public var url: URL {
        var components = URLComponents()
        components.scheme = "trainy"
        components.host = "train"
        components.path = "/\(trainNumber)/\(date)"
        return components.url ?? URL(string: "trainy://train")!
    }

    public init?(url: URL) {
        guard url.scheme == "trainy", url.host == "train" else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count == 2 else { return nil }
        trainNumber = parts[0]
        date = parts[1]
    }
}

public enum PushToken {
    /// APNs tokens as the server expects them: lowercase hex.
    public static func hex(_ data: Data) -> String {
        data.map { String(format: "%02x", $0) }.joined()
    }
}

extension TrainyAPI {
    public func registerDevice(token: String, _ registration: DeviceRegistration) async throws {
        try await sendEmpty("PUT", "v1/devices/\(token)", registration)
    }

    public func unregisterDevice(token: String) async throws {
        try await sendEmpty("DELETE", "v1/devices/\(token)")
    }

    public func registerLiveActivity(token: String, _ registration: LiveActivityRegistration) async throws {
        try await sendEmpty("PUT", "v1/live-activities/\(token)", registration)
    }

    public func unregisterLiveActivity(token: String) async throws {
        try await sendEmpty("DELETE", "v1/live-activities/\(token)")
    }

    public func registerStartToken(token: String, _ registration: StartTokenRegistration) async throws {
        try await sendEmpty("PUT", "v1/live-activities/start-tokens/\(token)", registration)
    }

    public func unregisterStartToken(token: String) async throws {
        try await sendEmpty("DELETE", "v1/live-activities/start-tokens/\(token)")
    }
}

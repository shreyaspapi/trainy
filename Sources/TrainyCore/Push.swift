import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Push notifications and Live Activity updates come from the Trainy server.
// The app tells it which trains this phone follows and which alerts it wants:
//
//     PUT    /v1/devices/:token          DeviceRegistration      -> 204
//     DELETE /v1/devices/:token                                  -> 204
//     PUT    /v1/live-activities/:token  LiveActivityRegistration -> 204
//     DELETE /v1/live-activities/:token                          -> 204
//
// `:token` is the APNs token (device or Live Activity) as lowercase hex.

/// Which APNs gateway the server must use for this phone's tokens.
public enum PushEnvironment: String, Codable, Hashable, Sendable {
    case sandbox, production
}

/// The alerts the phone wants. Mirrors the toggles on the Alerts screen.
public struct DevicePrefs: Codable, Hashable, Sendable {
    public var platform: Bool
    public var delays: Bool
    public var chart: Bool
    public var arrival: Bool

    public init(platform: Bool, delays: Bool, chart: Bool, arrival: Bool) {
        self.platform = platform
        self.delays = delays
        self.chart = chart
        self.arrival = arrival
    }

    public var any: Bool { platform || delays || chart || arrival }
}

/// One followed train, so the server knows what to watch.
public struct DeviceTrip: Codable, Hashable, Sendable {
    public var trainNumber: String
    /// `yyyy-MM-dd`, the day the train leaves its origin.
    public var date: String
    public var fromCode: String
    public var toCode: String
    public var pnr: String?

    public init(trainNumber: String, date: String, fromCode: String, toCode: String, pnr: String?) {
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
        self.pnr = pnr
    }

    private enum CodingKeys: String, CodingKey { case trainNumber, date, fromCode, toCode, pnr }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(trainNumber, forKey: .trainNumber)
        try container.encode(date, forKey: .date)
        try container.encode(fromCode, forKey: .fromCode)
        try container.encode(toCode, forKey: .toCode)
        // The contract says `"pnr": null` when there is none, not a missing key.
        try container.encode(pnr, forKey: .pnr)
    }
}

/// Body of `PUT /v1/devices/:token`.
public struct DeviceRegistration: Codable, Hashable, Sendable {
    public static let maxTrips = 20

    public var environment: PushEnvironment
    public var prefs: DevicePrefs
    public var trips: [DeviceTrip]

    /// Keeps at most `maxTrips` trains, as the server allows.
    public init(environment: PushEnvironment, prefs: DevicePrefs, trips: [DeviceTrip]) {
        self.environment = environment
        self.prefs = prefs
        self.trips = Array(trips.prefix(Self.maxTrips))
    }

    /// True when the server has something to tell this phone about.
    public var isWorthSending: Bool { prefs.any && !trips.isEmpty }
}

/// Body of `PUT /v1/live-activities/:token`.
public struct LiveActivityRegistration: Codable, Hashable, Sendable {
    public var environment: PushEnvironment
    public var trainNumber: String
    public var date: String
    public var fromCode: String
    public var toCode: String

    public init(environment: PushEnvironment, trainNumber: String, date: String, fromCode: String, toCode: String) {
        self.environment = environment
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
    }
}

/// The `"trip"` an alert push carries next to `aps`.
public struct PushTripRef: Hashable, Sendable {
    public let trainNumber: String
    public let date: String

    public var tripID: String { "\(trainNumber)-\(date)" }

    /// Reads it from a notification's `userInfo`.
    public init?(userInfo: [AnyHashable: Any]) {
        guard let trip = userInfo["trip"] as? [String: Any],
              let number = trip["trainNumber"] as? String,
              let date = trip["date"] as? String else { return nil }
        trainNumber = number
        self.date = date
    }

    public init(trainNumber: String, date: String) {
        self.trainNumber = trainNumber
        self.date = date
    }

    /// `trainy://train/12951/2026-12-09`, opened from the Live Activity and widget.
    public var url: URL { URL(string: "trainy://train/\(trainNumber)/\(date)")! }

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
}

import Foundation

// The JSON the Trainy backend returns (see backend/README.md for the contract).
// Fields the backend may not know are optional so one missing value never
// breaks a whole screen.

public struct StationDTO: Codable, Hashable, Sendable {
    public let code: String
    public let name: String
}

public struct TrainRefDTO: Codable, Hashable, Sendable {
    public let number: String
    public let name: String
}

public struct StopDTO: Codable, Sendable {
    public let code: String
    public let name: String
    public let lat: Double?
    public let lon: Double?
    public let distanceKm: Double?
    public let day: Int?
    public let scheduledArrival: Date?
    public let scheduledDeparture: Date?
    public let expectedArrival: Date?
    public let expectedDeparture: Date?
    public let delayMinutes: Double?
    public let platform: String?
    /// `departed`, `next` or `upcoming`
    public let status: String
    /// Stations between this stop and the next where the train does not
    /// stop. Older servers leave it out; empty when the provider has none.
    public var passing: [PassingDTO]? = nil
}

/// A station the train runs through without stopping. Times are estimates.
public struct PassingDTO: Codable, Sendable {
    public let code: String
    public let name: String
    public let lat: Double?
    public let lon: Double?
    public let distanceKm: Double?
    public let scheduledPass: Date?
    public let expectedPass: Date?
    /// `passed`, `next` or `upcoming`
    public let status: String

    public init(
        code: String, name: String, lat: Double? = nil, lon: Double? = nil, distanceKm: Double? = nil,
        scheduledPass: Date? = nil, expectedPass: Date? = nil, status: String
    ) {
        self.code = code
        self.name = name
        self.lat = lat
        self.lon = lon
        self.distanceKm = distanceKm
        self.scheduledPass = scheduledPass
        self.expectedPass = expectedPass
        self.status = status
    }
}

public struct LiveDTO: Codable, Sendable {
    /// `running`, `not_started`, `arrived` or `cancelled`
    public let status: String
    public let lat: Double?
    public let lon: Double?
    public let speedKmh: Double?
    public let delayMinutes: Double?
    public let lastStationCode: String?
    public let nextStationCode: String?
    public let description: String?
    public let updatedAt: Date?
    public var estimated: Bool? = nil
}

public struct TrainDTO: Codable, Sendable {
    public let number: String
    public let name: String
    /// Journey start date, `yyyy-MM-dd`
    public let date: String
    public let from: StationDTO
    public let to: StationDTO
    public let distanceKm: Double?
    public let durationMinutes: Double?
    public let stops: [StopDTO]
    /// `[lon, lat]` pairs
    public let route: [[Double]]
    public let live: LiveDTO?
    public let formation: [String]
}

public struct PassengerDTO: Codable, Sendable {
    public let index: Int
    public let bookingStatus: String
    public let currentStatus: String
    public let coach: String?
    public let berth: Int?
    public let berthType: String?
    public let confirmed: Bool
}

public struct PNRDTO: Codable, Sendable {
    public let pnr: String
    public let trainNumber: String
    public let trainName: String
    public let date: String
    public let from: StationDTO
    public let to: StationDTO
    public let boarding: StationDTO?
    public let classCode: String?
    public let className: String?
    public let chartPrepared: Bool
    public let fare: Double?
    public let passengers: [PassengerDTO]
    public let confirmationChance: Double?
}

public struct BoardRowDTO: Codable, Sendable {
    public let trainNumber: String
    public let trainName: String
    public let scheduledTime: Date
    public let expectedTime: Date?
    public let delayMinutes: Double?
    public let platform: String?
    public let origin: StationDTO?
    public let destination: StationDTO?
    /// `on_time`, `late`, `boarding`, `arrived`, `departed` or `cancelled`
    public let status: String
}

public struct BoardDTO: Codable, Sendable {
    public let station: StationDTO
    public let rows: [BoardRowDTO]
}

public struct ClassDTO: Codable, Sendable {
    public let code: String
    public let status: String?
    public let fare: Double?
}

public struct BetweenDTO: Codable, Sendable {
    public let number: String
    public let name: String
    /// `yyyy-MM-dd` the run left its origin; earlier than `departure` for a
    /// train that reaches the station on day 2 or later. Older servers omit it.
    public let startDate: String?
    public let departure: Date
    public let arrival: Date
    public let durationMinutes: Double?
    public let averageDelayMinutes: Double?
    public let classes: [ClassDTO]
}

public struct PunctualityDTO: Codable, Sendable {
    public struct Station: Codable, Sendable {
        public let code: String
        public let name: String
        public let averageDelayMinutes: Double
    }

    public struct Run: Codable, Sendable {
        public let date: String
        public let delayMinutes: Double
    }

    public struct Disruption: Codable, Sendable {
        public let title: String
        public let detail: String
    }

    public let averageDelayMinutes: Double?
    public let onTimePercent: Double?
    public let stations: [Station]
    public let recentRuns: [Run]
    public let disruptions: [Disruption]
}

/// One train in a share: the run and the part of the route travelled.
public struct SharedTripDTO: Codable, Hashable, Sendable {
    public let trainNumber: String
    public let date: String
    public let fromCode: String
    public let toCode: String

    public init(trainNumber: String, date: String, fromCode: String, toCode: String) {
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
    }
}

/// A traveller's share: their name and every train they're taking.
public struct ShareDTO: Codable, Hashable, Sendable {
    public let code: String
    public let name: String
    public let trips: [SharedTripDTO]
    /// The owner's Passport, when the server let this phone see it.
    public var passport: SharePassportDTO? = nil
}

/// The answer to creating a share. `key` is needed to change or delete it later.
public struct CreatedShareDTO: Codable, Hashable, Sendable {
    public let code: String
    public let name: String
    public let trips: [SharedTripDTO]
    public let key: String
}

/// Who added a share's code; only its owner can ask.
public struct ShareFollowersDTO: Codable, Hashable, Sendable {
    public let followers: [String]
}

public struct ShareRequest: Codable, Hashable, Sendable {
    public let name: String
    public let trips: [SharedTripDTO]
    /// Left out, the server keeps the Passport it has.
    public var passport: SharePassportDTO?
    /// With no `passport`: true sends `"passport": null`, which removes the
    /// one the server has (Passport Sharing set to Only me).
    public var removesPassport: Bool

    public init(name: String, trips: [SharedTripDTO], passport: SharePassportDTO? = nil, removesPassport: Bool = false) {
        self.name = name
        self.trips = trips
        self.passport = passport
        self.removesPassport = removesPassport
    }

    private enum CodingKeys: String, CodingKey { case name, trips, passport }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decode(String.self, forKey: .name)
        trips = try container.decode([SharedTripDTO].self, forKey: .trips)
        passport = try container.decodeIfPresent(SharePassportDTO.self, forKey: .passport)
        // `"passport": null` is the removal; a missing key keeps it.
        removesPassport = container.contains(.passport) ? try container.decodeNil(forKey: .passport) : false
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(name, forKey: .name)
        try container.encode(trips, forKey: .trips)
        if let passport {
            try container.encode(passport, forKey: .passport)
        } else if removesPassport {
            try container.encodeNil(forKey: .passport)
        }
    }
}

public struct HealthDTO: Codable, Sendable {
    public struct Budget: Codable, Sendable {
        public let used: Int
        public let limit: Int
    }

    public let status: String
    public let provider: String
    public let budget: Budget?
}

/// What the backend says about where an answer came from, and how fresh it is.
public struct ResponseMeta: Codable, Equatable, Sendable {
    public let source: String?
    /// When the server last asked the provider for it.
    public let fetchedAt: Date?
    /// When the reading behind it was taken (a train's live reading); older servers leave it out.
    public let readingAt: Date?
    public let cached: Bool?
    /// True when the provider could not be asked and an answer past its time was used instead.
    public let stale: Bool?

    public init(source: String? = nil, fetchedAt: Date?, readingAt: Date?, cached: Bool? = nil, stale: Bool?) {
        self.source = source
        self.fetchedAt = fetchedAt
        self.readingAt = readingAt
        self.cached = cached
        self.stale = stale
    }

    /// When to count the data as read: now for a fresh answer, or when the
    /// old reading was taken, so it is never passed off as current.
    public func readingTime(now: Date) -> Date {
        guard stale == true, let taken = readingAt ?? fetchedAt else { return now }
        return min(now, taken)
    }
}

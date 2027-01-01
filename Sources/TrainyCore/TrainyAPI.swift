import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Why a request to the Trainy backend failed, in terms a screen can act on.
public struct APIError: Error, Equatable {
    public enum Kind: Equatable, Sendable {
        case badRequest, unauthorized, notFound, rateLimited, upstreamUnavailable, server, offline, decoding
        /// The train is known but does not leave on the date asked for.
        case notRunning
        /// The backup changed on the server since this phone last read it.
        case conflict
    }

    public let kind: Kind
    public let message: String

    public init(kind: Kind, message: String) {
        self.kind = kind
        self.message = message
    }
}

/// Sends one HTTP request. Tests swap this for a canned-answer version.
public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (data: Data, status: Int)
}

public struct URLSessionTransport: HTTPTransport {
    public init() {}

    /// Cancelling the Swift task cancels the request too, so a search or
    /// board that is no longer wanted stops using the connection.
    public func send(_ request: URLRequest) async throws -> (data: Data, status: Int) {
        let holder = TaskHolder()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                let task = URLSession.shared.dataTask(with: request) { data, response, error in
                    if let error {
                        continuation.resume(throwing: error)
                        return
                    }
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    continuation.resume(returning: (data ?? Data(), status))
                }
                holder.start(task)
            }
        } onCancel: {
            holder.cancel()
        }
    }

    /// The request in flight, so the cancellation handler (which can run on
    /// any thread, before or after the request starts) can reach it.
    private final class TaskHolder: @unchecked Sendable {
        private let lock = NSLock()
        private var task: URLSessionTask?
        private var cancelled = false

        func start(_ task: URLSessionTask) {
            lock.lock()
            self.task = task
            let cancelled = self.cancelled
            lock.unlock()
            // A cancelled request still calls back (with `URLError.cancelled`), so the continuation is resumed.
            if cancelled { task.cancel() } else { task.resume() }
        }

        func cancel() {
            lock.lock()
            cancelled = true
            let task = self.task
            lock.unlock()
            task?.cancel()
        }
    }
}

/// Client for the Trainy backend. One method per endpoint of the contract.
public struct TrainyAPI: Sendable {
    public let baseURL: URL
    private let transport: HTTPTransport
    private let timeout: TimeInterval

    public init(baseURL: URL, transport: HTTPTransport = URLSessionTransport(), timeout: TimeInterval = 12) {
        self.baseURL = baseURL
        self.transport = transport
        self.timeout = timeout
    }

    // MARK: Endpoints

    public func health() async throws -> HealthDTO {
        let (data, status) = try await raw("GET", "health")
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.decode(HealthDTO.self, from: data)
    }

    /// The run starting on `date`. With `from`, `date` is instead the day the
    /// train leaves that station (a booking's boarding date), and the server
    /// works out the run's start date from the timetable.
    public func train(number: String, date: String? = nil, from: String? = nil) async throws -> TrainDTO {
        try await trainReading(number: number, date: date, from: from).train
    }

    /// The same, with how fresh the server says the answer is. A train read
    /// while the provider was down can be an old reading the server kept.
    public func trainReading(number: String, date: String? = nil, from: String? = nil) async throws -> (train: TrainDTO, meta: ResponseMeta?) {
        let (data, status) = try await raw("GET", "v1/trains/\(number)", query: ["date": date, "from": date == nil ? nil : from?.uppercased()])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        let train = try Self.unwrap(TrainDTO.self, from: data)
        return (train, try? Self.decoder.decode(MetaEnvelope.self, from: data).meta)
    }

    public func runningTrains() async throws -> [RunningTrain] {
        try await get("v1/trains/running", query: [:])
    }

    public func pnr(_ pnr: String) async throws -> PNRDTO {
        try await get("v1/pnr/\(pnr.filter(\.isNumber))")
    }

    public func board(station code: String, arrivals: Bool, hours: Int = 4) async throws -> BoardDTO {
        try await get(
            "v1/stations/\(code.uppercased())/board",
            query: ["type": arrivals ? "arrivals" : "departures", "hours": String(hours)]
        )
    }

    public func trainsBetween(from: String, to: String, date: String) async throws -> [BetweenDTO] {
        try await get("v1/trains/between", query: ["from": from.uppercased(), "to": to.uppercased(), "date": date])
    }

    public func punctuality(number: String) async throws -> PunctualityDTO {
        try await get("v1/trains/\(number)/punctuality")
    }

    public func searchTrains(_ text: String) async throws -> [TrainRefDTO] {
        try await get("v1/trains/search", query: ["q": text])
    }

    public func searchStations(_ text: String) async throws -> [StationDTO] {
        try await get("v1/stations/search", query: ["q": text])
    }

    /// How stations are doing: on-time share, delays and cancellations, from
    /// trains the server already follows.
    public func stationStats(window: StatsWindow, region: StatsRegion) async throws -> StationStatsDTO {
        try await get("v1/stations/stats", query: ["window": window.rawValue, "region": region.rawValue])
    }

    public func createShare(_ request: ShareRequest) async throws -> CreatedShareDTO {
        let body = try JSONEncoder().encode(request)
        let (data, status) = try await raw("POST", "v1/shares", body: body)
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(CreatedShareDTO.self, from: data)
    }

    public func share(code: String) async throws -> ShareDTO {
        try await get("v1/shares/\(code.uppercased())")
    }

    /// Replaces the name and trains of a share this phone created.
    public func updateShare(code: String, key: String, _ request: ShareRequest) async throws -> ShareDTO {
        let body = try JSONEncoder().encode(request)
        let (data, status) = try await raw("PUT", "v1/shares/\(code.uppercased())", body: body, headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(ShareDTO.self, from: data)
    }

    public func deleteShare(code: String, key: String) async throws {
        let (data, status) = try await raw("DELETE", "v1/shares/\(code.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// Tells `friend`'s share that the owner of `code` added it, so the
    /// friend's phone adds them back. Repeating it is harmless.
    public func follow(code: String, key: String, friend: String) async throws {
        let (data, status) = try await raw("PUT", "v1/shares/\(code.uppercased())/follows/\(friend.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// Takes the owner of `code` off `friend`'s followers.
    public func unfollow(code: String, key: String, friend: String) async throws {
        let (data, status) = try await raw("DELETE", "v1/shares/\(code.uppercased())/follows/\(friend.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// Takes `follower` off this share's list, so no phone of this account adds them back.
    public func removeFollower(code: String, key: String, follower: String) async throws {
        let (data, status) = try await raw("DELETE", "v1/shares/\(code.uppercased())/followers/\(follower.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// The codes of everyone who added this phone's code, oldest first.
    public func followers(code: String, key: String) async throws -> [String] {
        let (data, status) = try await raw("GET", "v1/shares/\(code.uppercased())/followers", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(ShareFollowersDTO.self, from: data).followers
    }

    static let shareKeyHeader = "X-Share-Key"

    // MARK: Plumbing

    private static func bearer(_ token: String?) -> [String: String] {
        token.map { ["Authorization": "Bearer \($0)"] } ?? [:]
    }

    /// A request with no body whose answer is decoded from the envelope.
    func send<T: Decodable>(_ method: String, _ path: String, token: String? = nil) async throws -> T {
        let (data, status) = try await raw(method, path, headers: Self.bearer(token))
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(T.self, from: data)
    }

    /// A request with a JSON body whose answer is decoded from the envelope.
    func send<T: Decodable, Body: Encodable>(_ method: String, _ path: String, _ body: Body, token: String? = nil) async throws -> T {
        let (data, status) = try await raw(method, path, body: try JSONEncoder().encode(body), headers: Self.bearer(token))
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(T.self, from: data)
    }

    /// A request answered with no content.
    func sendEmpty(_ method: String, _ path: String, token: String? = nil) async throws {
        let (data, status) = try await raw(method, path, headers: Self.bearer(token))
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// A request with a JSON body answered with no content.
    func sendEmpty<Body: Encodable>(_ method: String, _ path: String, _ body: Body) async throws {
        let (data, status) = try await raw(method, path, body: try JSONEncoder().encode(body))
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    private func get<T: Decodable>(_ path: String, query: [String: String?] = [:]) async throws -> T {
        let (data, status) = try await raw("GET", path, query: query)
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(T.self, from: data)
    }

    func request(_ method: String, _ path: String, query: [String: String?] = [:], body: Data? = nil, headers: [String: String] = [:]) -> URLRequest? {
        guard var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            return nil
        }
        let items = query
            .compactMap { key, value in value.map { URLQueryItem(name: key, value: $0) } }
            .sorted { $0.name < $1.name }
        if !items.isEmpty { components.queryItems = items }
        guard let url = components.url else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        return request
    }

    /// For requests defined in other files of this module.
    func rawRequest(_ method: String, _ path: String, query: [String: String?] = [:], body: Data? = nil, headers: [String: String] = [:]) async throws -> (Data, Int) {
        try await raw(method, path, query: query, body: body, headers: headers)
    }

    private func raw(_ method: String, _ path: String, query: [String: String?] = [:], body: Data? = nil, headers: [String: String] = [:]) async throws -> (Data, Int) {
        guard let request = request(method, path, query: query, body: body, headers: headers) else {
            throw APIError(kind: .badRequest, message: tr("The server address is not valid."))
        }
        do {
            let (data, status) = try await transport.send(request)
            return (data, status)
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as URLError where error.code == .cancelled {
            // The task that asked was cancelled: not a network problem, so not "offline".
            throw CancellationError()
        } catch {
            throw APIError(kind: .offline, message: tr("Could not reach the Trainy server."))
        }
    }

    // MARK: Decoding

    private struct Envelope<T: Decodable>: Decodable {
        let data: T
    }

    private struct MetaEnvelope: Decodable {
        let meta: ResponseMeta
    }

    private struct ErrorEnvelope: Decodable {
        struct Body: Decodable {
            let code: String
            let message: String
        }

        let error: Body
    }

    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = parseDate(text) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not an ISO 8601 date: \(text)"))
        }
        return decoder
    }()

    /// Accepts ISO 8601 with an offset, with or without fractional seconds.
    public static func parseDate(_ text: String) -> Date? {
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        if let date = plain.date(from: text) { return date }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: text)
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError(kind: .decoding, message: tr("The server sent something the app could not read."))
        }
    }

    /// Reads the payload out of the `{ "data": ... }` envelope; a bare payload is accepted too.
    static func unwrap<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        if let wrapped = try? decoder.decode(Envelope<T>.self, from: data) { return wrapped.data }
        return try decode(T.self, from: data)
    }

    static func error(from data: Data, status: Int) -> APIError {
        let body = try? decoder.decode(ErrorEnvelope.self, from: data)
        let kind: APIError.Kind
        switch (body?.error.code, status) {
        case ("bad_request", _), (nil, 400): kind = .badRequest
        case ("unauthorized", _), (nil, 401): kind = .unauthorized
        case ("not_found", _), (nil, 404): kind = .notFound
        case ("not_running", _): kind = .notRunning
        case ("rate_limited", _), (nil, 429): kind = .rateLimited
        case ("upstream_unavailable", _), (nil, 502), (nil, 503), (nil, 504): kind = .upstreamUnavailable
        case ("conflict", _), (nil, 409): kind = .conflict
        default: kind = .server
        }
        return APIError(kind: kind, message: body?.error.message ?? tr("The server answered with an error (%lld).", status))
    }
}

import Foundation

/// Twenty opportunities in thirty seconds of play. The view supplies active
/// time only, so pausing or backgrounding never costs the player a ticket.
public struct TicketRun {
    public static let rounds = 20
    public static let interval = 1.5
    public private(set) var elapsed = 0.0
    public private(set) var score = 0
    public private(set) var streak = 0
    public private(set) var collected = 0
    public private(set) var caught = false
    public var round: Int { Int(elapsed / Self.interval) }
    public var finished: Bool { round >= Self.rounds }
    public var secondsLeft: Int { Int(ceil(Double(Self.rounds) * Self.interval - elapsed)) }

    public init() {}

    public mutating func advance(_ seconds: Double) {
        guard !finished, seconds.isFinite, seconds > 0 else { return }
        let previous = round
        elapsed = min(elapsed + seconds, Double(Self.rounds) * Self.interval)
        if round != previous {
            if !caught || round > previous + 1 { streak = 0 }
            caught = false
        }
    }

    public mutating func catchTicket() {
        guard !finished, !caught else { return }
        caught = true
        streak += 1
        collected += 1
        score += 10 * min(5, streak)
    }
}

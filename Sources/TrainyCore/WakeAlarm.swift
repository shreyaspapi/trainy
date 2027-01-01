import Foundation

/// When the wake-up alarm before the user's stop should ring.
///
/// Only overnight journeys get one: at least four hours long and reaching the
/// stop between 10 pm and 9 am (Indian time), when the traveller is likely
/// asleep. It rings `lead` before the expected arrival.
public enum WakeAlarm {
    public static let lead: TimeInterval = 45 * 60
    /// A planned alarm that moves by less than this is left as it is.
    public static let tolerance: TimeInterval = 5 * 60

    public static func fireDate(departure: Date?, arrival: Date?, now: Date) -> Date? {
        guard let departure, let arrival, arrival.timeIntervalSince(departure) >= 4 * 3600 else { return nil }
        let hour = IST.calendar.component(.hour, from: arrival)
        guard hour >= 22 || hour < 9 else { return nil }
        let fire = arrival.addingTimeInterval(-lead)
        return fire > now.addingTimeInterval(60) ? fire : nil
    }

    /// What the alarm says.
    public static func title(station: String) -> String {
        tr("Wake up: %@ in 45 min", station)
    }
}

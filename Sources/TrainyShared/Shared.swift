import Foundation
import SwiftUI
import TrainyCore
#if canImport(ActivityKit)
import ActivityKit
#endif

// Code used by both the app and the TrainyWidgets extension. Keep it safe for
// app extensions: no UIApplication.shared and nothing else extensions can't call.

#if canImport(ActivityKit)
/// The Live Activity's type. Its fields and `ContentState` live in TrainyCore
/// so they are tested on Linux; ActivityKit only needs to know it is one.
extension TrainActivityAttributes: ActivityAttributes {}
#endif

/// The App Group container the app writes and the widget reads.
public enum SharedContainer {
    /// `group.in.co.trainy.app` in release builds; see `AppGroup.identifier`.
    public static var groupID: String {
        AppGroup.identifier(bundleID: Bundle.main.bundleIdentifier ?? "in.co.trainy.app")
    }

    public static var url: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupID)
    }

    public static func writeSnapshot(_ snapshot: WidgetSnapshot) {
        guard let url = url?.appendingPathComponent(WidgetSnapshot.fileName),
              let data = try? JSONEncoder().encode(snapshot) else { return }
        try? data.write(to: url, options: .atomic)
    }

    public static func readSnapshot() -> WidgetSnapshot? {
        guard let url = url?.appendingPathComponent(WidgetSnapshot.fileName),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    /// Settings both sides read (Units and Time). This phone's own defaults
    /// when the group isn't available.
    public static var defaults: UserDefaults {
        UserDefaults(suiteName: groupID) ?? .standard
    }

    /// Makes this process format times and distances the way the user picked
    /// in Settings > Units and Time.
    public static func loadDisplayUnits() {
        DisplayUnits.current = DisplayUnits.read(from: defaults)
    }
}

public enum WidgetKinds {
    public static let nextTrain = "NextTrain"
    public static let myTrains = "MyTrains"
    public static let arrival = "ArrivalAccessory"
    public static let platform = "PlatformAccessory"
}

/// Colours of the Lock Screen, Dynamic Island and widgets: the app's night
/// navy with signal yellow.
public enum TrainyPalette {
    public static let navy = Color(red: 0x0B / 255, green: 0x15 / 255, blue: 0x30 / 255)
    public static let deepNavy = Color(red: 0x07 / 255, green: 0x0B / 255, blue: 0x18 / 255)
    public static let yellow = Color(red: 1, green: 0xD6 / 255, blue: 0x0A / 255)
    public static let onYellow = Color(red: 0x1A / 255, green: 0x14 / 255, blue: 0)
    public static let good = Color(red: 0x30 / 255, green: 0xD1 / 255, blue: 0x58 / 255)
    public static let warn = Color(red: 1, green: 0x9F / 255, blue: 0x0A / 255)
    public static let bad = Color(red: 1, green: 0x45 / 255, blue: 0x3A / 255)
    public static let track = Color.white.opacity(0.16)

    /// Green on time, orange late, red an hour late or cancelled.
    public static func color(for state: TrainLiveState) -> Color {
        state.status == .cancelled ? bad : color(delayMinutes: state.delayMinutes)
    }

    /// The same for a delay on its own, such as at one end of the journey.
    public static func color(delayMinutes: Int) -> Color {
        if delayMinutes >= 60 { return bad }
        return delayMinutes > 0 ? warn : good
    }
}

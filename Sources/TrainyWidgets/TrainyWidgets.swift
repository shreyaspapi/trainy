import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

// The TrainyWidgets app extension (in.co.trainy.app.widgets): the Live
// Activity on the Lock Screen and in the Dynamic Island, and the home-screen
// widget. xtool builds this library product into PlugIns/TrainyWidgets.appex;
// see the `extensions:` entry in xtool.yml.

@main
struct TrainyWidgetBundle: WidgetBundle {
    init() {
        // 24 or 12-hour times, as picked in the app's Settings > Units and Time.
        SharedContainer.loadDisplayUnits()
    }

    var body: some Widget {
        NextTrainWidget()
        TrainLiveActivityWidget()
    }
}

// MARK: Pieces shared by the Live Activity and the widget

/// The yellow square with a tram, as on every train in the app.
struct TramBadge: View {
    var size: CGFloat = 22

    var body: some View {
        Image(systemName: "tram.fill")
            .font(.system(size: size * 0.5, weight: .bold))
            .foregroundStyle(TrainyPalette.onYellow)
            .frame(width: size, height: size)
            .background(TrainyPalette.yellow, in: RoundedRectangle(cornerRadius: size * 0.24, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// How far along your part of the route the train is.
struct ProgressTrack: View {
    let value: Double
    var height: CGFloat = 6

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(TrainyPalette.track)
                Capsule()
                    .fill(TrainyPalette.yellow)
                    .frame(width: max(height, geo.size.width * min(1, max(0, value))))
            }
        }
        .frame(height: height)
        .accessibilityElement()
        .accessibilityLabel("Journey progress")
        .accessibilityValue("\(Int((min(1, max(0, value)) * 100).rounded())) percent")
    }
}

/// `PLATFORM` over a big yellow number.
struct PlatformLabel: View {
    let number: String
    var size: CGFloat = 26

    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text("PLATFORM").font(.system(size: 9, weight: .semibold)).foregroundStyle(.white.opacity(0.65))
            Text(number)
                .font(.system(size: size, weight: .bold).monospacedDigit())
                .foregroundStyle(TrainyPalette.yellow)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Plain-English lines for a reading, used by both the Lock Screen and widgets.
struct TrainLines {
    let info: TrainActivityAttributes
    let state: TrainLiveState
    /// When the widget's reading is older than the train's departure, it is on its way.
    var departed = false

    /// Read before departure, but the departure time has passed since.
    private var guessed: Bool { state.status == .upcoming && departed }

    private var status: TrainLiveState.Status { guessed ? .running : state.status }

    /// Small line above the main one.
    var caption: String {
        switch status {
        case .upcoming: return "Leaves \(info.fromName)"
        case .running: return state.nextStopName == nil || guessed ? "On the way to \(info.toName)" : "Next stop"
        case .arrived: return "Arrived"
        case .cancelled: return "Cancelled"
        }
    }

    /// The main line: what happens next and when.
    var main: String {
        switch status {
        case .upcoming:
            return state.nextStopDate.map { "at \(IST.time($0))" } ?? info.fromName
        case .running:
            if !guessed, let name = state.nextStopName {
                return state.nextStopDate.map { "\(name) \(IST.time($0))" } ?? name
            }
            return "Arrives \(IST.time(state.destinationDate))"
        case .arrived:
            return info.toName
        case .cancelled:
            return "This train is not running"
        }
    }

    /// `NDLS 08:32`
    var destination: String {
        status == .cancelled ? info.toCode : "\(info.toCode) \(IST.time(state.destinationDate))"
    }

    var showsProgress: Bool { status == .running || status == .arrived }
}

import ActivityKit
import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

/// A followed train on the Lock Screen and in the Dynamic Island. The app
/// starts it; the Trainy server keeps it current with pushes.
struct TrainLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TrainActivityAttributes.self) { context in
            LockScreenLiveView(info: context.attributes, state: context.state, isStale: context.isStale)
                .activityBackgroundTint(TrainyPalette.navy)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(PushTripRef(trainNumber: context.attributes.trainNumber, date: context.attributes.date).url)
        } dynamicIsland: { context in
            let info = context.attributes
            let state = context.state
            let lines = TrainLines(info: info, state: state)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        TramBadge(size: 22)
                        Text(info.trainNumber).font(.headline.monospacedDigit())
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(state.delayText)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(TrainyPalette.color(for: state))
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(info.trainName).font(.caption.weight(.semibold)).foregroundStyle(.white.opacity(0.75)).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .bottom) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(lines.caption).font(.caption).foregroundStyle(.white.opacity(0.65)).lineLimit(1)
                                Text(lines.main).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                            }
                            Spacer(minLength: 6)
                            if let platform = state.platform { PlatformLabel(number: platform, size: 22) }
                        }
                        if lines.showsProgress { ProgressTrack(value: state.progress, height: 5) }
                        HStack {
                            Text(info.fromCode)
                            Spacer()
                            Text(lines.destination)
                        }
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.white.opacity(0.65))
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: "tram.fill").foregroundStyle(TrainyPalette.yellow)
            } compactTrailing: {
                if state.status == .cancelled {
                    // No arrival to count down to.
                    Image(systemName: "xmark.circle.fill")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(TrainyPalette.color(for: state))
                } else {
                    Text(IST.time(state.status == .upcoming ? (state.nextStopDate ?? state.destinationDate) : state.destinationDate))
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(TrainyPalette.color(for: state))
                }
            } minimal: {
                Image(systemName: "tram.fill").foregroundStyle(TrainyPalette.yellow)
            }
            .keylineTint(TrainyPalette.yellow)
            .widgetURL(PushTripRef(trainNumber: info.trainNumber, date: info.date).url)
        }
    }
}

/// The Lock Screen banner.
struct LockScreenLiveView: View {
    let info: TrainActivityAttributes
    let state: TrainLiveState
    var isStale = false

    var body: some View {
        let lines = TrainLines(info: info, state: state)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                TramBadge(size: 24)
                Text("\(info.trainNumber) \(info.trainName)")
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                Spacer(minLength: 6)
                Text(state.delayText)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(TrainyPalette.color(for: state))
            }
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(lines.caption).font(.footnote).foregroundStyle(.white.opacity(0.65)).lineLimit(1)
                    Text(lines.main).font(.title3.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
                }
                Spacer(minLength: 8)
                if let platform = state.platform { PlatformLabel(number: platform) }
            }
            if lines.showsProgress { ProgressTrack(value: state.progress) }
            HStack {
                Text(info.fromCode)
                Spacer()
                if isStale {
                    Text("Updated \(IST.time(state.updatedDate))")
                    Spacer()
                }
                Text(state.status == .cancelled ? info.toCode : "Arrives \(lines.destination)")
            }
            .font(.caption.weight(.semibold).monospacedDigit())
            .foregroundStyle(.white.opacity(0.65))
        }
        .padding(16)
        .foregroundStyle(.white)
    }
}

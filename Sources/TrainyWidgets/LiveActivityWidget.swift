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
            let lines = WidgetLines(info: context.attributes, state: context.state, departure: context.attributes.departure, now: Date())
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 8) {
                        WidgetTramBadge(size: 24)
                        Text(lines.info.trainNumber).font(.title3.weight(.semibold).monospacedDigit())
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    WidgetStatusPill(lines.status, color: TrainyPalette.color(for: lines.state))
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        VStack(spacing: 2) {
                            WidgetRouteTrack(from: lines.info.fromCode, to: lines.info.toCode, progress: lines.progress, codeSize: 28)
                            HStack {
                                if !lines.departureLine.isEmpty { widgetLabelled(lines.departureLine) }
                                Spacer(minLength: 6)
                                widgetLabelled(lines.arrivalLine)
                            }
                            .font(.caption.monospacedDigit())
                        }
                        Rectangle().fill(Color.white.opacity(0.14)).frame(height: 1)
                        HStack {
                            widgetLabelled(lines.phase == .running ? lines.nextLine : "\(lines.stopLabel) \(lines.stop)")
                                .font(.subheadline)
                                .lineLimit(1)
                            Spacer(minLength: 6)
                            if let platform = lines.platform {
                                Text("PF \(platform)")
                                    .font(.subheadline.weight(.bold).monospacedDigit())
                                    .foregroundStyle(TrainyPalette.onYellow)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(TrainyPalette.yellow, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                                    .accessibilityLabel("Platform \(platform)")
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                    .foregroundStyle(Color.white)
                }
            } compactLeading: {
                WidgetTramBadge(size: 20)
            } compactTrailing: {
                if let target = lines.countdownTarget, target > Date() {
                    // Counts down by itself between pushes.
                    Text(timerInterval: Date()...target, countsDown: true, showsHours: true)
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(TrainyPalette.color(for: lines.state))
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 64)
                } else {
                    Text(lines.status)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(TrainyPalette.color(for: lines.state))
                        .lineLimit(1)
                        .frame(maxWidth: 72)
                }
            } minimal: {
                ProgressRing(progress: lines.progress)
            }
            .keylineTint(TrainyPalette.yellow)
            .widgetURL(PushTripRef(trainNumber: lines.info.trainNumber, date: lines.info.date).url)
        }
    }
}

/// The Lock Screen card: the departure board for your train.
struct LockScreenLiveView: View {
    let info: TrainActivityAttributes
    let state: TrainLiveState
    var isStale = false

    var body: some View {
        let lines = WidgetLines(info: info, state: state, departure: info.departure, now: Date())
        VStack(alignment: .leading, spacing: 6) {
            WidgetJourneyCard(lines: lines, countdown: countdown(lines), codeSize: 34, showsName: true, spacing: 9)
            if isStale {
                Text("Updated \(IST.time(state.updatedDate))")
                    .font(.caption2)
                    .foregroundStyle(Color.white.opacity(0.5))
            }
        }
        .padding(16)
    }

    /// ARRIVES IN as a live timer, so it stays right between pushes.
    private func countdown(_ lines: WidgetLines) -> Text {
        guard let target = lines.countdownTarget, target > Date() else { return Text(lines.countdown) }
        return Text(timerInterval: Date()...target, countsDown: true, showsHours: true)
    }
}

/// The minimal Dynamic Island: a ring of the journey around the tram.
struct ProgressRing: View {
    let progress: Double

    var body: some View {
        ZStack {
            Circle().stroke(TrainyPalette.yellow.opacity(0.25), lineWidth: 2.5)
            Circle()
                .trim(from: 0, to: min(1, max(0.02, progress)))
                .stroke(TrainyPalette.yellow, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Image(systemName: "tram.fill")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(TrainyPalette.yellow)
        }
        .padding(1)
        .accessibilityElement()
        .accessibilityLabel("Journey progress")
        .accessibilityValue("\(Int((min(1, max(0, progress)) * 100).rounded())) percent")
    }
}

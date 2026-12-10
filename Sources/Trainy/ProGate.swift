import SwiftUI
import TrainyCore

/// Stands in for a locked Pro section: what it is, one line on what it
/// gives, and a button that opens Trainy Pro.
struct ProTeaser: View {
    let symbol: String
    let title: String
    let detail: String
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: symbol)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(Color.onYellow)
                    .frame(width: 36, height: 36)
                    .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(title).font(.headline)
                        Image(systemName: "lock.fill").font(.caption.weight(.semibold)).foregroundStyle(Color.secondary)
                    }
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 4)
                Text("Pro")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(Color.onYellow)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color.trainYellow, in: Capsule())
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.trainYellow.opacity(0.25), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title), Trainy Pro. \(detail)")
        .accessibilityHint("Opens Trainy Pro")
    }
}

// The per-train Pro sections of a train's sheet, while locked.
extension TrainDetailPanel {
    var standTeaser: some View {
        ProTeaser(
            symbol: "figure.walk",
            title: "Where to Stand",
            detail: "Your coach's spot on the platform, so you wait at the right door.",
            action: onPro
        )
    }

    var forecastTeaser: some View {
        ProTeaser(
            symbol: "chart.bar.xaxis",
            title: "Arrival Forecast",
            detail: "How late \(trip.number) is likely to be, from its recent runs.",
            action: onPro
        )
    }
}

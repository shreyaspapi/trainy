import SwiftUI
import TrainyCore

/// A straight line across the middle, for dashed tear lines.
struct HorizontalLine: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return path
    }
}

/// The dark sky behind the welcome screen: a signal-yellow glow above, a cool blue one below, and a few stars.
struct NightSky: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: 0x0B1530), Color(hex: 0x070B18), Color(hex: 0x05070D)], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [Color.trainYellow.opacity(0.28), .clear], center: UnitPoint(x: 0.5, y: 0.05), startRadius: 0, endRadius: 360)
            RadialGradient(colors: [Color(hex: 0x2B5BD7, opacity: 0.32), .clear], center: UnitPoint(x: 0.1, y: 0.75), startRadius: 0, endRadius: 420)
            Canvas { context, size in
                // Fixed positions, so the stars don't jump when the view redraws.
                for i in 0..<70 {
                    let x = CGFloat((i * 7919) % 1000) / 1000 * size.width
                    let y = CGFloat((i * 104_729) % 1000) / 1000 * size.height * 0.7
                    let d: CGFloat = i % 9 == 0 ? 2.2 : 1.3
                    let alpha = 0.15 + Double((i * 31) % 50) / 100
                    context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: d, height: d)), with: .color(.white.opacity(alpha)))
                }
            }
        }
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }

    static let trainYellow = Color(hex: 0xFFD60A)
    static let trainBlue = Color(hex: 0x6EA8FF)
    static let accentBlue = Color(hex: 0x3B9BFF)
    static let cardFill = Color.white.opacity(0.07)
    static let panelTint = Color(hex: 0x0E0E12, opacity: 0.55)
    static let onYellow = Color(hex: 0x1A1400)
    static let onYellowSoft = Color(hex: 0x3A2F00)
}

extension StatusKind {
    var color: Color {
        switch self {
        case .good: return Color.green
        case .warn: return Color.orange
        case .bad: return Color.red
        case .hot: return Color.trainYellow
        case .neutral: return Color.secondary
        }
    }
}

// MARK: - Building blocks

struct Card<Content: View>: View {
    let padding: CGFloat
    let spacing: CGFloat
    let content: Content

    init(padding: CGFloat = 16, spacing: CGFloat = 10, @ViewBuilder content: () -> Content) {
        self.padding = padding
        self.spacing = spacing
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: spacing) { content }
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

struct Tile: View {
    let label: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(Color.secondary)
            Text(value).font(.headline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

struct PlatformBadge: View {
    let number: String
    var hot = false

    var body: some View {
        VStack(spacing: 0) {
            Text("PF")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(hot ? Color.onYellowSoft : Color.secondary)
            Text(number)
                .font(.title3.weight(.bold))
                .foregroundStyle(hot ? Color.onYellow : Color.primary)
        }
        .frame(width: 46, height: 52)
        .background(hot ? Color.trainYellow : Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Platform \(number)")
    }
}

struct PlatformHero: View {
    let number: String
    var size: CGFloat = 96

    var body: some View {
        VStack(spacing: -2) {
            Text("PLATFORM")
                .font(.system(size: size * 0.115, weight: .semibold))
                .foregroundStyle(Color.onYellowSoft)
            Text(number)
                .font(.system(size: size * 0.56, weight: .bold))
                .foregroundStyle(Color.onYellow)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
        }
        .frame(width: size, height: size)
        .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: size * 0.23, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Platform \(number)")
    }
}

struct ProgressBar: View {
    let value: Double
    var color: Color = .trainBlue

    var body: some View {
        Capsule()
            .fill(Color.white.opacity(0.14))
            .frame(height: 6)
            .overlay(alignment: .leading) {
                GeometryReader { geo in
                    Capsule().fill(color).frame(width: max(6, geo.size.width * value))
                }
            }
    }
}

struct Avatar: View {
    let initials: String
    let color: Color
    var size: CGFloat = 44
    var ring = false

    var body: some View {
        // No name yet: a person symbol instead of "?".
        Group {
            if initials == "?" {
                Image(systemName: "person.fill").font(.system(size: size * 0.42, weight: .semibold))
            } else {
                Text(initials).font(.system(size: size * 0.38, weight: .semibold))
            }
        }
            .foregroundStyle(Color.white)
            .frame(width: size, height: size)
            .background(color, in: Circle())
            .overlay { if ring { Circle().stroke(Color.white, lineWidth: 2) } }
    }
}

struct Pill: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .foregroundStyle(color)
            .padding(.horizontal, 9)
            .padding(.vertical, 3)
            .background(color.opacity(0.2), in: Capsule())
    }
}

struct SectionLabel: View {
    let text: String

    var body: some View {
        Text(text.uppercased())
            .font(.caption.weight(.semibold))
            .foregroundStyle(Color.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct EndpointLabel: View {
    let departing: Bool
    let code: String
    let time: String
    let color: Color

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: departing ? "arrow.up.right.circle.fill" : "arrow.down.right.circle.fill")
                .font(.callout)
                .foregroundStyle(color)
            Text(code).font(.callout).foregroundStyle(Color.secondary)
            Text(time).font(.callout.monospacedDigit()).foregroundStyle(color)
        }
    }
}

struct GlassIconButton: View {
    let systemImage: String
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            CircleIcon(systemImage: systemImage)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// Round icon used for the buttons in a panel header. The panel is already
/// glass, and glass on top of glass is hard to see, so this is a plain
/// translucent fill that stays readable over any map.
struct CircleIcon: View {
    let systemImage: String

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(Color.white)
            .frame(width: 40, height: 40)
            .background(Color.white.opacity(0.16), in: Circle())
            // The circle is 40pt; the touch area is the recommended 44pt.
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }
}

/// Standard wrapper for the detail screens that open as sheets.
struct SheetScaffold<Content: View>: View {
    let title: String
    let subtitle: String?
    let content: Content
    @Environment(\.dismiss) private var dismiss

    init(title: String, subtitle: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.content = content()
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let subtitle {
                        Text(subtitle).font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    content
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .navigationTitle(title)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("Close")
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .formSheetOnPad()
    }
}

// MARK: - Fields and main buttons

extension View {
    /// The one look for text fields: a soft rounded box, 48 points tall at
    /// the default text size. Apply it to the field, or to the row holding
    /// the field with its icon and clear button.
    func trainyField() -> some View {
        padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(minHeight: 48)
            .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    /// The label of a full-width main button: bold and edge to edge, the
    /// same height everywhere. Pair it with `mainButtonStyle`.
    func primaryLabel() -> some View {
        font(.headline)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
    }

    /// Filled glass for the screen's main action, plain glass for the others.
    @ViewBuilder func mainButtonStyle(prominent: Bool = true) -> some View {
        if prominent {
            buttonStyle(.glassProminent)
        } else {
            buttonStyle(.glass)
        }
    }
}

// MARK: - Touch areas

extension View {
    /// Takes touches a little beyond what is drawn, so a small control
    /// reaches the 44-point minimum, without moving anything around it. Use
    /// it on a button's label.
    func touchArea(vertical: CGFloat = 0, horizontal: CGFloat = 0) -> some View {
        padding(.vertical, vertical)
            .padding(.horizontal, horizontal)
            .contentShape(Rectangle())
            .padding(.vertical, -vertical)
            .padding(.horizontal, -horizontal)
    }
}

// MARK: - Presenting on iPad

extension View {
    /// On iPad a sheet opens as a centred form sheet, the width of a phone
    /// screen or a little more, instead of a page stretched across the
    /// screen. Apply it to the sheet's content. On iPhone it does nothing.
    @ViewBuilder func formSheetOnPad() -> some View {
        if UIDevice.current.userInterfaceIdiom == .pad {
            presentationSizing(.form)
        } else {
            self
        }
    }
}

import SwiftUI

/// The welcome screen's picture: India in outline on the night sky, with the
/// Mumbai to Delhi line and a train on it, drawn from the Figma design's own
/// paths (`WelcomeMapData`).
struct WelcomeMap: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false

    private static let india = SVGPath.parse(WelcomeMapData.india)
    private static let lanka = SVGPath.parse(WelcomeMapData.lanka)
    private static let route = SVGPath.parse(WelcomeMapData.route)
    private static let ink = Color(hex: 0x05080F)

    var body: some View {
        GeometryReader { geo in
            let size = WelcomeMapData.size
            let s = min(geo.size.width / size.width, geo.size.height / size.height)
            let t = CGAffineTransform(
                translationX: (geo.size.width - size.width * s) / 2,
                y: (geo.size.height - size.height * s) / 2
            ).scaledBy(x: s, y: s)
            let marker = WelcomeMapData.marker.applying(t)

            ZStack(alignment: .topLeading) {
                RadialGradient(colors: [Color.trainYellow.opacity(0.16), .clear], center: .center, startRadius: 0, endRadius: 150 * s)

                ForEach(Array(WelcomeMapData.tones.enumerated()), id: \.offset) { _, tone in
                    let r = tone.applying(t)
                    Ellipse()
                        .fill(Color.white.opacity(0.04))
                        .frame(width: r.width, height: r.height)
                        .blur(radius: 6.5 * s)
                        .offset(x: r.minX, y: r.minY)
                }

                let land = Self.india.applying(t)
                let lanka = Self.lanka.applying(t)
                land.fill(Color.white.opacity(0.08))
                land.stroke(Color.white.opacity(0.28), lineWidth: 0.65 * s)
                lanka.fill(Color.white.opacity(0.08))
                lanka.stroke(Color.white.opacity(0.28), lineWidth: 0.65 * s)

                let line = Self.route.applying(t)
                line.stroke(Color(hex: 0x5B9BFF).opacity(0.4), style: StrokeStyle(lineWidth: 5.5 * s, lineCap: .round, lineJoin: .round))
                line.stroke(Color(hex: 0xDCE9FF), style: StrokeStyle(lineWidth: 1.6 * s, lineCap: .round, lineJoin: .round))

                label("Delhi", at: WelcomeMapData.delhiLabel.applying(t), scale: s)
                label("Mumbai", at: WelcomeMapData.mumbaiLabel.applying(t), scale: s)

                ZStack {
                    Circle()
                        .fill(Color.trainYellow.opacity(0.35))
                        .scaleEffect(pulse ? 1.9 : 1)
                        .opacity(pulse ? 0 : 1)
                    Circle().fill(Color.trainYellow.opacity(0.28))
                    Circle()
                        .fill(Color.trainYellow)
                        .overlay(Circle().stroke(Self.ink, lineWidth: 1.3 * s))
                        .padding(5.85 * s)
                    Image(systemName: "tram.fill")
                        .font(.system(size: 7.5 * s, weight: .bold))
                        .foregroundStyle(Self.ink)
                }
                .frame(width: marker.width, height: marker.height)
                .offset(x: marker.minX, y: marker.minY)
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
        }
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeOut(duration: 1.8).repeatForever(autoreverses: false)) { pulse = true }
        }
        .accessibilityHidden(true)
    }

    private func label(_ text: String, at rect: CGRect, scale: CGFloat) -> some View {
        Text(text)
            .font(.system(size: 7.8 * scale, weight: .semibold))
            .foregroundStyle(.white)
            .fixedSize()
            .offset(x: rect.minX, y: rect.minY)
    }
}

/// Reads the absolute `M`, `L`, `C`, `Q`, `Z` path data Figma exports.
enum SVGPath {
    static func parse(_ data: String) -> Path {
        let tokens = data.split(whereSeparator: { $0 == " " || $0 == "\n" })
        var path = Path()
        var i = 0
        func point() -> CGPoint? {
            guard i + 1 < tokens.count, let x = Double(tokens[i]), let y = Double(tokens[i + 1]) else { return nil }
            i += 2
            return CGPoint(x: x, y: y)
        }
        while i < tokens.count {
            let command = tokens[i]
            i += 1
            switch command {
            case "M":
                guard let p = point() else { return path }
                path.move(to: p)
            case "L":
                guard let p = point() else { return path }
                path.addLine(to: p)
            case "C":
                guard let c1 = point(), let c2 = point(), let p = point() else { return path }
                path.addCurve(to: p, control1: c1, control2: c2)
            case "Q":
                guard let c = point(), let p = point() else { return path }
                path.addQuadCurve(to: p, control: c)
            case "Z":
                path.closeSubpath()
            default:
                return path
            }
        }
        return path
    }
}

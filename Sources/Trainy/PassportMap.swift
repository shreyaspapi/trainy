import MapKit
import SwiftUI
import TrainyCore

/// A flat violet map of India with the routes travelled, for the passport
/// card. MapKit can't recolour its map, so this is a still picture: a
/// satellite snapshot (it has no labels) with land painted violet and the sea
/// left clear. Being a picture, it costs nothing while the page scrolls.
struct PassportMap: View {
    let routes: [[Coordinate]]
    @State private var art: PassportMapArt.Result?

    private static let land = Color(hex: 0x6A2CF5)
    private static let stop = Color(hex: 0xFFB547)

    var body: some View {
        GeometryReader { geo in
            ZStack {
                if let art {
                    Image(decorative: art.image, scale: art.scale)
                        .resizable()
                        .renderingMode(.template)
                        .foregroundStyle(Self.land)
                    Canvas { context, size in
                        let sx = size.width / art.size.width
                        let sy = size.height / art.size.height
                        for line in art.lines where line.count > 1 {
                            let points = line.map { CGPoint(x: $0.x * sx, y: $0.y * sy) }
                            var path = Path()
                            path.addLines(points)
                            context.stroke(path, with: .color(.white.opacity(0.9)), style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
                            for end in [points[0], points[points.count - 1]] {
                                let dot = CGRect(x: end.x - 4, y: end.y - 4, width: 8, height: 8)
                                context.fill(Path(ellipseIn: dot.insetBy(dx: -1.5, dy: -1.5)), with: .color(Color(hex: 0x2A0E8F)))
                                context.fill(Path(ellipseIn: dot), with: .color(Self.stop))
                            }
                        }
                    }
                }
            }
            .transition(.opacity)
            .task(id: "\(Int(geo.size.width))x\(Int(geo.size.height))-\(routes.count)") {
                guard geo.size.width > 0, geo.size.height > 0 else { return }
                let made = await PassportMapArt.make(size: geo.size, routes: routes)
                // A resize meanwhile started a newer snapshot; this one is for the old size.
                guard !Task.isCancelled, let made else { return }
                withAnimation(.easeOut(duration: 0.35)) { art = made }
            }
        }
        .accessibilityHidden(true)
    }
}

enum PassportMapArt {
    struct Result: @unchecked Sendable {
        let image: CGImage
        let scale: CGFloat
        let size: CGSize
        /// Each route, in points of `size`.
        let lines: [[CGPoint]]
    }

    @MainActor
    static func make(size: CGSize, routes: [[Coordinate]]) async -> Result? {
        let options = MKMapSnapshotter.Options()
        options.region = MapRegions.india
        options.size = size
        options.scale = 2
        options.preferredConfiguration = MKImageryMapConfiguration()
        let snapshotter = MKMapSnapshotter(options: options)
        // Cancelling the task (a resize, or the page going away) stops the
        // snapshot too, instead of letting it finish for nothing.
        let shot: Result? = await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                snapshotter.start { snapshot, _ in
                    guard let snapshot, let image = snapshot.image.cgImage else {
                        continuation.resume(returning: nil)
                        return
                    }
                    let lines = routes.map { route in
                        route.map { snapshot.point(for: CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude)) }
                    }
                    continuation.resume(returning: Result(image: image, scale: snapshot.image.scale, size: size, lines: lines))
                }
            }
        } onCancel: {
            snapshotter.cancel()
        }
        guard let shot, !Task.isCancelled else { return nil }
        let mask = await Task.detached(priority: .userInitiated) { landMask(shot.image) }.value
        guard let mask else { return nil }
        return Result(image: mask, scale: shot.scale, size: shot.size, lines: shot.lines)
    }

    /// Land opaque, water clear. Deep water in satellite imagery is dark and
    /// blue; everything else counts as land.
    nonisolated static func landMask(_ image: CGImage) -> CGImage? {
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        return pixels.withUnsafeMutableBytes { raw -> CGImage? in
            guard let context = CGContext(
                data: raw.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return nil }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            let bytes = raw.bindMemory(to: UInt8.self)
            var i = 0
            while i < bytes.count {
                let r = Int(bytes[i]), g = Int(bytes[i + 1]), b = Int(bytes[i + 2])
                let water = b > r + 12 && b + 8 >= g && r + g + b < 420
                let value: UInt8 = water ? 0 : 255
                bytes[i] = value
                bytes[i + 1] = value
                bytes[i + 2] = value
                bytes[i + 3] = value
                i += 4
            }
            return context.makeImage()
        }
    }
}

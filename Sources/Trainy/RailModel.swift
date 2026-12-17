import SwiftUI

/// The windshield and twin headlights mark the front of the train.
struct DirectionalTrain: View {
    let camera: RailCamera
    let bearing: Double
    let color: Color

    var body: some View {
        VStack(spacing: 2) {
            HStack(spacing: 4) {
                Circle().fill(.white).frame(width: 3, height: 3)
                Circle().fill(.white).frame(width: 3, height: 3)
            }
            Capsule().fill(Color(hex: 0x10243F)).frame(width: 12, height: 5)
            RoundedRectangle(cornerRadius: 2).fill(.black.opacity(0.22)).frame(width: 9, height: 10)
            Capsule().fill(.white.opacity(0.85)).frame(width: 10, height: 2)
        }
        .frame(width: 17, height: 32)
        .background(color.gradient, in: .rect(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(.white, lineWidth: 1.5))
        .shadow(color: .black.opacity(0.75), radius: 3, y: 1)
        .rotationEffect(.degrees(bearing - camera.heading))
    }
}

/// MapKit supplies the terrain and camera. Project a small, screen-sized
/// model at the annotation's ground point, using the same heading and tilt.
/// Only the focused marker needs to redraw during a camera gesture.
@Observable final class RailCamera {
    var heading = 0.0
    var pitch = 0.0
}

struct RailModel: View {
    let camera: RailCamera
    let bearing: Double
    let train: Bool
    let tint: Color

    var body: some View {
        let angle = (bearing - camera.heading) * .pi / 180
        let tilt = camera.pitch * .pi / 180
        Canvas { context, size in
            context.translateBy(x: size.width / 2, y: size.height / 2)
            let model = Projection(angle: angle, tilt: tilt)
            if train {
                model.train(in: &context)
            } else {
                model.station(in: &context, tint: tint)
            }
        }
        .frame(width: 160, height: 160)
        .shadow(color: .black.opacity(0.55), radius: 5, y: 5)
        .allowsHitTesting(false)
    }
}

private struct Projection {
    // x points down the track, y to its right, z up. All parts share
    // the same local axes. Paint far coaches before near ones.
    let angle: Double
    let tilt: Double

    func project(_ x: Double, _ y: Double, _ z: Double) -> CGPoint {
        CGPoint(x: x * sin(angle) + y * cos(angle),
                y: (-x * cos(angle) + y * sin(angle)) * cos(tilt) - z * sin(tilt))
    }

    func box(_ context: inout GraphicsContext, _ x: Double, _ y: Double, _ z: Double,
             _ length: Double, _ width: Double, _ height: Double, _ color: Color) {
        let x0 = x - length / 2, x1 = x + length / 2
        let y0 = y - width / 2, y1 = y + width / 2
        let end = cos(angle) > 0 ? x0 : x1
        let side = sin(angle) > 0 ? y1 : y0
        let top = z + height
        func face(_ points: [CGPoint], shade: Double) {
            var path = Path()
            path.addLines(points)
            path.closeSubpath()
            context.fill(path, with: .color(color))
            context.fill(path, with: .color(.black.opacity(shade)))
        }
        face([project(end,y0,z), project(end,y1,z), project(end,y1,top), project(end,y0,top)], shade: 0.30)
        face([project(x0,side,z), project(x1,side,z), project(x1,side,top), project(x0,side,top)], shade: 0.14)
        face([project(x0,y0,top), project(x1,y0,top), project(x1,y1,top), project(x0,y1,top)], shade: 0)
    }

    func train(in context: inout GraphicsContext) {
        let graphite = Color(hex: 0x1D3048)
        let glass = Color(hex: 0x164569)
        let silver = Color(hex: 0xDAE7F4)
        let side = sin(angle) > 0 ? 1.0 : -1.0
        for i in (cos(angle) > 0 ? [1, 0, -1] : [-1, 0, 1]) {
            let cab = i == 1
            let x = Double(i) * 44
            for offset in [-13.0, 13.0] {
                box(&context, x + offset, 0, 0, 10, 15, 5, graphite)
            }
            box(&context, x, 0, 4, 43, 16, 3, graphite)
            box(&context, x, 0, 7, 41, 18, 14, cab ? .trainYellow : silver)
            box(&context, x, 9 * side, 9, 41, 0.5, 2, cab ? .white : .trainBlue)
            for window in -2...2 {
                box(&context, x + Double(window) * 7, 9 * side, 13, 5, 0.5, 5, glass)
            }
            if cab && cos(angle) < 0 {
                for offset in [-4.0, 4.0] {
                    box(&context, x + 20.5, offset, 13, 0.5, 7, 6, glass)
                    box(&context, x + 20.5, offset, 9, 0.5, 3, 2, .white)
                }
            }
            box(&context, x, 0, 21, 40, 17, 2, cab ? .trainYellow : .white)
            box(&context, x - 4, 0, 23, 17, 9, 2, cab ? graphite : Color(hex: 0x92A8C2))
            for vent in -2...2 {
                box(&context, x - 4 + Double(vent) * 3, 0, 25, 1, 8, 0.4, silver)
            }
        }
    }

    func station(in context: inout GraphicsContext, tint: Color) {
        let steel = Color(hex: 0x456281)
        let pale = Color(hex: 0xE4EFFB)
        let side = sin(angle) > 0 ? 1.0 : -1.0
        box(&context, 0, 0, 0, 120, 54, 3, steel)
        for tie in -9...9 {
            box(&context, Double(tie) * 6, 0, 3, 2.5, 50, 1, Color(hex: 0x233448))
        }
        for rail in [-23.0, -16, 16, 23] {
            box(&context, 0, rail, 4, 120, 1.5, 1, pale)
        }
        box(&context, 0, 0, 4, 118, 24, 4, pale)
        for edge in [-10.0, 10] { box(&context, 0, edge, 8, 118, 1.5, 0.5, .trainYellow) }
        for post in [-36.0, -18, 0, 18, 36] {
            box(&context, post, 0, 8, 3, 3, 16, steel)
        }
        box(&context, 0, 0, 24, 88, 25, 3, tint)
        for rib in -5...5 { box(&context, Double(rib) * 8, 0, 27, 1, 25, 1, pale) }
        box(&context, 0, 0, 27, 90, 5, 2, pale)
        box(&context, 0, 13 * side, 18, 22, 1, 7, .trainYellow)
        box(&context, 0, 14 * side, 21, 16, 0.5, 1.5, .onYellow)
    }
}

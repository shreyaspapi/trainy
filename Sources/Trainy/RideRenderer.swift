import RealityKit
import SwiftUI

enum RideCamera: String, CaseIterable {
    case lead = "Front", side = "Side", high = "Aerial", driver = "Cab", orbit = "Orbit"

    /// The name on the camera picker.
    var title: String {
        switch self {
        case .lead: String(localized: "Front")
        case .side: String(localized: "Side")
        case .high: String(localized: "Aerial")
        case .driver: String(localized: "Cab")
        case .orbit: String(localized: "Orbit")
        }
    }

    var pose: (eye: SIMD3<Float>, target: SIMD3<Float>) {
        switch self {
        case .lead: ([31, 8, 11], [1, 1.6, 0])
        case .side: ([6, 6, 36], [-2, 2, 0])
        case .high: ([55, 44, 41], [-14, -3, 0])
        case .driver: ([10, 3.1, 0], [60, 1.1, 0])
        case .orbit: ([22, 12, 16], [0, 1, 0])
        }
    }
}

/// A non-AR scene. The virtual camera never needs access to the phone camera.
struct RideRenderer: UIViewRepresentable {
    let angle: RideCamera
    let night: Bool
    let paused: Bool
    let speed: Float
    let onFailure: () -> Void

    func makeCoordinator() -> Renderer { Renderer() }

    func makeUIView(context: Context) -> ARView {
        let view = ARView(frame: .zero, cameraMode: .nonAR, automaticallyConfigureSession: false)
        view.renderOptions = [.disableMotionBlur, .disableDepthOfField, .disableCameraGrain]
        do {
            try context.coordinator.install(view)
        } catch {
            DispatchQueue.main.async { onFailure() }
        }
        return view
    }

    func updateUIView(_ view: ARView, context: Context) {
        context.coordinator.update(angle: angle, night: night, speed: paused ? nil : speed)
    }

    static func dismantleUIView(_ view: ARView, coordinator: Renderer) {
        coordinator.link?.invalidate()
        view.scene.anchors.removeAll()
    }

    @MainActor final class Renderer {
        private let camera = PerspectiveCamera()
        private var parts = [ModelEntity]()
        private var materials = [UnlitMaterial]()
        private var angle: RideCamera?
        private var night: Bool?
        private var offset: Float = 0
        private var azimuth: Float = 0
        private var velocity: Float = 0
        var link: CADisplayLink?

        func install(_ view: ARView) throws {
            let anchor = AnchorEntity(world: .zero)
            camera.camera = PerspectiveCameraComponent(near: 0.1, far: 900, fieldOfViewInDegrees: 54)
            anchor.addChild(camera)
            materials = try [palette(night: false), palette(night: true)]
            for mesh in [RailScenery.viaduct(), .valley(), .train()] {
                var descriptor = MeshDescriptor()
                descriptor.positions = MeshBuffers.Positions(mesh.vertices)
                descriptor.textureCoordinates = MeshBuffers.TextureCoordinates(mesh.uv)
                descriptor.primitives = .triangles(mesh.indices)
                let model = try MeshResource.generate(from: [descriptor])
                let part = ModelEntity(mesh: model, materials: [materials[0]])
                parts.append(part)
                anchor.addChild(part)
            }
            view.scene.addAnchor(anchor)
            let timer = CADisplayLink(target: self, selector: #selector(advance))
            timer.preferredFramesPerSecond = 30
            timer.add(to: .main, forMode: .common)
            link = timer
        }

        // One vertical gradient per paint, so the mesh can shade entire
        // faces or interpolate from valley floor to summit with one UV.
        private func palette(night: Bool) throws -> UnlitMaterial {
            let paints = RailScenery.Paint.allCases
            let size = CGSize(width: paints.count * 8, height: 128)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let image = UIGraphicsImageRenderer(size: size, format: format).image { renderer in
                let context = renderer.cgContext
                for paint in paints {
                    let rgb = night ? paint.colors.night : paint.colors.day
                    let color = UIColor(Color(hex: UInt32(rgb)))
                    let base: UIColor = paint == .sky
                        ? UIColor(Color(hex: night ? 0x975B85 : 0xFFE2B5))
                        : color.withAlphaComponent(0.55)
                    let x = CGFloat(paint.rawValue * 8)
                    let bounds = CGRect(x: x, y: 0, width: 8, height: size.height)
                    context.saveGState()
                    context.clip(to: bounds)
                    context.setFillColor(UIColor.black.cgColor)
                    context.fill(bounds)
                    if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(),
                                                 colors: [color.cgColor, base.cgColor] as CFArray, locations: nil) {
                        context.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
                    }
                    context.restoreGState()
                }
            }
            guard let bitmap = image.cgImage else { throw CocoaError(.fileReadCorruptFile) }
            let texture = try TextureResource(image: bitmap, options: .init(semantic: .color, mipmapsMode: .none))
            var material = UnlitMaterial(applyPostProcessToneMap: false)
            material.color = .init(texture: .init(texture))
            material.faceCulling = .none
            return material
        }

        func update(angle: RideCamera, night: Bool, speed: Float?) {
            guard link != nil else { return }
            if self.night != night {
                self.night = night
                for part in parts { part.model?.materials = [materials[night ? 1 : 0]] }
            }
            if self.angle != angle {
                self.angle = angle
                azimuth = atan2(angle.pose.eye.z, angle.pose.eye.x)
                camera.look(at: angle.pose.target, from: angle.pose.eye, relativeTo: nil)
            }
            velocity = speed ?? 0
            link?.isPaused = speed == nil
        }

        @objc private func advance(_ timer: CADisplayLink) {
            let dt = Float(min(0.1, timer.targetTimestamp - timer.timestamp))
            offset = (offset + velocity * dt).truncatingRemainder(dividingBy: RailScenery.period)
            parts[0].position.x = -offset
            if angle == .orbit {
                azimuth += dt * 0.18
                let eye = SIMD3<Float>(27*cos(azimuth), 12, 27*sin(azimuth))
                camera.look(at: [0,1,0], from: eye, relativeTo: nil)
            }
        }
    }
}

import CoreMotion
import Photos
import SwiftUI
import UIKit

/// Opened by the share buttons on the Passport: a preview of the card that
/// is shared, an optional holo finish, and ways to save, copy or share it.
struct PassportShareSheet: View {
    /// The rendered passport card; nil only if rendering failed.
    let card: UIImage?
    let message: String

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var holo = false
    @State private var motion = HoloMotion()
    /// The picture that leaves the app: the card, with the sheen baked in when holo is on.
    @State private var exported: UIImage?
    @State private var saved = false
    @State private var copied = false
    @State private var photosDenied = false
    @State private var saveFailed = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    preview
                    holoRow
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 16)
            }
            .scrollIndicators(.hidden)
            // A bar with the scroll edge effect, so the card never runs under the buttons.
            .safeAreaBar(edge: .bottom) { actions }
            .navigationTitle("Share Passport")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("Close")
                }
            }
        }
        .foregroundStyle(Color.primary)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .formSheetOnPad()
        .sensoryFeedback(.success, trigger: saved) { _, new in new }
        .sensoryFeedback(.success, trigger: copied) { _, new in new }
        .onAppear { export() }
        .onChange(of: holo) { _, _ in
            export()
            updateMotion()
        }
        .onChange(of: reduceMotion) { _, _ in updateMotion() }
        .onDisappear { motion.stop() }
        .alert("Trainy can't save to Photos", isPresented: $photosDenied) {
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            Button("OK", role: .cancel) {}
        } message: {
            Text("Allow Trainy to add photos in Settings, then try again.")
        }
        .alert("Couldn't save the image", isPresented: $saveFailed) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Please try again.")
        }
    }

    // MARK: Preview

    @ViewBuilder private var preview: some View {
        if let card {
            Image(uiImage: card)
                .resizable()
                .scaledToFit()
                .overlay {
                    if holo { GeometryReader { geo in sheen(scale: geo.size.width / card.size.width) } }
                }
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
                .accessibilityLabel("Passport card preview")
        } else {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(Color.white.opacity(0.08))
                .aspectRatio(0.8, contentMode: .fit)
                .overlay { ProgressView() }
                .accessibilityLabel("Preparing the passport card")
        }
    }

    /// The sheen, following the phone's tilt, still with Reduce Motion, and
    /// drifting slowly when there is no motion sensor.
    @ViewBuilder private func sheen(scale: CGFloat) -> some View {
        if reduceMotion {
            HoloSheen(tilt: .zero, scale: scale)
        } else if motion.available {
            HoloSheen(tilt: motion.tilt, scale: scale)
        } else {
            TimelineView(.animation) { context in
                let t = context.date.timeIntervalSinceReferenceDate
                HoloSheen(tilt: CGSize(width: sin(t * 0.5), height: cos(t * 0.35) * 0.6), scale: scale)
            }
        }
    }

    private var holoRow: some View {
        Toggle(isOn: $holo) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Holo finish").font(.headline)
                Text("Tilt your phone to see it shine").font(.subheadline).foregroundStyle(Color.secondary)
            }
        }
        .tint(Color.green)
        .padding(.top, 2)
    }

    // MARK: Actions

    private var actions: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button { save() } label: {
                    Label(saved ? String(localized: "Saved") : String(localized: "Save Image"), systemImage: saved ? "checkmark" : "arrow.down.to.line")
                        .font(.subheadline.weight(.semibold))
                        .primaryLabel()
                }
                .buttonStyle(.glass)
                .accessibilityLabel(saved ? String(localized: "Saved to Photos") : String(localized: "Save image to Photos"))
                Button { copy() } label: {
                    Label(copied ? String(localized: "Copied") : String(localized: "Copy Image"), systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(.subheadline.weight(.semibold))
                        .primaryLabel()
                }
                .buttonStyle(.glass)
                .accessibilityLabel(copied ? String(localized: "Image copied") : String(localized: "Copy image"))
            }
            .disabled(exported == nil)
            share
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 8)
    }

    @ViewBuilder private var share: some View {
        let label = Label("Share", systemImage: "square.and.arrow.up")
            .primaryLabel()
            .foregroundStyle(Color.onYellow)
        if let exported {
            let image = Image(uiImage: exported)
            ShareLink(item: image, message: Text(message), preview: SharePreview("My Trainy Passport", image: image)) { label }
                .buttonStyle(.glassProminent)
                .tint(Color.trainYellow)
                .accessibilityLabel("Share passport")
        } else {
            ShareLink(item: message) { label }
                .buttonStyle(.glassProminent)
                .tint(Color.trainYellow)
                .accessibilityLabel("Share passport")
        }
    }

    private func export() {
        guard let card else { exported = nil; return }
        guard holo else { exported = card; return }
        let view = Image(uiImage: card)
            .resizable()
            .frame(width: card.size.width, height: card.size.height)
            .overlay(HoloSheen(tilt: .zero, scale: 1))
        let renderer = ImageRenderer(content: view)
        renderer.scale = card.scale
        exported = renderer.uiImage ?? card
    }

    private func updateMotion() {
        if holo && !reduceMotion { motion.start() } else { motion.stop() }
    }

    private func save() {
        guard let image = exported else { return }
        Task {
            let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
            guard status == .authorized || status == .limited else {
                photosDenied = true
                return
            }
            do {
                try await PHPhotoLibrary.shared().performChanges {
                    PHAssetChangeRequest.creationRequestForAsset(from: image)
                }
                flash($saved)
            } catch {
                saveFailed = true
            }
        }
    }

    private func copy() {
        guard let image = exported else { return }
        UIPasteboard.general.image = image
        flash($copied)
    }

    /// Shows a confirmation on the button for a moment.
    private func flash(_ flag: Binding<Bool>) {
        withAnimation(.snappy) { flag.wrappedValue = true }
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            withAnimation(.snappy) { flag.wrappedValue = false }
        }
    }
}

/// A soft rainbow sheen for the passport card. `tilt` runs from -1 to 1 on
/// each axis and moves the colours; `scale` is how much smaller than the
/// rendered card it is drawn, so it stays on the card and off its black frame.
struct HoloSheen: View {
    let tilt: CGSize
    let scale: CGFloat

    private static let colors: [Color] = [
        Color(hex: 0xFF9AD5), Color(hex: 0x7FE7FF), Color(hex: 0xC6FF7A), Color(hex: 0xFFD66B),
        Color(hex: 0xFF9AD5), Color(hex: 0x7FE7FF),
    ]

    var body: some View {
        let shift = 0.6 * tilt.width, lift = 0.4 * tilt.height
        LinearGradient(
            colors: Self.colors,
            startPoint: UnitPoint(x: -0.3 + shift, y: lift),
            endPoint: UnitPoint(x: 1.3 + shift, y: 1 - lift)
        )
        .opacity(0.35)
        .blendMode(.screen)
        // The card sits 12 points inside the rendered picture, with 24-point corners.
        .mask(RoundedRectangle(cornerRadius: 24 * scale, style: .continuous).padding(12 * scale))
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The phone's tilt, for the holo finish. Updates run only while started.
@Observable @MainActor
final class HoloMotion {
    /// -1...1 on each axis; zero with the phone held upright and level.
    private(set) var tilt = CGSize.zero
    let available: Bool
    @ObservationIgnored private let manager = CMMotionManager()

    init() {
        available = manager.isDeviceMotionAvailable
        manager.deviceMotionUpdateInterval = 1.0 / 30
    }

    func start() {
        guard available, !manager.isDeviceMotionActive else { return }
        manager.startDeviceMotionUpdates(to: .main) { [weak self] data, _ in
            guard let self, let gravity = data?.gravity else { return }
            // Held in the hand the phone leans back, so gravity.y sits near -0.6.
            let x = max(-1, min(1, gravity.x * 1.6))
            let y = max(-1, min(1, (gravity.y + 0.6) * 1.6))
            MainActor.assumeIsolated { self.tilt = CGSize(width: x, height: y) }
        }
    }

    func stop() {
        guard manager.isDeviceMotionActive else { return }
        manager.stopDeviceMotionUpdates()
        tilt = .zero
    }
}

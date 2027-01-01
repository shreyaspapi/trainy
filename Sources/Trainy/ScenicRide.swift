import SwiftUI
import TrainyCore

struct RideButton: View {
    var title = "Valley Express"
    var speed: Double?
    @State private var presented = false

    var body: some View {
        Button { presented = true } label: {
            Label("Ride in 3D", systemImage: "cube.fill")
                .font(.subheadline.bold())
                .foregroundStyle(Color.onYellow)
                .padding(.horizontal, 16)
                .frame(height: 44)
                .background(Color.trainYellow, in: Capsule())
        }
        .buttonStyle(.plain)
        .fullScreenCover(isPresented: $presented) { ScenicRide(title: title, speed: speed) }
    }
}

private struct ScenicRide: View {
    let title: String
    let speed: Double?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var paused = false
    @State private var night = false
    @State private var camera: RideCamera = .lead
    @State private var failed = false
    @State private var playing = false
    @State private var game = TicketRun()
    @AppStorage("ticketRunBest") private var best = 0

    private var stopped: Bool { paused || phase != .active }
    private var velocity: Double { max(0, min(speed ?? 80, 200)) }

    var body: some View {
        ZStack {
            if failed {
                ContentUnavailableView("3D view unavailable", systemImage: "cube",
                                       description: Text("Close this view and try again."))
            } else {
                RideRenderer(angle: camera, night: night, paused: stopped || (playing && reduceMotion),
                             speed: Float(velocity / 3.6), onFailure: { failed = true })
                    .ignoresSafeArea()
                LinearGradient(colors: [.black.opacity(0.52), .clear, .clear, .black.opacity(0.68)],
                               startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea().allowsHitTesting(false)
                if playing { tickets }
            }
            VStack(spacing: 12) {
                HStack(spacing: 12) {
                    GlassIconButton(systemImage: "xmark", label: String(localized: "Close ride")) { dismiss() }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.headline).lineLimit(1)
                        Text("Illustrated ride · \(Format.speed(kmh: velocity))").font(.caption.weight(.medium))
                    }.shadow(radius: 3)
                    Spacer(minLength: 0)
                    GlassIconButton(systemImage: night ? "sun.max.fill" : "moon.stars.fill", label: night ? String(localized: "Day") : String(localized: "Night")) {
                        night.toggle()
                    }
                }
                if playing && !game.finished { scoreboard }
                Spacer()
                if !failed { controls }
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
        }
        .preferredColorScheme(.dark)
        .onAppear { paused = reduceMotion }
        .onChange(of: reduceMotion) { _, value in if value { paused = true } }
        .task(id: playing && !stopped && !game.finished) {
            guard playing && !stopped && !game.finished else { return }
            var last = ContinuousClock.now
            while !Task.isCancelled && !game.finished {
                do { try await Task.sleep(for: .milliseconds(50)) } catch { return }
                let now = ContinuousClock.now
                let delta = (now - last).components
                game.advance(Double(delta.seconds) + Double(delta.attoseconds) / 1e18)
                last = now
                if game.finished { best = max(best, game.score) }
            }
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: game.collected)
    }

    private var controls: some View {
        VStack(spacing: 12) {
            if !playing {
                HStack(spacing: 6) {
                    Button { startGame() } label: {
                        Label("Ticket Run", systemImage: "ticket.fill").font(.headline)
                    }.buttonStyle(.glassProminent).tint(.trainYellow).foregroundStyle(Color.onYellow)
                    Spacer()
                    pause
                }
                Picker("Camera", selection: $camera) {
                    ForEach(RideCamera.allCases, id: \.self) { angle in Text(angle.title).tag(angle) }
                }
                .pickerStyle(.segmented)
            } else if game.finished {
                Text("\(game.collected) of \(TicketRun.rounds) tickets").font(.title2.bold())
                Text("\(game.score) points · Best \(best)").monospacedDigit()
                HStack {
                    Button("Back to ride") { playing = false; paused = reduceMotion }
                    Button("Play again", action: startGame).buttonStyle(.glassProminent)
                }.buttonStyle(.glass)
            } else {
                HStack {
                    Button("End game") { playing = false; paused = reduceMotion }.buttonStyle(.glass)
                    Spacer()
                    Text(stopped ? String(localized: "Paused") : String(localized: "\(game.secondsLeft)s")).font(.headline.monospacedDigit())
                    pause
                }
            }
        }
        .padding(14)
        .glassEffect(.regular.tint(.black.opacity(0.45)), in: .rect(cornerRadius: 26))
    }

    private var pause: some View {
        GlassIconButton(systemImage: paused ? "play.fill" : "pause.fill", label: paused ? String(localized: "Play") : String(localized: "Pause")) {
            paused.toggle()
        }
    }

    private var scoreboard: some View {
        HStack {
            Label("\(game.score)", systemImage: "ticket.fill").foregroundStyle(Color.trainYellow)
            Spacer()
            Text(game.streak > 1 ? String(localized: "\(game.streak) in a row") : String(localized: "Tap the gold tickets"))
            Spacer()
            Text("Best \(best)")
        }
        .font(.subheadline.bold().monospacedDigit())
        .padding(12).background(.black.opacity(0.68), in: Capsule())
    }

    private func startGame() {
        game = TicketRun()
        playing = true
        paused = false
        camera = .lead
    }

    @ViewBuilder private var tickets: some View {
        if !game.finished && !stopped {
            GeometryReader { geo in
                let progress = game.elapsed / TicketRun.interval - Double(game.round)
                let x = 0.2 + 0.15 * Double(game.round * 3 % 5)
                let y = 0.38 + 0.08 * Double(game.round * 7 % 4)
                let drift = reduceMotion ? 0 : (progress - 0.5) * 0.17
                Button { game.catchTicket() } label: {
                    Image(systemName: game.caught ? "checkmark.circle.fill" : "ticket.fill")
                        .font(.system(size: 30, weight: .bold))
                        .foregroundStyle(Color.onYellow)
                        .rotationEffect(.degrees(game.caught ? 0 : -22))
                        .frame(width: 62, height: 62)
                        .background(LinearGradient(colors: [.white, .trainYellow, .orange],
                                                  startPoint: .topLeading, endPoint: .bottomTrailing), in: Circle())
                        .overlay(Circle().stroke(.white, lineWidth: 2))
                        .shadow(color: .orange, radius: 10)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(game.caught ? "Collected" : "Collect ticket" as LocalizedStringKey)
                .disabled(game.caught)
                .position(x: geo.size.width * (x - drift), y: geo.size.height * y)
            }
        }
    }
}

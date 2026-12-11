import SwiftUI
import TrainyCore
import WeatherKit

/// Map controls › Weather: rain and storms along the route, part of Trainy Pro.
struct WeatherLayerSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @AppStorage("weatherLayer") private var layerRaw = WeatherLayer.none.rawValue
    @State private var showPro = false
    @State private var legalURL: URL?
    /// The train the layer follows, for its name and any storm warning.
    let trip: Trip?

    private var layer: WeatherLayer { WeatherLayer(rawValue: layerRaw) ?? .none }
    private var center: WeatherMapCenter { .shared }

    var body: some View {
        SheetScaffold(title: "Weather on the Map", subtitle: "See rain along your route. It refreshes on its own and works on every map style.") {
            if !store.isProMember {
                ProBanner(text: "Rain along your route, and a warning when a storm may slow your train") { showPro = true }
            }

            if let warning = RouteWeather.warning(center.spots, now: Date()), layer != .none {
                Card {
                    Label("Storm on the way", systemImage: "cloud.bolt.rain.fill").font(.headline).foregroundStyle(Color.orange)
                    Text(warning).font(.subheadline).foregroundStyle(Color.secondary)
                }
            }

            ForEach(WeatherLayer.allCases) { option in
                Button { choose(option) } label: { row(option) }
                    .buttonStyle(.plain)
            }

            if let trip, layer != .none {
                SettingsFootnote("Showing \(trip.number) \(trip.name), \(trip.fromCode) to \(trip.toCode). Open another train to see its route.")
            } else if trip == nil {
                SettingsFootnote("Add a train to My Trains to see the weather along its route.")
            }

            if let legalURL {
                Link(destination: legalURL) {
                    Label("Weather data from Apple Weather", systemImage: "apple.logo")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }
        }
        .task {
            if legalURL == nil { legalURL = try? await WeatherService.shared.attribution.legalPageURL }
        }
        .fullScreenCoverOnPhone(isPresented: $showPro) { TrainyProView() }
    }

    private func choose(_ option: WeatherLayer) {
        if option != .none && !store.isProMember {
            showPro = true
            return
        }
        withAnimation(.snappy) { layerRaw = option.rawValue }
    }

    private func row(_ option: WeatherLayer) -> some View {
        let selected = layer == option && (option == .none || store.isProMember)
        return HStack(spacing: 14) {
            thumbnail(option)
            VStack(alignment: .leading, spacing: 3) {
                Text(option.title).font(.headline)
                if !option.detail.isEmpty {
                    Text(option.detail).font(.subheadline).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 8)
            if option != .none && !store.isProMember {
                Image(systemName: "lock.fill").foregroundStyle(Color.secondary)
            } else {
                Image(systemName: selected ? "checkmark.circle.fill" : "circle.fill")
                    .font(.title2)
                    .foregroundStyle(selected ? Color.accentBlue : Color.white.opacity(0.18))
            }
        }
        .padding(14)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func thumbnail(_ option: WeatherLayer) -> some View {
        let symbol: String
        let colors: [Color]
        switch option {
        case .now:
            symbol = "cloud.rain.fill"
            colors = [Color(hex: 0x2E7D5B), Color(hex: 0x1F4E8C)]
        case .forecast:
            symbol = "cloud.sun.rain.fill"
            colors = [Color(hex: 0x2E7D5B), Color(hex: 0xC9A227)]
        case .none:
            symbol = "map.fill"
            colors = [Color(hex: 0x3A4A3A), Color(hex: 0x2A3A2A)]
        }
        return Image(systemName: symbol)
            .font(.system(size: 24, weight: .semibold))
            .symbolRenderingMode(.multicolor)
            .foregroundStyle(Color.white)
            .frame(width: 64, height: 64)
            .background(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

/// A weather reading on the map: a soft circle coloured by how hard it rains,
/// with a small label of the conditions.
struct WeatherSpotLabel: View {
    let spot: WeatherSpot

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: spot.stormy ? "cloud.bolt.rain.fill" : spot.symbol)
                .symbolRenderingMode(.multicolor)
                .font(.system(size: 13, weight: .semibold))
            Text(JourneyWeather.degrees(spot.celsius)).font(.caption.weight(.semibold))
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 7)
        .padding(.vertical, 4)
        .background(spot.stormy ? Color.orange.opacity(0.9) : Color.black.opacity(0.55), in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(spot.name): \(JourneyWeather.degrees(spot.celsius))\(spot.stormy ? ", storm likely" : spot.level > 0 ? ", rain" : "")")
    }

    static func fill(_ spot: WeatherSpot) -> Color {
        switch spot.level {
        case 3: return Color(hex: 0xB04CFF)
        case 2: return Color(hex: 0x2F6BFF)
        case 1: return Color(hex: 0x4FC3F7)
        default: return Color.clear
        }
    }
}

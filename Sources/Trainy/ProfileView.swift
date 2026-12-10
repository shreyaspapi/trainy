import SwiftUI
import TrainyCore

/// Opened from the avatar: your name, where the data comes from, and housekeeping.
struct ProfileView: View {
    @Environment(AppStore.self) private var store
    @State private var confirmReset = false
    @State private var showPro = false
    @FocusState private var editing: Bool

    private var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }

    var body: some View {
        @Bindable var store = store
        SheetScaffold(title: "Profile") {
            HStack(spacing: 14) {
                Avatar(initials: store.initials, color: Color(hex: 0xE2B340), size: 64)
                VStack(alignment: .leading, spacing: 2) {
                    TextField("Your name", text: $store.userName)
                        .font(.title2.bold())
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .focused($editing)
                        .submitLabel(.done)
                    Text("Friends see this name when you share a trip.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }

            Button { showPro = true } label: {
                HStack(spacing: 14) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(Color.onYellow)
                        .frame(width: 40, height: 40)
                        .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Trainy Pro").font(.headline)
                        Text("Platform alerts, delay forecasts and more").font(.footnote).foregroundStyle(Color.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.subheadline.weight(.semibold)).foregroundStyle(Color.secondary)
                }
                .padding(14)
                .background(Color.trainYellow.opacity(0.1), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.trainYellow.opacity(0.35), lineWidth: 1))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            SectionLabel(text: "Train data")
            Card(spacing: 12) {
                statusRow
                Divider()
                Toggle(isOn: $store.useSampleData) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Use sample data")
                        Text("Shows the built-in demo trains without any server.")
                            .font(.footnote)
                            .foregroundStyle(Color.secondary)
                    }
                }
                .tint(Color.green)
                .onChange(of: store.useSampleData) { _, _ in
                    Task { await store.refresh() }
                }
                if !store.useSampleData {
                    Divider()
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Server address").font(.subheadline).foregroundStyle(Color.secondary)
                        TextField("http://192.168.0.10:8787", text: $store.serverAddress)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.body.monospaced())
                            .focused($editing)
                            .submitLabel(.go)
                            .onSubmit { Task { await store.refresh() } }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        Text("The Trainy server runs on your computer (see backend/README.md). The phone must be on the same Wi-Fi.")
                            .font(.footnote)
                            .foregroundStyle(Color.secondary)
                    }
                    Button {
                        editing = false
                        Task { await store.refresh() }
                    } label: {
                        HStack {
                            if store.isLoading { ProgressView() }
                            Text(store.isLoading ? "Checking…" : "Check connection").font(.headline)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(store.isLoading)
                }
            }

            SectionLabel(text: "On this phone")
            Card(spacing: 12) {
                row("Trains followed", "\(store.trips.count)")
                Divider()
                row("Friends followed", "\(store.friends.count)")
                Divider()
                row("Past trips", "\(store.pastTrips.count)")
                Divider()
                Button(role: .destructive) { confirmReset = true } label: {
                    Text("Erase my trains, friends and history")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.red)
            }

            Text("Trainy \(version) · Times are Indian Standard Time.")
                .font(.footnote)
                .foregroundStyle(Color.secondary)
        }
        .scrollDismissesKeyboard(.interactively)
        .fullScreenCover(isPresented: $showPro) { TrainyProView() }
        .confirmationDialog("Erase everything saved on this phone?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Erase", role: .destructive) { store.resetData() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your followed trains, friends, alerts and past trips are removed. This cannot be undone.")
        }
    }

    private var statusRow: some View {
        let info = statusInfo
        return HStack(alignment: .top, spacing: 12) {
            Image(systemName: info.symbol)
                .font(.title2)
                .foregroundStyle(info.color)
                .frame(width: 30)
            VStack(alignment: .leading, spacing: 1) {
                Text(info.title).font(.headline)
                Text(info.detail).font(.footnote).foregroundStyle(Color.secondary)
            }
        }
    }

    private var statusInfo: (symbol: String, color: Color, title: String, detail: String) {
        if store.useSampleData {
            return ("sparkles", Color.trainYellow, "Sample data", "Everything on screen is built-in demo data.")
        }
        switch store.status {
        case .notChecked, .checking:
            return ("arrow.triangle.2.circlepath", Color.secondary, "Checking the server…", store.serverAddress)
        case .online(let provider, let used, let limit):
            var detail = provider == "sample"
                ? "The server is answering with its own sample data (no rail API key set)."
                : "Live data from \(provider.capitalized)."
            if let used, let limit, provider != "sample" {
                detail += " \(used) of \(limit) requests used this month."
            }
            return ("checkmark.circle.fill", Color.green, "Connected", detail)
        case .offline(let message):
            return ("wifi.exclamationmark", Color.orange, "Not connected", "\(message) Showing \(store.usingSample ? "sample data" : "the last data loaded") meanwhile.")
        }
    }

    private func row(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label)
            Spacer()
            Text(value).foregroundStyle(Color.secondary)
        }
    }
}

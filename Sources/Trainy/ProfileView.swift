import SwiftUI
import TrainyCore

/// Opened from the avatar: your name, where the data comes from, and housekeeping.
struct ProfileView: View {
    @Environment(AppStore.self) private var store
    @State private var confirmReset = false
    @State private var showSettings = false
    @FocusState private var editing: Bool

    private var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }

    var body: some View {
        @Bindable var store = store
        SheetScaffold(title: String(localized: "Profile")) {
            HStack(spacing: 14) {
                Avatar(initials: store.initials, color: Color(hex: 0xE2B340), size: 64)
                VStack(alignment: .leading, spacing: 6) {
                    TextField("Add your name", text: $store.userName)
                        .font(.headline)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .textContentType(.givenName)
                        .focused($editing)
                        .submitLabel(.done)
                        .trainyField()
                    Text("Friends see this name when you share a trip.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }

            // The same Settings as Friends › ⋯, so every avatar reaches it.
            Button { showSettings = true } label: {
                SettingsRowLabel(symbol: "gearshape", title: String(localized: "Settings"))
                    .padding(.horizontal, 14)
                    .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            }
            .buttonStyle(.plain)

            AccountCard()

            Card(spacing: 12) {
                Text("Train data").font(.headline)
                statusRow
                if store.isOffline {
                    Button {
                        Task { await store.refresh() }
                    } label: {
                        HStack {
                            if store.isLoading { ProgressView() }
                            Text(store.isLoading ? String(localized: "Trying…") : String(localized: "Try again")).font(.headline)
                        }
                        .primaryLabel()
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(store.isLoading)
                }
            }

            SectionLabel(text: String(localized: "On this phone"))
            Card(spacing: 12) {
                row(String(localized: "Trains followed"), "\(store.trips.count)")
                Divider()
                row(String(localized: "Friends followed"), "\(store.friends.count)")
                Divider()
                row(String(localized: "Past trips"), "\(store.pastTrips.count)")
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
        .sheet(isPresented: $showSettings) { SettingsView() }
        .confirmationDialog("Erase everything saved on this phone?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Erase", role: .destructive) { store.resetData() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(store.isSignedIn
                ? String(localized: "Your followed trains, friends, alerts and past trips are removed from this phone and from your backup. This cannot be undone.")
                : String(localized: "Your followed trains, friends, alerts and past trips are removed. This cannot be undone."))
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
        switch store.status {
        case .notChecked, .checking:
            return ("arrow.triangle.2.circlepath", Color.secondary, String(localized: "Connecting…"), String(localized: "Getting the latest from Indian Railways."))
        case .online:
            return ("checkmark.circle.fill", Color.green, String(localized: "Live"), String(localized: "Running status, platforms and PNRs update automatically."))
        case .offline(let message):
            return ("wifi.exclamationmark", Color.orange, String(localized: "Offline"), String(localized: "\(message) Showing the last update meanwhile."))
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

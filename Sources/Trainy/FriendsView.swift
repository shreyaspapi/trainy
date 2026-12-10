import MapKit
import SwiftUI
import TrainyCore

struct FriendsView: View {
    @Environment(AppStore.self) private var store
    @State private var showAdd = false
    @State private var showProfile = false
    @State private var showShare = false
    /// The friend the map is zoomed to; tapping the same row again zooms back
    /// out. Owned by `RootView`, which also draws the map.
    @Binding var focusedID: String?

    private var friends: [FriendTrip] { store.friends }
    private var focused: FriendTrip? { friends.first { $0.id == focusedID } }

    var body: some View {
        PanelScaffold {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 10) {
                    Text("Friends").font(.largeTitle.bold())
                    Spacer()
                    GlassIconButton(systemImage: "square.and.arrow.up", label: "Share my trains") { showShare = true }
                    Button { showProfile = true } label: {
                        Avatar(initials: store.initials, color: Color(hex: 0xE2B340), size: 40)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Profile and settings")
                }
                .padding(.bottom, 4)

                chips

                if store.usingSample { SampleBanner { showProfile = true } }

                if friends.isEmpty {
                    EmptyState(
                        systemImage: "person.2.fill",
                        title: "No one is travelling yet",
                        message: "Tap Add Friend and enter the code a friend sent you, or share your own trains with the button at the top.",
                        actionTitle: "Add Friend"
                    ) { showAdd = true }
                } else {
                    section("Travelling now", friends.filter(\.travelling))
                    section("Not travelling", friends.filter { !$0.travelling })
                }
            }
        }
        .sensoryFeedback(.selection, trigger: focusedID)
        .sheet(isPresented: $showAdd) { AddFriendView() }
        .sheet(isPresented: $showProfile) { ProfileView() }
        .sheet(isPresented: $showShare) {
            ShareChooserView { showShare = false; showAdd = true }
        }
    }

    /// Everyone, one chip per friend, and Add Friend. A friend chip zooms the
    /// map to their train, like tapping their row.
    private var chips: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip(selected: focused == nil) {
                    Text("Everyone").font(.subheadline.weight(.semibold))
                } action: {
                    focusedID = nil
                }
                ForEach(friends) { friend in
                    chip(selected: focused?.id == friend.id) {
                        HStack(spacing: 6) {
                            Avatar(initials: String(friend.initials.prefix(1)), color: Color(hex: friend.colorHex), size: 24)
                            Text(friend.name.split(separator: " ").first.map(String.init) ?? friend.name)
                                .font(.subheadline.weight(focused?.id == friend.id ? .semibold : .regular))
                        }
                    } action: {
                        focusedID = focused?.id == friend.id ? nil : friend.id
                    }
                }
                chip(selected: false) {
                    HStack(spacing: 6) {
                        Image(systemName: "plus")
                            .font(.caption.weight(.bold))
                            .frame(width: 24, height: 24)
                            .background(Color.white.opacity(0.2), in: Circle())
                        Text("Add Friend").font(.subheadline)
                    }
                } action: {
                    showAdd = true
                }
            }
            .padding(.vertical, 2)
        }
        .scrollIndicators(.hidden)
        .padding(.bottom, 6)
    }

    private func chip<Label: View>(selected: Bool, @ViewBuilder label: () -> Label, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            label()
                .foregroundStyle(selected ? Color.primary : Color.secondary)
                .padding(.leading, 10)
                .padding(.trailing, 14)
                .frame(height: 38)
                .background(selected ? Color.white.opacity(0.14) : Color.clear, in: Capsule())
                .overlay(Capsule().stroke(Color.white.opacity(selected ? 0.18 : 0), lineWidth: 1))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder private func section(_ title: String, _ list: [FriendTrip]) -> some View {
        if !list.isEmpty {
            SectionLabel(text: title).padding(.top, 8)
            ForEach(list) { friend in
                Button {
                    withAnimation(.snappy) { focusedID = focused?.id == friend.id ? nil : friend.id }
                } label: {
                    FriendRow(friend: friend, selected: focused?.id == friend.id)
                }
                .buttonStyle(.plain)
                .contextMenu {
                    Button(role: .destructive) {
                        if focusedID == friend.id { focusedID = nil }
                        withAnimation(.snappy) { store.removeFriend(id: friend.id) }
                    } label: {
                        Label("Stop following", systemImage: "person.badge.minus")
                    }
                }
                if friend.id != list.last?.id {
                    Divider().padding(.leading, 76)
                }
            }
        }
    }
}

struct FriendRow: View {
    let friend: FriendTrip
    var selected = false

    private var accent: Color { friend.kind == .warn || friend.kind == .bad ? Color.orange : Color.green }

    var body: some View {
        HStack(spacing: 14) {
            Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 48, ring: selected)
                .frame(width: 62)
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(friend.name).font(.headline).lineLimit(1)
                    Spacer()
                    Text(friend.status).font(.subheadline.weight(.semibold)).foregroundStyle(friend.kind.color).lineLimit(1)
                }
                HStack(spacing: 5) {
                    Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                    Text(friend.train).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
                }
                HStack(spacing: 14) {
                    EndpointLabel(departing: true, code: friend.fromCode, time: friend.dep, color: accent)
                    EndpointLabel(departing: false, code: friend.toCode, time: friend.arr, color: accent)
                }
            }
        }
        .padding(.vertical, 12)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(selected ? "Shows all friends on the map" : "Shows this friend's train on the map")
    }
}

/// Follow a friend's trip by typing the 6-character code they shared.
struct AddFriendView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var message: String?
    @State private var working = false
    @FocusState private var focused: Bool

    private var cleaned: String { code.trimmingCharacters(in: .whitespaces).uppercased() }

    var body: some View {
        SheetScaffold(title: "Add Friend") {
            Card {
                Text("Enter a share code").font(.headline)
                Text("Your friend opens their train in Trainy, taps the share button and sends you a 6-character code.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                TextField("ABC123", text: $code)
                    .font(.system(size: 30, weight: .bold, design: .monospaced))
                    .multilineTextAlignment(.center)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .focused($focused)
                    .submitLabel(.done)
                    .onSubmit { Task { await add() } }
                    .padding(.vertical, 10)
                    .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .onChange(of: code) { _, value in
                        if value.count > 6 { code = String(value.prefix(6)) }
                        message = nil
                    }
                Button {
                    Task { await add() }
                } label: {
                    HStack {
                        if working { ProgressView() }
                        Text(working ? "Finding trip…" : "Follow trip").font(.headline)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.glassProminent)
                .disabled(working || cleaned.count != 6)
                if let message {
                    Text(message).font(.footnote).foregroundStyle(Color.orange)
                }
            }

            if !store.canShare {
                Card {
                    Label("Needs the Trainy server", systemImage: "wifi.exclamationmark").font(.headline)
                    Text("The friends on this tab are samples. Real share codes work once the app is connected to the Trainy server (Profile → Server).")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            }
        }
        .task {
            // Asking for the keyboard while the sheet is still sliding up is
            // ignored, so wait until it has settled.
            try? await Task.sleep(for: .milliseconds(450))
            focused = true
        }
    }

    private func add() async {
        guard cleaned.count == 6 else { return }
        working = true
        defer { working = false }
        do {
            _ = try await store.addFriend(code: cleaned)
            dismiss()
        } catch {
            message = AppStore.describe(error)
        }
    }
}

/// "Choose How to Share": send your own trains to a friend, or follow a
/// friend's train with the code they sent.
struct ShareChooserView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// Opens the screen for entering a friend's code.
    let onEnterCode: () -> Void

    @State private var choosing = false
    @State private var picked: Set<String> = []
    @State private var codes: [(trip: Trip, code: String)] = []
    @State private var working = false
    @State private var message: String?

    private var shareable: [Trip] { store.trips.filter { !$0.hasArrived } }

    var body: some View {
        VStack(spacing: 16) {
            HStack {
                if choosing {
                    GlassIconButton(systemImage: "chevron.left", label: "Back") {
                        withAnimation(.snappy) { choosing = false }
                    }
                }
                Spacer()
                GlassIconButton(systemImage: "xmark", label: "Close") { dismiss() }
            }
            if choosing { chooser } else { intro }
        }
        .padding(20)
        .presentationDetents(choosing ? [.large] : [.medium])
        .presentationCornerRadius(40)
        .animation(.snappy, value: choosing)
    }

    private var intro: some View {
        VStack(spacing: 14) {
            HStack(spacing: -14) {
                bubble("person.2.fill", Color(hex: 0x5AC8FA))
                bubble("square.and.arrow.up", Color(hex: 0xFF9F0A)).zIndex(1).scaleEffect(1.15)
                bubble("tram.fill", Color(hex: 0x34C759))
            }
            .accessibilityHidden(true)
            Text("Choose How to Share").font(.title2.bold())
            Text("Send a code for the trains you pick, or enter the code a friend sent you to see their train on your map.")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .multilineTextAlignment(.center)
            Button {
                withAnimation(.snappy) { choosing = true }
            } label: {
                Label("Choose Trains to Share", systemImage: "checkmark.circle")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glassProminent)
            Button {
                dismiss()
                onEnterCode()
            } label: {
                Label("Enter a Friend's Code", systemImage: "person.badge.plus")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glass)
            Spacer(minLength: 0)
        }
    }

    private func bubble(_ symbol: String, _ color: Color) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 24, weight: .semibold))
            .foregroundStyle(Color.white)
            .frame(width: 62, height: 62)
            .background(color.gradient, in: Circle())
            .overlay(Circle().stroke(Color.black.opacity(0.25), lineWidth: 2))
    }

    @ViewBuilder private var chooser: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Choose Trains").font(.largeTitle.bold())
            if !store.canShare {
                InlineMessage(text: "Sharing needs the Trainy server. Connect to it under Profile, then come back here.")
            } else if shareable.isEmpty {
                InlineMessage(text: "You have no upcoming trains to share. Add one first.")
            } else if !codes.isEmpty {
                sent
            } else {
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(shareable) { trip in
                            Button {
                                if picked.contains(trip.id) { picked.remove(trip.id) } else { picked.insert(trip.id) }
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: picked.contains(trip.id) ? "checkmark.circle.fill" : "circle")
                                        .font(.title3)
                                        .foregroundStyle(picked.contains(trip.id) ? Color.accentBlue : Color.secondary)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text("\(trip.fromCity) to \(trip.toCity)").font(.headline).lineLimit(1)
                                        Text("\(trip.number) \(trip.name) · \(trip.date)").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                                    }
                                    Spacer()
                                }
                                .padding(.vertical, 10)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(picked.contains(trip.id) ? .isSelected : [])
                            Divider()
                        }
                    }
                }
                if let message {
                    Text(message).font(.footnote).foregroundStyle(Color.orange)
                }
                Button {
                    Task { await createCodes() }
                } label: {
                    HStack {
                        if working { ProgressView() }
                        Text(working ? "Creating codes…" : picked.count > 1 ? "Share \(picked.count) Trains" : "Share Train").font(.headline)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }
                .buttonStyle(.glassProminent)
                .disabled(picked.isEmpty || working)
            }
            Spacer(minLength: 0)
        }
    }

    private var sent: some View {
        let text = "Follow my trains on Trainy:\n" + codes.map { "\($0.trip.number) \($0.trip.fromCity) → \($0.trip.toCity), \($0.trip.date): code \($0.code)" }.joined(separator: "\n")
        return VStack(alignment: .leading, spacing: 12) {
            ForEach(codes, id: \.code) { item in
                HStack {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(item.trip.fromCity) to \(item.trip.toCity)").font(.headline).lineLimit(1)
                        Text(item.trip.number).font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    Spacer()
                    Text(item.code).font(.system(size: 24, weight: .bold, design: .monospaced)).kerning(3).textSelection(.enabled)
                }
                .padding(14)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            ShareLink(item: text) {
                Label("Send to a Friend", systemImage: "paperplane.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glassProminent)
        }
    }

    private func createCodes() async {
        working = true
        message = nil
        defer { working = false }
        var made: [(trip: Trip, code: String)] = []
        for trip in shareable where picked.contains(trip.id) {
            do {
                made.append((trip, try await store.shareCode(for: trip)))
            } catch {
                message = AppStore.describe(error)
                return
            }
        }
        withAnimation(.snappy) { codes = made }
    }
}

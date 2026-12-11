import SwiftUI
import TrainyCore

// The pages under Automations, Extensions, Customise and Manage in Settings.
// Help Centre and More are in SettingsHelpPages.swift.

// MARK: - Calendar Sync

struct CalendarSyncPage: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @State private var working = false

    private var sync: CalendarSync { .shared }

    var body: some View {
        SettingsPageScaffold(
            title: "Calendar Sync",
            intro: "Adds each upcoming train in My Trains to your calendar, with the PNR and coach when Trainy knows them."
        ) {
            Card(spacing: 12) {
                Toggle(isOn: Binding(get: { sync.isOn }, set: switchTo)) {
                    Text("Add my trains to Calendar")
                }
                .disabled(working)
                if sync.isOn {
                    Divider()
                    HStack {
                        Text("Trains added")
                        Spacer()
                        Text("\(sync.addedCount)").foregroundStyle(Color.secondary)
                    }
                }
            }
            .tint(Color.green)

            if let problem = sync.problem {
                Label(problem, systemImage: "exclamationmark.circle.fill")
                    .font(.footnote)
                    .foregroundStyle(Color.orange)
            }

            if sync.isDenied || (sync.isOn && !sync.canWrite) {
                Card {
                    Text("Calendar access is off").font(.headline)
                    Text("Allow Trainy to add events in Settings > Apps > Trainy > Calendars.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                    Button("Open Settings") { openAppSettings(openURL) }
                        .buttonStyle(.glass)
                }
            }

            SettingsFootnote("Times are the timetable times when a train is added. Trainy can't move an event later if the train runs late, so check Trainy on the day.")
            SettingsFootnote("Trainy can only add events. It can't see anything in your calendar. Events already added stay if you turn this off; delete them in Calendar.")
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { sync.refreshAccess() }
        }
    }

    private func switchTo(_ on: Bool) {
        guard on else {
            sync.turnOff()
            return
        }
        working = true
        Task {
            await sync.turnOn(store)
            working = false
        }
    }
}

// MARK: - Add from a Ticket

struct TicketImportPage: View {
    @Environment(AppStore.self) private var store
    @State private var text = ""
    @State private var results: [String: Outcome] = [:]
    @FocusState private var editing: Bool

    private enum Outcome {
        case working
        case done(title: String, note: String)
        case failed(String)
    }

    private var pnrs: [String] { TicketText.pnrs(in: text) }

    private var waiting: [String] {
        pnrs.filter { pnr in
            switch results[pnr] {
            case .none, .failed: return true
            default: return false
            }
        }
    }

    var body: some View {
        SettingsPageScaffold(
            title: "Add from a Ticket",
            intro: "Paste the SMS or e-ticket email from IRCTC. Trainy finds the PNRs in it and adds each train."
        ) {
            HStack {
                PasteButton(payloadType: String.self) { strings in
                    text = strings.joined(separator: "\n")
                }
                .buttonBorderShape(.capsule)
                Spacer()
                if !text.isEmpty {
                    Button("Clear") {
                        text = ""
                        results = [:]
                    }
                    .font(.subheadline.weight(.semibold))
                }
            }

            TextField("Or paste or type the ticket here", text: $text, axis: .vertical)
                .lineLimit(4...10)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .focused($editing)
                .padding(14)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

            if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, pnrs.isEmpty {
                SettingsFootnote("No 10-digit PNR found in this text.")
            }

            if !pnrs.isEmpty {
                SectionLabel(text: pnrs.count == 1 ? "PNR found" : "\(pnrs.count) PNRs found")
                Card(padding: 0, spacing: 0) {
                    ForEach(pnrs, id: \.self) { pnr in
                        row(pnr)
                        if pnr != pnrs.last { Divider().padding(.leading, 16) }
                    }
                }
                if waiting.count > 1 {
                    Button {
                        editing = false
                        for pnr in waiting { add(pnr) }
                    } label: {
                        Text("Add all \(waiting.count)")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.glassProminent)
                }
            }

            SettingsFootnote("Journeys that are already over go to your Passport. Trainy reads only what you paste here.")
        }
    }

    private func row(_ pnr: String) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(Format.pnr(pnr)).font(.headline.monospacedDigit())
                switch results[pnr] {
                case .done(let title, let note):
                    Text("\(title) · \(note)").font(.footnote).foregroundStyle(Color.secondary)
                case .failed(let message):
                    Text(message).font(.footnote).foregroundStyle(Color.orange)
                case .working:
                    Text("Looking it up…").font(.footnote).foregroundStyle(Color.secondary)
                case .none:
                    EmptyView()
                }
            }
            Spacer(minLength: 8)
            switch results[pnr] {
            case .working:
                ProgressView()
            case .done:
                Image(systemName: "checkmark.circle.fill").font(.title3).foregroundStyle(Color.green)
            case .none, .failed:
                Button("Add") {
                    editing = false
                    add(pnr)
                }
                .buttonStyle(.glass)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    /// Looks the booking up and adds it, as Add Train does.
    private func add(_ pnr: String) {
        results[pnr] = .working
        Task {
            do {
                let pending = try await store.find(pnr: pnr)
                let title = "\(pending.trip.number) \(pending.trip.name)"
                if store.isFollowing(pending) {
                    results[pnr] = .done(title: title, note: "Already in My Trains")
                } else if store.pastTrips.contains(where: { $0.id == pending.trip.id }) {
                    results[pnr] = .done(title: title, note: "Already in your Passport")
                } else {
                    let passport = store.goesToPassport(pending)
                    store.add(pending)
                    results[pnr] = .done(title: title, note: passport ? "Added to your Passport" : "Added to My Trains")
                }
            } catch {
                results[pnr] = .failed(AppStore.describe(error))
            }
        }
    }
}

// MARK: - Live Activities

struct LiveActivitiesPage: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @State private var enabled = true

    private var live: LiveActivityCenter { .shared }

    var body: some View {
        SettingsPageScaffold(
            title: "Live Activities",
            intro: "Your train on the Lock Screen and in the Dynamic Island: the next stop, your platform and how late it runs, without opening Trainy."
        ) {
            LockScreenCardPreview()

            if !enabled {
                Card {
                    Text("Live Activities are off for Trainy").font(.headline)
                    Text("Turn them on in Settings > Apps > Trainy > Live Activities.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                    Button("Open Settings") { openAppSettings(openURL) }
                        .buttonStyle(.glass)
                }
            }

            Card(spacing: 12) {
                Toggle("Go live by itself a few hours before my train leaves", isOn: Binding(
                    get: { live.autoStart },
                    set: {
                        live.autoStart = $0
                        // A train leaving within the next few hours goes live now, not at the next refresh.
                        live.storeChanged(store)
                    }
                ))
            }
            .tint(Color.green)

            SettingsFootnote("Trainy starts the Live Activity about 3 hours before departure, and its server keeps it current while the app is closed. You can also start one from a train's page with Live on Lock Screen.")
            SettingsFootnote("Live Activities are part of Trainy Pro.")
        }
        .task { enabled = live.isEnabled }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { enabled = live.isEnabled }
        }
    }
}

// MARK: - Widgets

struct LockScreenWidgetsPage: View {
    var body: some View {
        SettingsPageScaffold(
            title: "Lock Screen Widgets",
            intro: "On the Lock Screen, Trainy shows your train as a Live Activity: the next stop, your platform and when you arrive."
        ) {
            LockScreenCardPreview()
            NumberedSteps(steps: [
                "Follow a train in My Trains.",
                "Open it and tap Live on Lock Screen, or let it go live by itself about 3 hours before departure.",
                "Lock your iPhone. The card sits under the clock, and in the Dynamic Island while you use other apps.",
            ])
            NavigationLink(value: SettingsRoute.liveActivities) {
                SettingsRowLabel(symbol: "platter.filled.bottom.iphone", title: "Live Activity settings")
                    .padding(.horizontal, 16)
                    .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
            .buttonStyle(.plain)
            SettingsFootnote("Trainy has no small Lock Screen widget yet. Live Activities are part of Trainy Pro.")
        }
    }
}

struct HomeScreenWidgetsPage: View {
    var body: some View {
        SettingsPageScaffold(
            title: "Home Screen Widgets",
            intro: "Your train on its way, or the next one you take, at a glance."
        ) {
            HStack(alignment: .top, spacing: 14) {
                WidgetPreview(medium: false)
                    .frame(width: 150, height: 150)
                WidgetPreview(medium: true)
                    .frame(height: 150)
            }
            NumberedSteps(steps: [
                "Touch and hold an empty part of your Home Screen until the apps jiggle.",
                "Tap Edit at the top, then Add Widget.",
                "Search for Trainy and choose Next train.",
                "Pick the small or medium size, then tap Add Widget.",
            ])
            SettingsFootnote("The widget shows the train in My Trains that is on its way now, or else the next one to leave. It moves on by itself when your train leaves and arrives.")
        }
    }
}

/// Short how-to steps with a number in a circle.
struct NumberedSteps: View {
    let steps: [String]

    var body: some View {
        Card(spacing: 14) {
            ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                HStack(alignment: .top, spacing: 12) {
                    Text("\(index + 1)")
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(Color.onYellow)
                        .frame(width: 26, height: 26)
                        .background(Color.trainYellow, in: Circle())
                    Text(step)
                        .font(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 3)
                }
            }
        }
    }
}

/// A made-up train for the previews, drawn with the user's units.
private enum PreviewTrain {
    static let number = "12951"
    static let name = "Mumbai Rajdhani"
    static let platform = "4"
    static let progress = 0.46
    static var day: Date { IST.date(isoDay: "2026-12-09") ?? Date() }
    static var nextStop: String { "Ratlam Jn \(IST.time(day.addingTimeInterval((24 * 60 + 27) * 60)))" }
    static var arrival: String { "NDLS \(IST.time(day.addingTimeInterval((32 * 60 + 32) * 60)))" }
}

/// What the Lock Screen Live Activity looks like.
struct LockScreenCardPreview: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                PreviewTramBadge(size: 24)
                Text("\(PreviewTrain.number) \(PreviewTrain.name)").font(.subheadline.weight(.semibold)).lineLimit(1)
                Spacer(minLength: 6)
                Text("On time").font(.subheadline.weight(.semibold)).foregroundStyle(Color.green)
            }
            HStack(alignment: .bottom) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Next stop").font(.footnote).foregroundStyle(Color.white.opacity(0.65))
                    Text(PreviewTrain.nextStop).font(.title3.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
                }
                Spacer(minLength: 8)
                PreviewPlatform(size: 26)
            }
            ProgressBar(value: PreviewTrain.progress, color: Color.trainYellow)
            HStack {
                Text("MMCT")
                Spacer()
                Text("Arrives \(PreviewTrain.arrival)")
            }
            .font(.caption.weight(.semibold).monospacedDigit())
            .foregroundStyle(Color.white.opacity(0.65))
        }
        .padding(16)
        .background(Color.previewNavy, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Example: 12951 Mumbai Rajdhani on time, next stop Ratlam Junction, platform 4.")
    }
}

/// What the Next train widget looks like, small or medium.
struct WidgetPreview: View {
    let medium: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: medium ? 6 : 4) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        PreviewTramBadge(size: 20)
                        Text(PreviewTrain.number).font(.caption.weight(.bold).monospacedDigit())
                    }
                    Text(PreviewTrain.name).font(.subheadline.weight(.semibold)).lineLimit(medium ? 1 : 2)
                    if medium { Text("On time").font(.caption.weight(.semibold)).foregroundStyle(Color.green) }
                }
                Spacer(minLength: 4)
                if medium { PreviewPlatform(size: 22) }
            }
            Spacer(minLength: 0)
            if !medium {
                Text("MMCT to NDLS").font(.caption2.weight(.semibold)).foregroundStyle(Color.white.opacity(0.65))
                Text("On time").font(.caption2.weight(.semibold)).foregroundStyle(Color.green)
            } else {
                Text("Next stop").font(.caption2).foregroundStyle(Color.white.opacity(0.65))
            }
            Text(PreviewTrain.nextStop).font(.caption.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
            ProgressBar(value: PreviewTrain.progress, color: Color.trainYellow)
                .scaleEffect(y: 0.7)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(
            LinearGradient(colors: [Color.previewNavy, Color(hex: 0x070B18)], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(medium ? "Example of the medium widget" : "Example of the small widget")
    }
}

private struct PreviewTramBadge: View {
    let size: CGFloat

    var body: some View {
        Image(systemName: "tram.fill")
            .font(.system(size: size * 0.5, weight: .bold))
            .foregroundStyle(Color.onYellow)
            .frame(width: size, height: size)
            .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: size * 0.24, style: .continuous))
    }
}

private struct PreviewPlatform: View {
    let size: CGFloat

    var body: some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text("PLATFORM").font(.system(size: 8, weight: .semibold)).foregroundStyle(Color.white.opacity(0.65))
            Text(PreviewTrain.platform).font(.system(size: size, weight: .bold).monospacedDigit()).foregroundStyle(Color.trainYellow)
        }
    }
}

private extension Color {
    /// The widgets' night navy.
    static let previewNavy = Color(hex: 0x0B1530)
}

// MARK: - Units and Time

struct UnitsPage: View {
    @Environment(AppStore.self) private var store

    private var settings: UnitsSettings { .shared }
    /// 17:00 IST, to show what each choice looks like.
    private var sample: Date { (IST.date(isoDay: "2026-12-09") ?? Date()).addingTimeInterval(17 * 3600) }

    var body: some View {
        let units = settings.units
        SettingsPageScaffold(
            title: "Units and Time",
            intro: "How Trainy shows times and distances. Times are always Indian Standard Time, the time at the station."
        ) {
            SectionLabel(text: "Time")
            Card(padding: 0, spacing: 0) {
                choice(ClockStyle.twentyFour.title, example: IST.time(sample, clock: .twentyFour), selected: units.clock == .twentyFour) {
                    var new = units
                    new.clock = .twentyFour
                    settings.update(new, store: store)
                }
                Divider().padding(.leading, 16)
                choice(ClockStyle.twelve.title, example: IST.time(sample, clock: .twelve), selected: units.clock == .twelve) {
                    var new = units
                    new.clock = .twelve
                    settings.update(new, store: store)
                }
            }

            SectionLabel(text: "Distance")
            Card(padding: 0, spacing: 0) {
                choice(DistanceUnit.km.title, example: Format.distance(km: 1386, unit: .km), selected: units.distance == .km) {
                    var new = units
                    new.distance = .km
                    settings.update(new, store: store)
                }
                Divider().padding(.leading, 16)
                choice(DistanceUnit.miles.title, example: Format.distance(km: 1386, unit: .miles), selected: units.distance == .miles) {
                    var new = units
                    new.distance = .miles
                    settings.update(new, store: store)
                }
            }

            SettingsFootnote("Used across Trainy, the Home Screen widget and the Lock Screen.")
        }
        .sensoryFeedback(.selection, trigger: units)
    }

    private func choice(_ title: String, example: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(title)
                Spacer()
                Text(example).foregroundStyle(Color.secondary).monospacedDigit()
                Image(systemName: "checkmark")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.accentBlue)
                    .opacity(selected ? 1 : 0)
                    .frame(width: 24)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

// MARK: - Import Past Trips

struct ImportPastTripsPage: View {
    @State private var adding: Mode?

    private enum Mode: String, Identifiable {
        case pnr, train
        var id: String { rawValue }
    }

    var body: some View {
        SettingsPageScaffold(
            title: "Import Past Trips",
            intro: "Add journeys you took before you had Trainy. They go straight to your Passport, with the distance and the line on the map."
        ) {
            Card(padding: 0, spacing: 0) {
                option(symbol: "ticket", title: "Add by PNR", detail: "Brings the class and berth along, while the railway can still look the booking up.") {
                    adding = .pnr
                }
                Divider().padding(.leading, SettingsRowLabel.textInset + 16)
                option(symbol: "number", title: "Add by train number and date", detail: "For any journey. Pick the day the train left its first station.") {
                    adding = .train
                }
            }
            SettingsFootnote("When a journey is already over, the button says Add to Passport instead of Add to My Trains.")
        }
        .sheet(item: $adding) { mode in
            SheetScaffold(title: "Add a Past Trip") {
                AddTrainContent(byPNR: mode == .pnr)
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }

    private func option(symbol: String, title: String, detail: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .medium))
                    .frame(width: 30)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.body)
                    Text(detail).font(.footnote).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Account Data

struct AccountDataPage: View {
    @Environment(AppStore.self) private var store
    @State private var confirmReset = false
    @State private var exportFile: URL?
    @State private var exportFailed = false

    var body: some View {
        SettingsPageScaffold(
            title: "Account Data",
            intro: "What Trainy keeps for you on this iPhone and, when you sign in, in your backup."
        ) {
            Card(spacing: 12) {
                count("Trains followed", store.trips.count)
                Divider()
                count("Friends", store.friends.count)
                Divider()
                count("Past trips", store.pastTrips.count)
            }

            SectionLabel(text: "Account")
            AccountCard()

            SectionLabel(text: "Your data")
            Card(spacing: 12) {
                if let exportFile {
                    ShareLink(item: exportFile) {
                        Label("Export my data", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(Color.accentBlue)
                } else if exportFailed {
                    Text("Your data couldn't be prepared for export.").foregroundStyle(Color.orange)
                } else {
                    ProgressView()
                }
                SettingsFootnote("A JSON file with your trains, past trips, friends' names and settings. It never includes your sign-in or sharing keys.")
                Divider()
                Button(role: .destructive) { confirmReset = true } label: {
                    Text("Erase my trains, friends and history")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.red)
            }
        }
        // Prepared ahead, as ShareLink needs the file; again when the lists change.
        .task(id: "\(store.trips.count)-\(store.pastTrips.count)-\(store.friends.count)-\(store.userName)") {
            do {
                exportFile = try DataExport.write(store)
                exportFailed = false
            } catch {
                exportFile = nil
                exportFailed = true
            }
        }
        .confirmationDialog("Erase everything saved on this phone?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Erase", role: .destructive) { store.resetData() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(store.isSignedIn
                ? "Your followed trains, friends, alerts and past trips are removed from this phone and from your backup. This cannot be undone."
                : "Your followed trains, friends, alerts and past trips are removed. This cannot be undone.")
        }
    }

    private func count(_ label: String, _ value: Int) -> some View {
        HStack {
            Text(label)
            Spacer()
            Text("\(value)").foregroundStyle(Color.secondary)
        }
    }
}

/// Opens Trainy's page in the Settings app.
@MainActor
func openAppSettings(_ openURL: OpenURLAction) {
    if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
}

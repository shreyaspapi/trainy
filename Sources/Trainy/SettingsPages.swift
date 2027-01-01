import SwiftUI
import TrainyCore
import TrainyShared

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
            title: String(localized: "Calendar Sync"),
            intro: String(localized: "Adds each upcoming train in My Trains to your calendar, with the PNR and coach when Trainy knows them.")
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

            SettingsFootnote(String(localized: "Times are the timetable times when a train is added. Trainy can't move an event later if the train runs late, so check Trainy on the day."))
            SettingsFootnote(String(localized: "Trainy can only add events. It can't see anything in your calendar. Events already added stay if you turn this off; delete them in Calendar."))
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
            title: String(localized: "Add from a Ticket"),
            intro: String(localized: "Paste the SMS or e-ticket email from IRCTC. Trainy finds the PNRs in it and adds each train.")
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
                SettingsFootnote(String(localized: "No 10-digit PNR found in this text."))
            }

            if !pnrs.isEmpty {
                SectionLabel(text: pnrs.count == 1 ? String(localized: "PNR found") : String(localized: "\(pnrs.count) PNRs found"))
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
                            .primaryLabel()
                    }
                    .buttonStyle(.glassProminent)
                }
            }

            SettingsFootnote(String(localized: "Journeys that are already over go to your Passport. Trainy reads only what you paste here."))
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
                    results[pnr] = .done(title: title, note: String(localized: "Already in My Trains"))
                } else if store.pastTrips.contains(where: { $0.id == pending.trip.id }) {
                    results[pnr] = .done(title: title, note: String(localized: "Already in your Passport"))
                } else {
                    let passport = store.goesToPassport(pending)
                    store.add(pending)
                    results[pnr] = .done(title: title, note: passport ? String(localized: "Added to your Passport") : String(localized: "Added to My Trains"))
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
            title: String(localized: "Live Activities"),
            intro: String(localized: "Your train on the Lock Screen and in the Dynamic Island: the next stop, your platform and how late it runs, without opening Trainy.")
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

            SettingsFootnote(String(localized: "Trainy starts the Live Activity about 3 hours before departure, and its server keeps it current while the app is closed. You can also start one from a train's page with Live on Lock Screen."))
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
            title: String(localized: "Lock Screen Widgets"),
            intro: String(localized: "How long until your train gets in, and your platform, under the clock.")
        ) {
            LockScreenAccessoryPreview()
            NumberedSteps(steps: [
                String(localized: "Touch and hold the Lock Screen, then tap Customise and choose Lock Screen."),
                String(localized: "Tap the space under the clock, then find Trainy."),
                String(localized: "Add Arrival for the countdown ring or the platform line, and Platform for just your platform."),
            ])
            SettingsFootnote(String(localized: "Arrival can also sit next to the date: \"NDLS 08:32 on time\"."))

            SectionLabel(text: String(localized: "Live Activity")).padding(.top, 8)
            LockScreenCardPreview()
            NavigationLink(value: SettingsRoute.liveActivities) {
                SettingsRowLabel(symbol: "platter.filled.bottom.iphone", title: String(localized: "Live Activity settings"))
                    .padding(.horizontal, 16)
                    .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
            .buttonStyle(.plain)
            SettingsFootnote(String(localized: "The widgets show the train in My Trains that is on its way, or the next one to leave."))
        }
    }
}

struct HomeScreenWidgetsPage: View {
    var body: some View {
        SettingsPageScaffold(
            title: String(localized: "Home Screen Widgets"),
            intro: String(localized: "Your train on its way, or the next one you take, at a glance.")
        ) {
            HStack(alignment: .top, spacing: 14) {
                WidgetPreview(size: .small)
                WidgetPreview(size: .smallNext)
            }
            WidgetPreview(size: .medium)
            WidgetPreview(size: .large)
            NumberedSteps(steps: [
                String(localized: "Touch and hold an empty part of your Home Screen until the apps jiggle."),
                String(localized: "Tap Edit at the top, then Add Widget."),
                String(localized: "Search for Trainy and choose Next train, or My Trains for the large one."),
                String(localized: "Pick a size, then tap Add Widget."),
            ])
            SettingsFootnote(String(localized: "Next train shows the train in My Trains that is on its way now, or else the next one to leave. My Trains adds the ones after it. Both move on by themselves when your train leaves and arrives."))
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

/// What the Lock Screen Live Activity looks like, drawn with the widget's own views.
struct LockScreenCardPreview: View {
    var body: some View {
        let train = WidgetSample.running()
        WidgetJourneyCard(lines: train.lines(at: Date()), codeSize: 34, spacing: 9)
            .padding(16)
            .background(TrainyPalette.navy, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Example: 12951 Mumbai Rajdhani on time, next stop Ratlam Junction, platform 3.")
    }
}

/// The Lock Screen widgets on a wallpaper-like strip: the arrival ring, the
/// rectangle and the platform.
struct LockScreenAccessoryPreview: View {
    var body: some View {
        let lines = WidgetSample.running().lines(at: Date())
        HStack(spacing: 14) {
            ZStack {
                Circle().fill(Color.white.opacity(0.14))
                Circle()
                    .trim(from: 0, to: lines.progress)
                    .stroke(Color.white, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .padding(5)
                VStack(spacing: -1) {
                    Text(lines.countdown.split(separator: " ").first.map(String.init) ?? lines.countdown)
                        .font(.system(size: 15, weight: .bold).monospacedDigit())
                    Text(lines.info.toCode).font(.system(size: 9, weight: .semibold))
                }
            }
            .frame(width: 58, height: 58)
            VStack(alignment: .leading, spacing: 0) {
                Text("\(lines.info.trainNumber) · \(lines.status)").font(.caption.weight(.semibold)).opacity(0.8)
                Text("\(lines.info.toName) \(IST.time(lines.state.destinationDate))").font(.headline)
                Text(lines.platformLine).font(.caption).opacity(0.7)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            VStack(spacing: -2) {
                Text("PF").font(.system(size: 10, weight: .semibold))
                Text(lines.platform ?? "–").font(.system(size: 24, weight: .bold))
            }
            .frame(width: 58, height: 58)
            .background(Color.white.opacity(0.14), in: Circle())
        }
        .foregroundStyle(Color.white)
        .padding(16)
        .background(
            LinearGradient(colors: [Color(hex: 0x3A3FD0), Color(hex: 0x1B1F6B)], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 24, style: .continuous)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Example: a ring counting down to New Delhi, the arrival time with platform 3, and a round platform widget.")
    }
}

/// What the Home Screen widgets look like, drawn with the widget's own views.
struct WidgetPreview: View {
    enum Size { case small, smallNext, medium, large }

    let size: Size

    var body: some View {
        let now = Date()
        let live = WidgetSample.running(now: now)
        let next = WidgetSample.upcoming(now: now)
        Group {
            switch size {
            case .small:
                SmallLiveWidgetView(lines: live.lines(at: now))
            case .smallNext:
                SmallNextTripWidgetView(train: next, now: now)
            case .medium:
                WidgetJourneyCard(lines: live.lines(at: now), codeSize: 30, spacing: 7)
            case .large:
                MyTrainsWidgetView(current: live, later: [next], count: 2, updated: now, now: now)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .frame(height: height)
        .background(
            LinearGradient(colors: [TrainyPalette.navy, TrainyPalette.deepNavy], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private var height: CGFloat? {
        switch size {
        case .small, .smallNext: return 160
        case .medium: return nil
        case .large: return nil
        }
    }

    private var label: String {
        switch size {
        case .small: return String(localized: "Example of the small widget while a train is on its way")
        case .smallNext: return String(localized: "Example of the small widget before the next train")
        case .medium: return String(localized: "Example of the medium widget")
        case .large: return String(localized: "Example of the large My Trains widget")
        }
    }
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
            title: String(localized: "Units and Time"),
            intro: String(localized: "How Trainy shows times and distances. Times are always Indian Standard Time, the time at the station.")
        ) {
            SectionLabel(text: String(localized: "Time"))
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

            SectionLabel(text: String(localized: "Distance"))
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

            SettingsFootnote(String(localized: "Used across Trainy, the Home Screen widget and the Lock Screen."))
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
            title: String(localized: "Import Past Trips"),
            intro: String(localized: "Add journeys you took before you had Trainy. They go straight to your Passport, with the distance and the line on the map.")
        ) {
            Card(padding: 0, spacing: 0) {
                option(symbol: "ticket", title: String(localized: "Add by PNR"), detail: String(localized: "Brings the class and berth along, while the railway can still look the booking up.")) {
                    adding = .pnr
                }
                Divider().padding(.leading, SettingsRowLabel.textInset + 16)
                option(symbol: "number", title: String(localized: "Add by train number and date"), detail: String(localized: "For any journey. Pick the day the train left its first station.")) {
                    adding = .train
                }
            }
            SettingsFootnote(String(localized: "When a journey is already over, the button says Add to Passport instead of Add to My Trains."))
        }
        .sheet(item: $adding) { mode in
            SheetScaffold(title: String(localized: "Add a Past Trip")) {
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
            title: String(localized: "Account Data"),
            intro: String(localized: "What Trainy keeps for you on this iPhone and, when you sign in, in your backup.")
        ) {
            Card(spacing: 12) {
                count(String(localized: "Trains followed"), store.trips.count)
                Divider()
                count(String(localized: "Friends"), store.friends.count)
                Divider()
                count(String(localized: "Past trips"), store.pastTrips.count)
            }

            SectionLabel(text: String(localized: "Account"))
            AccountCard()

            SectionLabel(text: String(localized: "Your data"))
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
                SettingsFootnote(String(localized: "A JSON file with your trains, past trips, friends' names and settings. It never includes your sign-in or sharing keys."))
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
                ? String(localized: "Your followed trains, friends, alerts and past trips are removed from this phone and from your backup. This cannot be undone.")
                : String(localized: "Your followed trains, friends, alerts and past trips are removed. This cannot be undone."))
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

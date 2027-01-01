import SwiftUI
import TrainyCore

// The Help Centre pages and About in Settings.

// MARK: - FAQ

struct FAQPage: View {
    @State private var open: Set<Int> = []

    private struct Entry {
        let question: String
        let answer: String
    }

    private let entries: [Entry] = [
        Entry(
            question: String(localized: "Where does Trainy get its train data?"),
            answer: String(localized: "From Indian Railways' running information, which Trainy reads through data providers that collect it from the railway's systems. Trainy's server checks it often and sends it to your phone. Trainy is not an official Indian Railways app.")
        ),
        Entry(
            question: String(localized: "How accurate are the delays?"),
            answer: String(localized: "As accurate as the railway's reports. A train reports at stations, so between two stations Trainy estimates where it is. A delay can jump when a new report comes in.")
        ),
        Entry(
            question: String(localized: "Why is my platform missing or different?"),
            answer: String(localized: "Stations announce platforms, often only a short while before the train comes in, and they can change. Trainy shows a platform once the railway publishes it. When it differs from the station's announcement, go by the station.")
        ),
        Entry(
            question: String(localized: "How do friends and share codes work?"),
            answer: String(localized: "Sign in with Apple and you get a 6-letter share code. Enter a friend's code and you become friends both ways: each of you sees the other's upcoming trains. Remove a friend at any time and your trains and Passport are hidden from them. Friends are free.")
        ),
        Entry(
            question: String(localized: "What does Trainy keep about me?"),
            answer: String(localized: "Your first name, the trains you follow, your friends and your past trips. They stay on this iPhone, and if you sign in with Apple they're backed up so you get them back on a new phone. Trainy gets no email from Apple, and your location never leaves your iPhone. You can export or erase everything in Account Data.")
        ),
        Entry(
            question: String(localized: "Why isn't my train on the Lock Screen?"),
            answer: String(localized: "Check that Live Activities are on for Trainy in the Settings app. Trainy starts one by itself about 3 hours before departure, or straight away from the train's page with Live on Lock Screen.")
        ),
        Entry(
            question: String(localized: "What is the Passport?"),
            answer: String(localized: "Every journey you finish is kept in your Passport: the distance, time on trains, stations and states, and a map of the lines you've travelled. Add older journeys from Import Past Trips.")
        ),
        Entry(
            question: String(localized: "Does Trainy work without internet?"),
            answer: String(localized: "It shows the last update it loaded and says how old it is. Once you're back online it catches up by itself.")
        ),
    ]

    var body: some View {
        SettingsPageScaffold(title: String(localized: "FAQ"), intro: String(localized: "How Trainy works, in short.")) {
            Card(padding: 0, spacing: 0) {
                ForEach(entries.indices, id: \.self) { index in
                    row(index)
                    if index != entries.count - 1 { Divider().padding(.leading, 16) }
                }
            }
            SettingsFootnote(String(localized: "Something else? Write to us from Contact Us."))
        }
    }

    private func row(_ index: Int) -> some View {
        let expanded = open.contains(index)
        return VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.snappy(duration: 0.25)) {
                    if expanded { open.remove(index) } else { open.insert(index) }
                }
            } label: {
                HStack(alignment: .top, spacing: 10) {
                    Text(entries[index].question)
                        .font(.body.weight(.semibold))
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.down")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.secondary)
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                        .padding(.top, 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            if expanded {
                Text(entries[index].answer)
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(.opacity)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
    }
}

// MARK: - Contact Us

struct ContactPage: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        SettingsPageScaffold(
            title: String(localized: "Contact Us"),
            intro: String(localized: "A question, an idea, or a train that looks wrong? Write or call Shreyas, who builds Trainy.")
        ) {
            Card(padding: 0, spacing: 0) {
                contact(symbol: "envelope", label: String(localized: "Email"), value: TrainyLinks.email, url: TrainyLinks.emailURL)
                Divider().padding(.leading, SettingsRowLabel.textInset + 16)
                contact(symbol: "message", label: "WhatsApp", value: TrainyLinks.phone, url: TrainyLinks.whatsAppURL)
                Divider().padding(.leading, SettingsRowLabel.textInset + 16)
                contact(symbol: "phone", label: String(localized: "Call"), value: TrainyLinks.phone, url: TrainyLinks.callURL)
            }
            SettingsFootnote(String(localized: "Include the train number and date when something looks wrong."))

            CoffeeCard()
                .padding(.top, 10)
        }
    }

    private func contact(symbol: String, label: String, value: String, url: URL) -> some View {
        Button { openURL(url) } label: {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .medium))
                    .frame(width: 30)
                VStack(alignment: .leading, spacing: 1) {
                    Text(label).font(.footnote).foregroundStyle(Color.secondary)
                    Text(value).font(.body).foregroundStyle(Color.accentBlue)
                }
                Spacer(minLength: 8)
                Image(systemName: "arrow.up.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(label) \(value)")
    }
}

/// "Enjoying Trainy?" with the Buy Me a Coffee button.
struct CoffeeCard: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: "cup.and.saucer.fill")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(Color.coffee)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Enjoying Trainy?").font(.headline)
                    Text("Trainy is built by one person. A coffee keeps the trains running.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Button { openURL(TrainyLinks.coffee) } label: {
                Text("Buy Me a Coffee")
                    .font(.headline)
                    .foregroundStyle(Color.black)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(Color.coffee, in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.coffee.opacity(0.1), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.coffee.opacity(0.3), lineWidth: 1))
    }
}

// MARK: - What's New

/// The release notes, newest first: the What's New page lists them all, and
/// the sheet after an update shows the ones the user hasn't seen.
enum WhatsNew {
    struct Item: Identifiable {
        let symbol: String
        let title: String
        let detail: String
        var id: String { title }
    }

    struct Release: Identifiable {
        let version: String
        let items: [Item]
        var id: String { version }
    }

    /// A getter, so the text follows the app's language.
    static var releases: [Release] {
        [
            Release(version: "1.1.6", items: [
                Item(symbol: "sparkles", title: String(localized: "What's new after each update"), detail: String(localized: "After an update, Trainy shows what changed the first time you open it.")),
                Item(symbol: "cup.and.saucer.fill", title: String(localized: "Buy Me a Coffee"), detail: String(localized: "Trainy is free with no ads. If it helps your journeys, you can buy me a coffee from Settings.")),
            ]),
            Release(version: "1.1.5", items: [
                Item(symbol: "globe", title: String(localized: "Trainy in your language"), detail: String(localized: "Use Trainy in Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Kannada, Malayalam, Punjabi, Odia, Assamese or Urdu. Alerts come in your language too.")),
                Item(symbol: "tram.fill", title: String(localized: "A clearer train page"), detail: String(localized: "A coloured band shows how your train is doing, late times are in orange, and platform and coach show as yellow chips.")),
                Item(symbol: "doc.on.clipboard", title: String(localized: "Copy and paste your PNR"), detail: String(localized: "Copy a saved PNR in one tap, or paste a copied PNR to add your booking.")),
                Item(symbol: "lock.iphone", title: String(localized: "New Lock Screen card"), detail: String(localized: "Big station codes, the delay at each end, and a progress line while you travel.")),
                Item(symbol: "map.fill", title: String(localized: "Top routes and states"), detail: String(localized: "Your Passport now shows the routes you take most and the states and UTs you have visited.")),
                Item(symbol: "square.and.arrow.up", title: String(localized: "Share your Passport"), detail: String(localized: "Preview your card, add a holo finish, then save, copy or share it.")),
            ]),
            Release(version: "1.1.4", items: [
                Item(symbol: "ticket.fill", title: String(localized: "PNR on a train you follow"), detail: String(localized: "Adding your PNR to a train already in My Trains now saves your booking, coach and seat.")),
            ]),
            Release(version: "1.1.3", items: [
                Item(symbol: "gift.fill", title: String(localized: "Free for everyone"), detail: String(localized: "Every feature, including platform and coach alerts, is now free. No purchases, no ads.")),
                Item(symbol: "map.fill", title: String(localized: "Stations and running trains"), detail: String(localized: "Explore every station on the map, see which ones are running late, and find trains moving right now.")),
                Item(symbol: "cube.fill", title: String(localized: "Ride in 3D"), detail: String(localized: "Take a running train for a ride through a miniature 3D landscape, and collect tickets on the way.")),
                Item(symbol: "view.3d", title: String(localized: "3D trains on the map"), detail: String(localized: "Trains point the way they are heading. Tap 3D to see yours as a model on the tilted map.")),
                Item(symbol: "circle.grid.3x3.fill", title: String(localized: "Calmer station map"), detail: String(localized: "Zoomed out, stations show as soft dots that stay in place as you move the map.")),
            ]),
            Release(version: "1.1.2", items: [
                Item(symbol: "rectangle.on.rectangle", title: String(localized: "New widgets and Live Activity"), detail: String(localized: "Redesigned, with your platform, coach and next stop easier to read.")),
                Item(symbol: "person.2.fill", title: String(localized: "Friends tab"), detail: String(localized: "Your friends' trains in one place, with alerts you choose for each friend.")),
                Item(symbol: "trophy.fill", title: String(localized: "Passport leaderboard"), detail: String(localized: "See how your travel compares with your friends', and share your Passport.")),
                Item(symbol: "person.crop.circle.badge.checkmark", title: String(localized: "Manage Friends"), detail: String(localized: "See each friend's Passport, change their alerts or remove them.")),
                Item(symbol: "hand.draw.fill", title: String(localized: "Swipe to remove"), detail: String(localized: "Swipe a train left to remove it from My Trains.")),
                Item(symbol: "building.columns.fill", title: String(localized: "All stations"), detail: String(localized: "The Stations panel lists every station. Tap one to see its live board.")),
                Item(symbol: "link", title: String(localized: "Data by RailRadar"), detail: String(localized: "Each train links to RailRadar, where its running data comes from.")),
                Item(symbol: "gearshape.fill", title: String(localized: "Settings from your profile"), detail: String(localized: "Open Settings from your profile as well as from Friends.")),
                Item(symbol: "eye.slash.fill", title: String(localized: "Removing a friend hides your trains"), detail: String(localized: "A friend you remove no longer sees your trains or your Passport.")),
                Item(symbol: "magnifyingglass", title: String(localized: "Better train search"), detail: String(localized: "Adding a train finds the run on its way now, or the next one, and PNR lookups match the exact day.")),
                Item(symbol: "wrench.and.screwdriver.fill", title: String(localized: "Fixes"), detail: String(localized: "Alarms and alerts are kept while trains load, and bigger text fits better.")),
            ]),
        ]
    }

    /// The release these notes are for. The sheet only shows when it matches
    /// the installed app, so a build without new notes never shows old ones.
    static var latest: String { releases[0].version }

    /// Releases newer than `seen`. With nothing seen (an update from before
    /// the sheet existed), the two newest.
    static func unseen(after seen: String) -> [Release] {
        guard !seen.isEmpty else { return Array(releases.prefix(2)) }
        return Array(releases.filter { isNewer($0.version, than: seen) }.prefix(3))
    }

    /// `1.1.10` is newer than `1.1.9`.
    static func isNewer(_ version: String, than other: String) -> Bool {
        let a = version.split(separator: ".").map { Int($0) ?? 0 }
        let b = other.split(separator: ".").map { Int($0) ?? 0 }
        for index in 0..<max(a.count, b.count) {
            let x = index < a.count ? a[index] : 0, y = index < b.count ? b[index] : 0
            if x != y { return x > y }
        }
        return false
    }
}

/// One release's items, with the yellow symbols.
struct WhatsNewItems: View {
    let items: [WhatsNew.Item]

    var body: some View {
        Card(spacing: 16) {
            ForEach(items) { item in
                HStack(alignment: .top, spacing: 14) {
                    Image(systemName: item.symbol)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(Color.trainYellow)
                        .frame(width: 28)
                        .padding(.top, 2)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.title).font(.headline)
                        Text(item.detail)
                            .font(.subheadline)
                            .foregroundStyle(Color.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

struct WhatsNewPage: View {
    var body: some View {
        SettingsPageScaffold(title: String(localized: "What's New"), intro: String(localized: "Version \(WhatsNew.latest)")) {
            ForEach(Array(WhatsNew.releases.enumerated()), id: \.element.id) { index, release in
                if index > 0 { SectionLabel(text: String(localized: "Version \(release.version)")) }
                WhatsNewItems(items: release.items)
            }
        }
    }
}

/// Shown once after an update: what changed, and the coffee card.
struct WhatsNewSheet: View {
    let releases: [WhatsNew.Release]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetScaffold(title: String(localized: "What's New"), subtitle: String(localized: "Trainy \(WhatsNew.latest)")) {
            ForEach(Array(releases.enumerated()), id: \.element.id) { index, release in
                if index > 0 { SectionLabel(text: String(localized: "Also in \(release.version)")) }
                WhatsNewItems(items: release.items)
            }
            CoffeeCard().padding(.top, 4)
            Button { dismiss() } label: {
                Text("Continue")
                    .font(.headline)
                    .foregroundStyle(Color.black)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 15)
                    .background(Color.trainYellow, in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
        }
    }
}

// MARK: - About

struct AboutPage: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        SettingsPageScaffold(title: String(localized: "About")) {
            Card(spacing: 6) {
                Text("Trainy").font(.title2.bold())
                Text("Version \(AppVersion.version) (\(AppVersion.build))")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                Text("Follow Indian trains live, with your platform, your coach and your friends' journeys.")
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 6)
            }

            SectionLabel(text: String(localized: "Where the data comes from"))
            Card(spacing: 12) {
                source(
                    symbol: "tram.fill", title: String(localized: "Train running"),
                    detail: String(localized: "Indian Railways' running information, through data providers. Times are Indian Standard Time.")
                )
                Button { openURL(TrainyLinks.railRadar) } label: {
                    Text("Data by RailRadar")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.accentBlue)
                        .touchArea(vertical: 13, horizontal: 6)
                }
                .buttonStyle(.plain)
                .padding(.leading, 42)
                Divider()
                source(symbol: "cloud.sun.fill", title: String(localized: "Weather"), detail: String(localized: "Apple Weather."))
                Button { openURL(TrainyLinks.weatherAttribution) } label: {
                    Text("Weather data sources")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.accentBlue)
                        .touchArea(vertical: 13, horizontal: 6)
                }
                .buttonStyle(.plain)
                .padding(.leading, 42)
            }

            Card(padding: 0, spacing: 0) {
                link(String(localized: "Website"), TrainyLinks.website)
                Divider().padding(.leading, 16)
                link(String(localized: "Privacy Policy"), TrainyLinks.privacy)
                Divider().padding(.leading, 16)
                link(String(localized: "Support"), TrainyLinks.support)
                if let review = TrainyLinks.writeReview {
                    Divider().padding(.leading, 16)
                    link(String(localized: "Write a Review"), review)
                }
            }

            SettingsFootnote(String(localized: "Trainy is not affiliated with Indian Railways or IRCTC."))
        }
    }

    private func source(symbol: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Color.secondary)
                .frame(width: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail)
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func link(_ title: String, _ url: URL) -> some View {
        Button { openURL(url) } label: {
            HStack {
                Text(title)
                Spacer()
                Image(systemName: "arrow.up.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

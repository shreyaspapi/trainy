import AuthenticationServices
import SwiftUI
import TrainyCore

/// Apple's own button. Asks only for the first name (to fill it in if it's
/// empty); Trainy never asks for the email.
struct AppleSignInButton: View {
    @Environment(AppStore.self) private var store
    var onSignedIn: () -> Void = {}
    @State private var working = false
    @State private var failure: String?

    var body: some View {
        VStack(spacing: 8) {
            SignInWithAppleButton(.signIn) { request in
                request.requestedScopes = [.fullName]
            } onCompletion: { result in
                switch result {
                case .success(let authorization):
                    guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else { return }
                    working = true
                    failure = nil
                    Task {
                        do {
                            try await store.signIn(with: credential)
                            onSignedIn()
                        } catch {
                            failure = AppStore.describe(error)
                        }
                        working = false
                    }
                case .failure(let error):
                    if (error as? ASAuthorizationError)?.code != .canceled {
                        failure = "Sign in with Apple did not finish. Please try again."
                    }
                }
            }
            .signInWithAppleButtonStyle(.white)
            .frame(height: 52)
            .clipShape(Capsule())
            .opacity(working ? 0.4 : 1)
            .overlay { if working { ProgressView().tint(.black) } }
            .disabled(working)

            if let failure {
                Text(failure)
                    .font(.footnote)
                    .foregroundStyle(Color.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

/// The Account card on Profile.
struct AccountCard: View {
    @Environment(AppStore.self) private var store
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var working = false
    @State private var failure: String?

    var body: some View {
        Card(spacing: 12) {
            if let notice = store.accountNotice {
                Label(notice, systemImage: "exclamationmark.circle.fill")
                    .font(.footnote)
                    .foregroundStyle(Color.orange)
            }
            if store.isSignedIn {
                HStack(spacing: 12) {
                    Image(systemName: "checkmark.icloud")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(Color.green)
                        .frame(width: 44, height: 44)
                        .background(Color.green.opacity(0.16), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Signed in with Apple").font(.headline)
                        Text(syncText).font(.footnote).foregroundStyle(Color.secondary)
                    }
                }
                Divider()
                Button { confirmSignOut = true } label: {
                    Text("Sign Out")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.accentBlue)
                .disabled(working)
                Divider()
                Button(role: .destructive) { confirmDelete = true } label: {
                    Text("Delete Account")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.red)
                .disabled(working)
                if let failure {
                    Text(failure).font(.footnote).foregroundStyle(Color.red)
                }
            } else {
                Text("Account").font(.headline)
                Text("Back up your trains, friends and Passport, and get them back on a new iPhone.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                AppleSignInButton()
            }
        }
        .confirmationDialog("Sign out of Trainy?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign Out", role: .destructive) { signOut() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your trains, friends and Passport are backed up, then removed from this iPhone. Sign in again to get them back.")
        }
        .confirmationDialog("Delete your Trainy account?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete Account", role: .destructive) { delete() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your backed-up trains, friends, Passport and share code are deleted from Trainy's server, and friends stop seeing your trains. What's on this iPhone stays. This cannot be undone.")
        }
    }

    private var syncText: String {
        guard let date = store.lastSynced else { return "Backing up your trains, friends and Passport." }
        return "Backed up \(date.formatted(.relative(presentation: .named)))."
    }

    private func signOut() {
        working = true
        failure = nil
        Task {
            do {
                try await store.signOut()
            } catch {
                failure = AppStore.describe(error)
            }
            working = false
        }
    }

    private func delete() {
        working = true
        failure = nil
        Task {
            do {
                try await store.deleteAccount()
            } catch {
                failure = AppStore.describe(error)
            }
            working = false
        }
    }
}

/// Shown once, on the first launch (Figma 24 and 24b): India on the night
/// sky, a name for friends to see, and an optional Sign in with Apple.
struct WelcomeView: View {
    @Environment(AppStore.self) private var store
    @FocusState private var editing: Bool

    var body: some View {
        @Bindable var store = store
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 16) {
                    // The picture takes what the words leave, between 150 and 250 points.
                    WelcomeMap()
                        .frame(height: min(250, max(150, geo.size.height - 470)))
                        .frame(maxWidth: .infinity)
                    content
                }
                .frame(maxWidth: 500)
                .padding(.horizontal, 20)
                .padding(.bottom, 16)
                .frame(maxWidth: .infinity, minHeight: geo.size.height, alignment: .bottom)
            }
            .scrollDismissesKeyboard(.interactively)
            .scrollBounceBehavior(.basedOnSize)
        }
        .safeAreaInset(edge: .bottom) {
            Button { store.hasOnboarded = true } label: {
                Text(store.isSignedIn ? "Done" : "Continue")
                    .primaryLabel()
            }
            .buttonStyle(.glassProminent)
            .tint(Color.accentBlue)
            .frame(maxWidth: 500)
            .padding(.horizontal, 20)
            .padding(.bottom, 8)
        }
        .background(NightSky().ignoresSafeArea())
        .preferredColorScheme(.dark)
        .animation(.snappy, value: store.isSignedIn)
    }

    private var content: some View {
        @Bindable var store = store
        return VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 8) {
                Text("WELCOME ABOARD")
                    .font(.footnote.weight(.semibold))
                    .tracking(1.6)
                    .foregroundStyle(Color.trainYellow)
                Text("Welcome to Trainy")
                    .font(.largeTitle.bold())
                Text("Follow your trains live, share them with friends and keep every journey in your Passport.")
                    .font(.body)
                    .foregroundStyle(Color.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Card(spacing: 8) {
                Text("Your first name")
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
                TextField("Name", text: $store.userName)
                    .font(.body)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .textContentType(.givenName)
                    .submitLabel(.done)
                    .focused($editing)
                    .trainyField()
                Text("Friends see this when you share your trains.")
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
            }

            VStack(alignment: .leading, spacing: 12) {
                Text("Back up with Apple").font(.headline)
                if store.isSignedIn {
                    HStack(spacing: 12) {
                        Image(systemName: "checkmark.icloud")
                            .font(.system(size: 22, weight: .semibold))
                            .foregroundStyle(Color.green)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Signed in with Apple").font(.headline)
                            Text("Your trains, friends and Passport are backed up.")
                                .font(.footnote)
                                .foregroundStyle(Color.secondary)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(14)
                    .background(Color.green.opacity(0.14), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.green.opacity(0.35), lineWidth: 1))
                    .transition(.opacity.combined(with: .scale(scale: 0.97)))
                } else {
                    AppleSignInButton()
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Image(systemName: "lock.fill").font(.caption2)
                        Text("Optional. Keeps your trains, friends and Passport when you change phones. Trainy gets no email, only an ID from Apple.")
                            .font(.footnote)
                    }
                    .foregroundStyle(Color.secondary)
                }
            }
        }
    }
}

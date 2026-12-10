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
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "checkmark.icloud.fill")
                        .font(.title2)
                        .foregroundStyle(Color.green)
                        .frame(width: 30)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Signed in with Apple").font(.headline)
                        Text(syncText).font(.footnote).foregroundStyle(Color.secondary)
                    }
                }
                Divider()
                Button {
                    working = true
                    Task {
                        await store.signOut()
                        working = false
                    }
                } label: {
                    Text("Sign Out")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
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
                Text("Back up your trains, friends and Passport, and get them back on a new iPhone.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                AppleSignInButton()
            }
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

/// Shown once, on the first launch: a name for friends to see, and an
/// optional Sign in with Apple.
struct WelcomeView: View {
    @Environment(AppStore.self) private var store
    @FocusState private var editing: Bool

    var body: some View {
        @Bindable var store = store
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Image(systemName: "tram.fill")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(Color.onYellow)
                    .frame(width: 64, height: 64)
                    .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .padding(.top, 40)

                VStack(alignment: .leading, spacing: 8) {
                    Text("Welcome to Trainy")
                        .font(.largeTitle.bold())
                    Text("Follow your trains live, share them with friends and keep every journey in your Passport.")
                        .font(.body)
                        .foregroundStyle(Color.secondary)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("Your first name").font(.headline)
                    TextField("Name", text: $store.userName)
                        .font(.title3)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .textContentType(.givenName)
                        .submitLabel(.done)
                        .focused($editing)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 14)
                        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    Text("Friends see this when you share your trains.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text("Back up with Apple").font(.headline)
                    if store.isSignedIn {
                        Label("Signed in. Your trains are backed up.", systemImage: "checkmark.icloud.fill")
                            .foregroundStyle(Color.green)
                    } else {
                        AppleSignInButton { store.hasOnboarded = true }
                    }
                    Text("Optional. Keeps your trains, friends and Passport if you change phones. Trainy gets no email, only an ID from Apple.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }
            .frame(maxWidth: 500, alignment: .leading)
            .padding(.horizontal, 24)
            .padding(.bottom, 24)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            Button { store.hasOnboarded = true } label: {
                Text(store.isSignedIn ? "Done" : "Continue")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glassProminent)
            .frame(maxWidth: 500)
            .padding(.horizontal, 24)
            .padding(.bottom, 8)
        }
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
    }
}

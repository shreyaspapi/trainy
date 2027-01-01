import SwiftUI
import TrainyShared

@main
struct TrainyApp: App {
    /// Push notification token and taps; see `PushCenter`.
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    init() {
        AppLocalization.install()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

import SwiftUI

@main
struct TrainyApp: App {
    /// Push notification token and taps; see `PushCenter`.
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

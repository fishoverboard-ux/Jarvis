import SwiftUI
import SwiftData

@main
struct JarvisApp: App {
    init() {
        // Tell Siri about the grocery names it can recognise in
        // "Add <item> to Jarvis" phrases.
        JarvisShortcuts.updateAppShortcutParameters()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .modelContainer(Persistence.container)
    }
}

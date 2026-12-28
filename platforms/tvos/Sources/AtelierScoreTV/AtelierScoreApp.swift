import SwiftUI

@main
struct AtelierScoreApp: App {
    @StateObject private var storeKit = StoreKitManager()
    @StateObject private var remoteListener = LocalRemoteListener(port: 8787)

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(storeKit)
                .environmentObject(remoteListener)
                .task {
                    remoteListener.start()
                }
        }
    }
}

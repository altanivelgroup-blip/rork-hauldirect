import SwiftData
import SwiftUI

@main
struct HaulDirectApp: App {
    @State private var router = AppRouter()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(router)
                .preferredColorScheme(.dark)
                .tint(HD.gold)
        }
        .modelContainer(for: Transport.self)
    }
}

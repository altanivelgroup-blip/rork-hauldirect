import SwiftData
import SwiftUI

enum AppTab: Hashable {
    case home, transports, new, directory, profile
}

@Observable
final class AppRouter {
    var selectedTab: AppTab = .home
    /// The draft currently open in the New Transport editor.
    var editingTransport: Transport?
    var transportsFilter: TransportsFilter = .active
}

struct ContentView: View {
    @Environment(AppRouter.self) private var router
    @Environment(\.modelContext) private var modelContext

    var body: some View {
        @Bindable var router = router
        TabView(selection: tabSelection) {
            Tab("Home", systemImage: "house.fill", value: AppTab.home) {
                HomeView(startNewTransport: startNewTransport)
            }
            Tab("Transports", systemImage: "truck.box", value: AppTab.transports) {
                TransportsListView(startNewTransport: startNewTransport)
            }
            Tab("New", systemImage: "plus.circle.fill", value: AppTab.new) {
                Color.clear
            }
            Tab("Directory", systemImage: "person.2.crop.square.stack", value: AppTab.directory) {
                DirectoryView()
            }
            Tab("Profile", systemImage: "person.crop.circle", value: AppTab.profile) {
                ProfileView()
            }
        }
        .fullScreenCover(item: $router.editingTransport) { transport in
            TransportEditorView(transport: transport)
        }
    }

    /// The "New" tab is an action, not a destination: it opens the New Transport flow.
    private var tabSelection: Binding<AppTab> {
        Binding(
            get: { router.selectedTab },
            set: { newValue in
                if newValue == .new {
                    startNewTransport()
                } else {
                    router.selectedTab = newValue
                }
            }
        )
    }

    private func startNewTransport() {
        let transport = Transport(reference: TransportReference.next())
        modelContext.insert(transport)
        try? modelContext.save()
        router.editingTransport = transport
    }
}

#Preview {
    ContentView()
        .environment(AppRouter())
        .modelContainer(for: Transport.self, inMemory: true)
        .preferredColorScheme(.dark)
}

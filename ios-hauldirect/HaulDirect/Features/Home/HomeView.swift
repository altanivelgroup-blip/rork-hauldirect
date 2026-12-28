import SwiftData
import SwiftUI

struct HomeView: View {
    let startNewTransport: () -> Void

    @Environment(AppRouter.self) private var router
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Query(sort: \Transport.createdAt, order: .reverse) private var transports: [Transport]
    @AppStorage("hd.driverAvailable") private var isAvailable = false
    @State private var showNotifications = false
    @State private var path = NavigationPath()
    @AppStorage("hd.lang") private var lang: FleetLang = .device

    private var isWide: Bool { sizeClass == .regular }

    private var nextPickup: Transport? {
        transports
            .filter { $0.status == .scheduled }
            .sorted { ($0.pickupDate ?? .distantFuture) < ($1.pickupDate ?? .distantFuture) }
            .first
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(spacing: 0) {
                    hero
                    VStack(spacing: 14) {
                        tiles
                        dashboardCard
                        availabilityCard
                        nextPickupCard
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, -26)
                    .padding(.bottom, 28)
                    .readableWidth()
                }
            }
            .scrollIndicators(.hidden)
            .ignoresSafeArea(edges: .top)
            .background(HDBackground())
            .toolbar(.hidden, for: .navigationBar)
            .overlay(alignment: .topTrailing) { bellButton }
            .navigationDestination(for: Transport.self) { TransportDetailView(transport: $0) }
            .navigationDestination(for: HomeRoute.self) { route in
                switch route {
                case .qrCard: MyQRCardView()
                case .messages: MessagesPlaceholderView()
                case .dashboard: DashboardView()
                }
            }
            .sheet(isPresented: $showNotifications) { NotificationsView() }
        }
    }

    // MARK: Hero

    private var hero: some View {
        GeometryReader { geo in
            let minY = geo.frame(in: .global).minY
            ZStack(alignment: .top) {
                Image("hero_escalade_trailer")
                    .resizable()
                    .scaledToFill()
                    .frame(width: geo.size.width, height: geo.size.height + max(minY, 0))
                    .clipped()
                    .offset(y: -max(minY, 0))
                LinearGradient(
                    colors: [HD.canvas.opacity(0.55), .clear, .clear, HD.canvas.opacity(0.85), HD.canvas],
                    startPoint: .top, endPoint: .bottom
                )
                .offset(y: -max(minY, 0))
                HDWordmark(scale: isWide ? 1.25 : 0.95)
                    .padding(.top, geo.safeAreaInsets.top + 64)
                    .padding(.horizontal, 24)
            }
        }
        .frame(height: isWide ? 460 : 400)
    }

    private var bellButton: some View {
        Button {
            showNotifications = true
        } label: {
            Image(systemName: "bell")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(HD.gold)
                .frame(width: 46, height: 46)
                .background(Circle().fill(.ultraThinMaterial))
                .overlay(Circle().strokeBorder(HD.hairline, lineWidth: 1))
        }
        .buttonStyle(PressableStyle())
        .padding(.trailing, 18)
        .padding(.top, 6)
        .accessibilityLabel("Notifications")
    }

    // MARK: Tiles

    private var tiles: some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: 14), count: isWide ? 4 : 2)
        return LazyVGrid(columns: columns, spacing: 14) {
            DashboardTile(symbol: "truck.box.badge.clock", title: "New Transport", subtitle: "Start Pickup or Delivery") {
                startNewTransport()
            }
            DashboardTile(symbol: "qrcode", title: "My QR Card", subtitle: "Share My Profile") {
                path.append(HomeRoute.qrCard)
            }
            DashboardTile(symbol: "square.stack.3d.up", title: "My Transports", subtitle: "Active & Completed") {
                router.transportsFilter = .active
                router.selectedTab = .transports
            }
            DashboardTile(symbol: "bubble.left", title: "Messages", subtitle: "Customer Requests") {
                path.append(HomeRoute.messages)
            }
        }
    }

    private var dashboardCard: some View {
        Button {
            path.append(HomeRoute.dashboard)
        } label: {
            HStack(spacing: 14) {
                Image(systemName: "truck.box.fill")
                    .font(.system(size: 28))
                    .foregroundStyle(HD.goldGradient)
                VStack(alignment: .leading, spacing: 3) {
                    Text(lang("entry")).font(.headline).foregroundStyle(HD.text)
                    Text(lang("entrySub")).font(.subheadline).foregroundStyle(HD.silver)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(HD.silver.opacity(0.8))
            }
            .hdCard()
        }
        .buttonStyle(PressableStyle())
    }

    private var availabilityCard: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Available for Transport")
                    .font(.headline)
                    .foregroundStyle(HD.text)
                Text(isAvailable ? "Receive new requests directly" : "You're not accepting new requests")
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
                Text("Saved on this device · shown to customers once cloud sync is live")
                    .font(.caption2)
                    .foregroundStyle(HD.silver.opacity(0.6))
            }
            Spacer()
            Toggle("Available for Transport", isOn: $isAvailable)
                .labelsHidden()
                .tint(HD.success)
                .sensoryFeedback(.selection, trigger: isAvailable)
        }
        .hdCard()
    }

    // MARK: Next pickup

    @ViewBuilder
    private var nextPickupCard: some View {
        if let transport = nextPickup {
            Button {
                path.append(transport)
            } label: {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 10) {
                        Image(systemName: "calendar").foregroundStyle(HD.gold)
                        Text(pickupHeader(transport))
                            .font(.headline)
                            .foregroundStyle(HD.text)
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(HD.silver)
                    }
                    Divider().overlay(HD.silver.opacity(0.2))
                    HStack(alignment: .center, spacing: 12) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(transport.vehicleTitle)
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(HD.text)
                                .lineLimit(2)
                            Text("VIN \(transport.vin)")
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(HD.silver)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                            RouteLine(from: transport.pickupCityState, to: transport.deliveryCityState)
                        }
                        Spacer(minLength: 0)
                        Image("escalade_featured")
                            .resizable()
                            .scaledToFill()
                            .frame(width: isWide ? 200 : 120, height: isWide ? 120 : 84)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .accessibilityHidden(true)
                    }
                }
                .hdCard()
            }
            .buttonStyle(PressableStyle())
        } else {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Image(systemName: "calendar").foregroundStyle(HD.gold)
                    Text("Next Pickup").font(.headline).foregroundStyle(HD.text)
                    Spacer()
                }
                Divider().overlay(HD.silver.opacity(0.2))
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("No upcoming pickups")
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(HD.text)
                        Text("Create a transport to schedule your next pickup.")
                            .font(.subheadline)
                            .foregroundStyle(HD.silver)
                    }
                    Spacer(minLength: 0)
                    Image("escalade_featured")
                        .resizable()
                        .scaledToFill()
                        .frame(width: isWide ? 200 : 110, height: isWide ? 120 : 78)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .opacity(0.7)
                        .accessibilityHidden(true)
                }
                Button("New Transport", systemImage: "plus", action: startNewTransport)
                    .buttonStyle(GoldButtonStyle())
            }
            .hdCard()
        }
    }

    private func pickupHeader(_ transport: Transport) -> String {
        guard let date = transport.pickupDate else { return "Next Pickup · Not scheduled" }
        let time = date.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDateInToday(date) { return "Next Pickup · Today \(time)" }
        if Calendar.current.isDateInTomorrow(date) { return "Next Pickup · Tomorrow \(time)" }
        return "Next Pickup · \(date.formatted(.dateTime.month(.abbreviated).day())) \(time)"
    }
}

enum HomeRoute: Hashable {
    case qrCard, messages, dashboard
}

struct DashboardTile: View {
    let symbol: String
    let title: String
    let subtitle: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 28, weight: .regular))
                    .foregroundStyle(HD.goldGradient)
                    .frame(height: 34)
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(title)
                            .font(.headline)
                            .foregroundStyle(HD.text)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(subtitle)
                            .font(.subheadline)
                            .foregroundStyle(HD.silver)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(HD.silver.opacity(0.8))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .hdCard()
        }
        .buttonStyle(PressableStyle())
    }
}

struct RouteLine: View {
    let from: String
    let to: String
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "mappin.circle.fill").foregroundStyle(HD.gold)
            Text(from).lineLimit(1)
            Image(systemName: "arrow.right").foregroundStyle(HD.silver)
            Image(systemName: "mappin.circle.fill").foregroundStyle(HD.gold)
            Text(to).lineLimit(1)
        }
        .font(.subheadline)
        .foregroundStyle(HD.text)
        .minimumScaleFactor(0.8)
    }
}

struct NotificationsView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label("No Notifications", systemImage: "bell.slash")
            } description: {
                Text("Push notifications for new requests and transport updates arrive in a later milestone.")
            }
            .background(HDBackground())
            .navigationTitle("Notifications")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

import SwiftData
import SwiftUI

enum TransportsFilter: String, CaseIterable, Identifiable {
    case active = "Active"
    case drafts = "Drafts"
    case completed = "Completed"
    var id: String { rawValue }

    func includes(_ status: TransportStatus) -> Bool {
        switch self {
        case .active: status.isActive
        case .drafts: status == .draft
        case .completed: status == .delivered || status == .cancelled
        }
    }
}

struct TransportsListView: View {
    let startNewTransport: () -> Void

    @Environment(AppRouter.self) private var router
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \Transport.updatedAt, order: .reverse) private var transports: [Transport]
    @State private var search = ""
    @State private var pendingDelete: Transport?

    private var filtered: [Transport] {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        return transports.filter { t in
            router.transportsFilter.includes(t.status) && (q.isEmpty
                || t.reference.lowercased().contains(q)
                || t.vin.lowercased().contains(q)
                || t.vehicleTitle.lowercased().contains(q)
                || t.pickupBusiness.lowercased().contains(q)
                || t.deliveryBusiness.lowercased().contains(q)
                || t.pickupCity.lowercased().contains(q)
                || t.deliveryCity.lowercased().contains(q))
        }
    }

    var body: some View {
        @Bindable var router = router
        NavigationStack {
            List {
                Section {
                    Picker("Filter", selection: $router.transportsFilter) {
                        ForEach(TransportsFilter.allCases) { f in
                            Text("\(f.rawValue) (\(count(f)))").tag(f)
                        }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                }

                if filtered.isEmpty {
                    emptyState
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                } else {
                    ForEach(filtered) { transport in
                        row(for: transport)
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                            .listRowInsets(EdgeInsets(top: 6, leading: 0, bottom: 6, trailing: 0))
                            .swipeActions(edge: .trailing) {
                                Button("Delete", systemImage: "trash", role: .destructive) {
                                    pendingDelete = transport
                                }
                            }
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .contentMargins(.horizontal, 18, for: .scrollContent)
            .frame(maxWidth: HD.maxContentWidth)
            .frame(maxWidth: .infinity)
            .background(HDBackground())
            .navigationTitle("Transports")
            .searchable(text: $search, prompt: "Reference, VIN, vehicle or city")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button("New Transport", systemImage: "plus", action: startNewTransport)
                }
            }
            .navigationDestination(for: Transport.self) { TransportDetailView(transport: $0) }
            .confirmationDialog(
                "Delete \(pendingDelete?.reference ?? "transport")?",
                isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
                titleVisibility: .visible
            ) {
                Button("Delete", role: .destructive) {
                    if let t = pendingDelete {
                        PhotoStore.deleteAll(for: t.id)
                        modelContext.delete(t)
                        try? modelContext.save()
                    }
                    pendingDelete = nil
                }
            } message: {
                Text("This removes the record and its inspection photos from this device. It can't be undone.")
            }
        }
    }

    private func count(_ filter: TransportsFilter) -> Int {
        transports.filter { filter.includes($0.status) }.count
    }

    @ViewBuilder
    private func row(for transport: Transport) -> some View {
        if transport.status == .draft {
            Button {
                router.editingTransport = transport
            } label: {
                TransportRow(transport: transport)
            }
            .buttonStyle(PressableStyle())
        } else {
            NavigationLink(value: transport) {
                TransportRow(transport: transport)
            }
            .buttonStyle(PressableStyle())
        }
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            Image(systemName: router.transportsFilter == .drafts ? "square.and.pencil" : "truck.box")
                .font(.system(size: 40))
                .foregroundStyle(HD.goldGradient)
            Text(emptyTitle)
                .font(.headline)
                .foregroundStyle(HD.text)
            Text(search.isEmpty ? emptyMessage : "No transports match “\(search)”.")
                .font(.subheadline)
                .foregroundStyle(HD.silver)
                .multilineTextAlignment(.center)
            if search.isEmpty && router.transportsFilter != .completed {
                Button("New Transport", systemImage: "plus", action: startNewTransport)
                    .buttonStyle(GoldButtonStyle())
                    .frame(maxWidth: 280)
                    .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 48)
    }

    private var emptyTitle: String {
        switch router.transportsFilter {
        case .active: "No active transports"
        case .drafts: "No drafts"
        case .completed: "No completed transports"
        }
    }

    private var emptyMessage: String {
        switch router.transportsFilter {
        case .active: "Scheduled and in-transit vehicles appear here."
        case .drafts: "Unfinished transports are saved here automatically."
        case .completed: "Delivered transports appear here after the delivery inspection."
        }
    }
}

struct TransportRow: View {
    let transport: Transport

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(transport.reference)
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .foregroundStyle(HD.gold)
                Spacer()
                StatusCapsule(status: transport.status)
            }
            Text(transport.vehicleTitle)
                .font(.headline)
                .foregroundStyle(HD.text)
            if !transport.vin.isEmpty {
                Text("VIN \(transport.vin)")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(HD.silver)
            }
            RouteLine(from: transport.pickupCityState, to: transport.deliveryCityState)
            HStack {
                if let date = transport.pickupDate {
                    Label(date.formatted(date: .abbreviated, time: .shortened), systemImage: "calendar")
                } else {
                    Label("Pickup not scheduled", systemImage: "calendar")
                }
                Spacer()
                if transport.status == .draft {
                    Text("Updated \(transport.updatedAt.formatted(.relative(presentation: .named)))")
                }
            }
            .font(.caption)
            .foregroundStyle(HD.silver)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .hdCard()
    }
}

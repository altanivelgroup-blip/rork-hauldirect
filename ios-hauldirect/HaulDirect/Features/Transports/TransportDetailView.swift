import SwiftData
import SwiftUI

struct TransportDetailView: View {
    @Bindable var transport: Transport

    @Environment(AppRouter.self) private var router
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.openURL) private var openURL
    @State private var navigateTarget: NavigateTarget?
    @State private var confirmDelete = false

    struct NavigateTarget: Identifiable {
        let label: String
        let address: String
        var id: String { label + address }
    }

    var body: some View {
        ScrollView {
            Group {
                if sizeClass == .regular {
                    HStack(alignment: .top, spacing: 18) {
                        VStack(spacing: 16) {
                            heroCard
                            inspectionAction
                            timelineCard
                            vehicleCard
                        }
                        VStack(spacing: 16) {
                            qrCard
                            reportCard
                            notesCard
                        }
                        .frame(width: 340)
                    }
                } else {
                    VStack(spacing: 16) {
                        heroCard
                        inspectionAction
                        timelineCard
                        qrCard
                        reportCard
                        vehicleCard
                        notesCard
                    }
                }
            }
            .padding(18)
            .readableWidth(1060)
        }
        .background(HDBackground())
        .navigationTitle("Transport \(transport.reference)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button("Edit Details", systemImage: "pencil") { router.editingTransport = transport }
                    if transport.status == .scheduled {
                        Button("Move Back to Drafts", systemImage: "square.and.pencil") {
                            transport.status = .draft
                            try? modelContext.save()
                        }
                    }
                    Divider()
                    Button("Delete Transport", systemImage: "trash", role: .destructive) { confirmDelete = true }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
            }
        }
        .confirmationDialog(
            "Navigate to \(navigateTarget?.label ?? "")",
            isPresented: Binding(get: { navigateTarget != nil }, set: { if !$0 { navigateTarget = nil } }),
            titleVisibility: .visible,
            presenting: navigateTarget
        ) { target in
            ForEach(MapsLauncher.Provider.allCases) { provider in
                Button(provider.rawValue) {
                    if let url = MapsLauncher.url(for: target.address, provider: provider) { openURL(url) }
                }
            }
        } message: { target in
            Text(target.address)
        }
        .confirmationDialog("Delete \(transport.reference)?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                PhotoStore.deleteAll(for: transport.id)
                modelContext.delete(transport)
                try? modelContext.save()
                dismiss()
            }
        } message: {
            Text("This removes the record and its inspection photos from this device.")
        }
    }

    // MARK: Hero

    private var heroCard: some View {
        ZStack(alignment: .bottomLeading) {
            Image("hero_escalade_trailer")
                .resizable()
                .scaledToFill()
                .frame(height: sizeClass == .regular ? 280 : 210)
                .frame(maxWidth: .infinity)
                .clipped()
                .accessibilityHidden(true)
            LinearGradient(colors: [.clear, .clear, HD.canvas.opacity(0.9)], startPoint: .top, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 8) {
                StatusCapsule(status: transport.status)
                Text("\(transport.reference) · \(transport.vehicleTitle)")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(HD.text)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
            }
            .padding(16)
        }
        .clipShape(RoundedRectangle(cornerRadius: HD.corner, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: HD.corner, style: .continuous).strokeBorder(HD.hairline))
    }

    @ViewBuilder
    private var inspectionAction: some View {
        if transport.status == .scheduled {
            NavigationLink {
                PickupInspectionView(transport: transport)
            } label: {
                Label(
                    transport.pickupInspectionStartedAt == nil ? "Start Pickup Inspection" : "Continue Pickup Inspection",
                    systemImage: "checklist"
                )
            }
            .buttonStyle(GoldButtonStyle())
        }
    }

    // MARK: Timeline

    private var timelineCard: some View {
        VStack(alignment: .leading, spacing: 0) {
            stopRow(
                kind: "Pickup",
                business: transport.pickupBusiness,
                cityState: transport.pickupCityState,
                address: transport.pickupFullAddress,
                date: transport.pickupDate,
                detail: transport.odometer.map { "\($0.formatted()) mi" },
                contact: transport.pickupContact,
                phone: transport.pickupPhone,
                isLast: false
            )
            stopRow(
                kind: "Delivery",
                business: transport.deliveryBusiness,
                cityState: transport.deliveryCityState,
                address: transport.deliveryFullAddress,
                date: transport.deliveryDate,
                detail: nil,
                contact: transport.deliveryContact,
                phone: transport.deliveryPhone,
                isLast: true
            )
        }
        .hdCard()
    }

    private func stopRow(kind: String, business: String, cityState: String, address: String, date: Date?,
                         detail: String?, contact: String, phone: String, isLast: Bool) -> some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 0) {
                Circle().fill(HD.goldGradient).frame(width: 16, height: 16).padding(.top, 3)
                if !isLast {
                    Rectangle().fill(HD.gold.opacity(0.7)).frame(width: 2).frame(maxHeight: .infinity)
                }
            }
            VStack(alignment: .leading, spacing: 5) {
                Text("\(kind) · \(business.isEmpty ? cityState : business)")
                    .font(.headline)
                    .foregroundStyle(HD.text)
                Text(address.isEmpty ? "Address not set" : address)
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
                let meta = [date.map { $0.formatted(.dateTime.month(.abbreviated).day().hour().minute()) } ?? "Not scheduled", detail]
                    .compactMap { $0 }.joined(separator: " · ")
                Text(meta)
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(HD.silver)
                HStack(spacing: 10) {
                    if !address.isEmpty {
                        Button("Navigate", systemImage: "location.fill") {
                            navigateTarget = NavigateTarget(label: kind, address: address)
                        }
                    }
                    if let tel = telURL(phone) {
                        Button(contact.isEmpty ? "Call" : "Call \(contact)", systemImage: "phone.fill") { openURL(tel) }
                    }
                }
                .font(.footnote.weight(.semibold))
                .buttonStyle(.bordered)
                .tint(HD.gold)
                .padding(.top, 4)
            }
            .padding(.bottom, isLast ? 0 : 18)
            Spacer(minLength: 0)
        }
    }

    private func telURL(_ phone: String) -> URL? {
        let digits = phone.filter { $0.isNumber || $0 == "+" }
        guard digits.count >= 7 else { return nil }
        return URL(string: "tel:\(digits)")
    }

    // MARK: QR & report (not yet available)

    private var qrCard: some View {
        HStack(spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color.white.opacity(0.04))
                    .frame(width: 92, height: 92)
                Image(systemName: "qrcode")
                    .font(.system(size: 60, weight: .light))
                    .foregroundStyle(HD.gold.opacity(0.25))
                Image(systemName: "lock.fill")
                    .font(.system(size: 22))
                    .foregroundStyle(HD.gold)
            }
            .accessibilityHidden(true)
            Rectangle().fill(Color.white.opacity(0.1)).frame(width: 1, height: 70)
            VStack(alignment: .leading, spacing: 5) {
                Text("Transport QR").font(.headline).foregroundStyle(HD.text)
                Text("Secure status & documents").font(.subheadline).foregroundStyle(HD.silver)
                Label("Issued once secure cloud access is live", systemImage: "clock")
                    .font(.caption)
                    .foregroundStyle(HD.gold)
            }
            Spacer(minLength: 0)
        }
        .hdCard()
        .accessibilityElement(children: .combine)
    }

    private var reportCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                Image(systemName: "doc.text")
                    .font(.system(size: 34))
                    .foregroundStyle(HD.goldGradient)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Inspection Report.pdf").font(.headline).foregroundStyle(HD.text)
                    Text(reportStatus).font(.subheadline).foregroundStyle(HD.silver)
                }
                Spacer(minLength: 0)
            }
            Divider().overlay(Color.white.opacity(0.1))
            Button("Share Report", systemImage: "square.and.arrow.up") {}
                .buttonStyle(GoldButtonStyle())
                .disabled(true)
            Text("Signed PDF reports are generated after the delivery inspection — coming in Milestone 2.")
                .font(.caption)
                .foregroundStyle(HD.silver)
        }
        .hdCard()
    }

    private var reportStatus: String {
        let photos = transport.pickupPhotoFiles.count
        let damage = transport.pickupDamage.count
        if transport.pickupInspectionStartedAt == nil { return "Pickup inspection not started" }
        return "Pickup draft · \(photos) photo\(photos == 1 ? "" : "s") · \(damage) damage mark\(damage == 1 ? "" : "s")"
    }

    // MARK: Vehicle

    private var vehicleCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: "Vehicle", symbol: "car.side")
            VStack(spacing: 0) {
                InfoRow(label: "VIN", value: transport.vin, mono: true)
                InfoRow(label: "Year", value: transport.year)
                InfoRow(label: "Make", value: transport.make)
                InfoRow(label: "Model", value: transport.model)
                if !transport.trim.isEmpty { InfoRow(label: "Trim", value: transport.trim) }
                InfoRow(label: "Body", value: [transport.bodyStyle, transport.driveType].filter { !$0.isEmpty }.joined(separator: " · "))
                InfoRow(label: "Color", value: transport.color)
                InfoRow(label: "Odometer", value: transport.odometer.map { "\($0.formatted()) mi" } ?? "")
                InfoRow(label: "Condition", value: transport.condition.title)
                InfoRow(label: "Source", value: sourceText, isLast: true)
            }
        }
        .hdCard()
    }

    private var sourceText: String {
        switch transport.decodeSource {
        case .nhtsa:
            if let d = transport.decodedAt { return "NHTSA · \(d.formatted(date: .abbreviated, time: .omitted))" }
            return "NHTSA"
        case .manual: return "Entered manually"
        case .none: return "—"
        }
    }

    @ViewBuilder
    private var notesCard: some View {
        if !transport.notes.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionHeader(title: "Notes", symbol: "note.text")
                Text(transport.notes).font(.subheadline).foregroundStyle(HD.text)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .hdCard()
        }
        VStack(alignment: .leading, spacing: 6) {
            Label("Stored on this device only", systemImage: "internaldrive")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(HD.silver)
            Text("Created \(transport.createdAt.formatted(date: .abbreviated, time: .shortened)) · Updated \(transport.updatedAt.formatted(.relative(presentation: .named)))")
                .font(.caption)
                .foregroundStyle(HD.silver.opacity(0.7))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 4)
    }
}

struct InfoRow: View {
    let label: String
    let value: String
    var mono = false
    var isLast = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).foregroundStyle(HD.silver)
                Spacer()
                Text(value.isEmpty ? "—" : value)
                    .font(mono ? .body.monospacedDigit() : .body)
                    .foregroundStyle(HD.text)
                    .multilineTextAlignment(.trailing)
                    .textSelection(.enabled)
            }
            .font(.body)
            .padding(.vertical, 10)
            if !isLast { Divider().overlay(Color.white.opacity(0.08)) }
        }
    }
}

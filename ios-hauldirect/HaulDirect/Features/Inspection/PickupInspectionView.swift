import PhotosUI
import SwiftData
import SwiftUI

enum InspectionStep: Int, CaseIterable, Identifiable {
    case arrival, vehicle, checklist, photos, signature, review
    var id: Int { rawValue }

    var title: String {
        switch self {
        case .arrival: "Arrival"
        case .vehicle: "Vehicle Check"
        case .checklist: "Condition Checklist"
        case .photos: "Condition Photos"
        case .signature: "Signature"
        case .review: "Review"
        }
    }
}

struct PickupInspectionView: View {
    @Bindable var transport: Transport

    @Environment(\.modelContext) private var modelContext
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var pendingMarker: PendingMarker?
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var isImporting = false
    @State private var showNavigate = false
    @State private var stepChanged = 0

    struct PendingMarker: Identifiable {
        let id = UUID()
        let x: Double
        let y: Double
        let area: String
    }

    private var step: InspectionStep {
        InspectionStep(rawValue: transport.pickupInspectionStep) ?? .arrival
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                progressHeader
                stepContent
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 24)
            .readableWidth(760)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(HDBackground())
        .navigationTitle("Pickup Inspection")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .safeAreaInset(edge: .bottom) { bottomBar }
        .onAppear {
            if transport.pickupInspectionStartedAt == nil {
                transport.pickupInspectionStartedAt = Date()
                transport.touch()
                try? modelContext.save()
            }
        }
        .sheet(item: $pendingMarker) { pending in
            DamageKindSheet(area: pending.area) { kind in
                var markers = transport.pickupDamage
                markers.append(DamageMarker(x: pending.x, y: pending.y, kind: kind, area: pending.area))
                transport.pickupDamage = markers
                try? modelContext.save()
            }
            .presentationDetents([.height(340)])
        }
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            Task { await importPhotos(items) }
        }
        .confirmationDialog("Navigate to pickup", isPresented: $showNavigate, titleVisibility: .visible) {
            ForEach(MapsLauncher.Provider.allCases) { provider in
                Button(provider.rawValue) {
                    if let url = MapsLauncher.url(for: transport.pickupFullAddress, provider: provider) { openURL(url) }
                }
            }
        }
        .sensoryFeedback(.selection, trigger: stepChanged)
    }

    // MARK: Header

    private var progressHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                ForEach(InspectionStep.allCases) { s in
                    Button {
                        go(to: s)
                    } label: {
                        Capsule()
                            .fill(s.rawValue <= step.rawValue ? AnyShapeStyle(HD.goldGradient) : AnyShapeStyle(Color.white.opacity(0.12)))
                            .frame(height: 7)
                            .contentShape(Rectangle().inset(by: -10))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Step \(s.rawValue + 1), \(s.title)")
                }
            }
            HStack {
                (Text("Step \(step.rawValue + 1) of \(InspectionStep.allCases.count)").foregroundStyle(HD.text).fontWeight(.semibold)
                    + Text(" · \(step.title)").foregroundStyle(HD.silver))
                    .font(.subheadline)
                Spacer()
                Label("Draft saved on device", systemImage: "checkmark.icloud")
                    .labelStyle(DraftChipStyle())
            }
        }
    }

    @ViewBuilder
    private var stepContent: some View {
        switch step {
        case .arrival: arrivalStep
        case .vehicle: vehicleStep
        case .checklist: checklistStep
        case .photos: photosStep
        case .signature: signatureStep
        case .review: reviewStep
        }
    }

    // MARK: Step 1 – Arrival

    private var arrivalStep: some View {
        VStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                SectionHeader(title: transport.pickupBusiness.isEmpty ? "Pickup location" : transport.pickupBusiness, symbol: "mappin.and.ellipse")
                Text(transport.pickupFullAddress.isEmpty ? "Address not set" : transport.pickupFullAddress)
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
                if !transport.pickupFullAddress.isEmpty {
                    Button("Navigate to Pickup", systemImage: "location.fill") { showNavigate = true }
                        .buttonStyle(.bordered)
                        .tint(HD.gold)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .hdCard()

            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    SectionHeader(title: "GPS location", symbol: "location.circle")
                    MilestoneBadge(text: "Milestone 2")
                }
                Text("Automatic GPS capture at pickup is not built yet. The inspection start time below is recorded automatically.")
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .hdCard()

            metadataCard
        }
    }

    // MARK: Step 2 – Vehicle

    private var vehicleStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHeader(title: transport.vehicleTitle, symbol: "car.side")
            InfoRow(label: "VIN", value: transport.vin, mono: true)
            HStack {
                Text("Odometer").foregroundStyle(HD.silver)
                Spacer()
                TextField("Miles", value: $transport.odometer, format: .number)
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .font(.title3.monospacedDigit())
                    .frame(maxWidth: 160)
                Text("mi").foregroundStyle(HD.silver)
            }
            Divider().overlay(Color.white.opacity(0.08))
            Text("Color").foregroundStyle(HD.silver)
            ScrollView(.horizontal) {
                HStack(spacing: 10) {
                    ForEach(VehicleColors.all, id: \.name) { option in
                        ColorChip(name: option.name, color: option.color, isSelected: transport.color == option.name) {
                            transport.color = option.name
                            transport.touch()
                        }
                    }
                }
            }
            .scrollIndicators(.hidden)
            Picker("Condition", selection: $transport.conditionRaw) {
                ForEach(VehicleCondition.allCases) { Text($0.title).tag($0.rawValue) }
            }
            .pickerStyle(.segmented)
        }
        .hdCard()
    }

    // MARK: Step 3 – Checklist

    private var checklistStep: some View {
        VStack(spacing: 0) {
            ForEach(Array(InspectionChecklist.items.enumerated()), id: \.offset) { index, item in
                let result = transport.pickupChecklist[item]
                HStack(spacing: 10) {
                    Text(item)
                        .font(.subheadline)
                        .foregroundStyle(HD.text)
                    Spacer()
                    ChecklistButton(symbol: "checkmark", label: "OK", isOn: result == .ok, tint: HD.success) {
                        set(item, .ok)
                    }
                    ChecklistButton(symbol: "exclamationmark", label: "Issue", isOn: result == .issue, tint: HD.danger) {
                        set(item, .issue)
                    }
                    ChecklistButton(symbol: "minus", label: "N/A", isOn: result == .notApplicable, tint: HD.silver) {
                        set(item, .notApplicable)
                    }
                }
                .padding(.vertical, 10)
                if index < InspectionChecklist.items.count - 1 {
                    Divider().overlay(Color.white.opacity(0.08))
                }
            }
            HStack {
                Text("\(transport.pickupChecklist.count) of \(InspectionChecklist.items.count) checked")
                    .font(.caption)
                    .foregroundStyle(HD.silver)
                Spacer()
                Button("Mark remaining OK") {
                    var list = transport.pickupChecklist
                    for item in InspectionChecklist.items where list[item] == nil { list[item] = .ok }
                    transport.pickupChecklist = list
                }
                .font(.caption.weight(.semibold))
            }
            .padding(.top, 10)
        }
        .hdCard()
    }

    private func set(_ item: String, _ value: ChecklistResult) {
        var list = transport.pickupChecklist
        list[item] = list[item] == value ? nil : value
        transport.pickupChecklist = list
    }

    // MARK: Step 4 – Photos & damage

    private var photosStep: some View {
        VStack(spacing: 16) {
            VStack(spacing: 14) {
                VehicleDiagramView(markers: transport.pickupDamage) { x, y in
                    pendingMarker = PendingMarker(x: x, y: y, area: VehicleDiagramView.area(x: x, y: y))
                }
                .frame(height: sizeClass == .regular ? 420 : 320)

                Text("Tap the vehicle to mark existing damage")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(HD.text)

                if !transport.pickupDamage.isEmpty {
                    Divider().overlay(Color.white.opacity(0.1))
                    VStack(spacing: 8) {
                        ForEach(Array(transport.pickupDamage.enumerated()), id: \.element.id) { index, marker in
                            HStack(spacing: 10) {
                                MarkerBadge(number: index + 1, size: 24)
                                Text("\(marker.kind.title) · \(marker.area)")
                                    .font(.subheadline)
                                    .foregroundStyle(HD.text)
                                Spacer()
                                Button {
                                    var markers = transport.pickupDamage
                                    markers.removeAll { $0.id == marker.id }
                                    transport.pickupDamage = markers
                                } label: {
                                    Image(systemName: "xmark.circle.fill").foregroundStyle(HD.silver.opacity(0.7))
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Remove damage \(index + 1)")
                            }
                        }
                    }
                }
            }
            .hdCard()

            photoStrip
            metadataCard
        }
    }

    private var photoStrip: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal) {
                HStack(spacing: 12) {
                    ForEach(transport.pickupPhotoFiles, id: \.self) { name in
                        InspectionPhotoThumb(name: name, transportID: transport.id) {
                            PhotoStore.delete(name, transportID: transport.id)
                            transport.pickupPhotoFiles.removeAll { $0 == name }
                            transport.touch()
                        }
                    }
                    PhotosPicker(selection: $photoItems, maxSelectionCount: 12, matching: .images) {
                        VStack(spacing: 8) {
                            if isImporting {
                                ProgressView().tint(HD.gold)
                            } else {
                                Image(systemName: "photo.badge.plus").font(.system(size: 26))
                            }
                            Text("Add Photo").font(.caption.weight(.semibold))
                        }
                        .foregroundStyle(HD.gold)
                        .frame(width: 104, height: 104)
                        .background(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(HD.gold, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
                        )
                    }
                    .disabled(isImporting)
                }
                .padding(.vertical, 2)
            }
            .scrollIndicators(.hidden)
            Text("\(transport.pickupPhotoFiles.count) photo\(transport.pickupPhotoFiles.count == 1 ? "" : "s") · stored encrypted on this device. In-app camera capture and cloud upload arrive in Milestone 2.")
                .font(.caption)
                .foregroundStyle(HD.silver)
        }
    }

    private func importPhotos(_ items: [PhotosPickerItem]) async {
        isImporting = true
        defer {
            isImporting = false
            photoItems = []
        }
        for item in items {
            guard let data = try? await item.loadTransferable(type: Data.self),
                  let image = UIImage(data: data),
                  let name = try? PhotoStore.save(image, for: transport.id) else { continue }
            transport.pickupPhotoFiles.append(name)
        }
        transport.touch()
        try? modelContext.save()
    }

    private var metadataCard: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                Image(systemName: "mappin.circle.fill").foregroundStyle(HD.gold)
                Text("\(transport.pickupCityState) · GPS not captured")
                    .foregroundStyle(HD.text)
            }
            .padding(.vertical, 12)
            Divider().overlay(Color.white.opacity(0.1))
            HStack(spacing: 12) {
                Image(systemName: "calendar").foregroundStyle(HD.gold)
                Text("Started \((transport.pickupInspectionStartedAt ?? Date()).formatted(.dateTime.month(.abbreviated).day().year().hour().minute()))")
                    .foregroundStyle(HD.text)
            }
            .padding(.vertical, 12)
        }
        .font(.subheadline)
        .padding(.horizontal, 16)
        .background(RoundedRectangle(cornerRadius: HD.corner, style: .continuous).fill(HD.surface))
        .overlay(RoundedRectangle(cornerRadius: HD.corner, style: .continuous).strokeBorder(HD.hairline))
    }

    // MARK: Step 5 – Signature (not built)

    private var signatureStep: some View {
        VStack(spacing: 14) {
            Image(systemName: "signature")
                .font(.system(size: 48))
                .foregroundStyle(HD.goldGradient)
            MilestoneBadge(text: "Coming in Milestone 2")
            Text("Customer signature")
                .font(.title3.weight(.semibold))
                .foregroundStyle(HD.text)
            Text("On-screen signature capture with automatic timestamp is not built yet. Your inspection draft is saved and will be ready for signing.")
                .font(.subheadline)
                .foregroundStyle(HD.silver)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
        .hdCard()
    }

    // MARK: Step 6 – Review

    private var reviewStep: some View {
        VStack(spacing: 16) {
            VStack(spacing: 0) {
                InfoRow(label: "Vehicle", value: transport.vehicleTitle)
                InfoRow(label: "VIN", value: transport.vin, mono: true)
                InfoRow(label: "Odometer", value: transport.odometer.map { "\($0.formatted()) mi" } ?? "")
                InfoRow(label: "Checklist", value: "\(transport.pickupChecklist.count)/\(InspectionChecklist.items.count) · \(transport.pickupChecklist.values.filter { $0 == .issue }.count) issues")
                InfoRow(label: "Damage marks", value: "\(transport.pickupDamage.count)")
                InfoRow(label: "Photos", value: "\(transport.pickupPhotoFiles.count)")
                InfoRow(label: "GPS", value: "Not captured")
                InfoRow(label: "Signature", value: "Not captured", isLast: true)
            }
            .hdCard()
            Label("Completing a pickup requires a GPS fix and customer signature, which arrive in Milestone 2. Nothing here is marked as picked up.", systemImage: "info.circle")
                .font(.footnote)
                .foregroundStyle(HD.silver)
        }
    }

    // MARK: Bottom bar

    private var bottomBar: some View {
        HStack(spacing: 12) {
            if step != .arrival {
                Button {
                    go(to: InspectionStep(rawValue: step.rawValue - 1) ?? .arrival)
                } label: {
                    Image(systemName: "chevron.left")
                        .font(.headline)
                        .foregroundStyle(HD.gold)
                        .frame(width: 54, height: 54)
                        .background(Circle().fill(HD.surfaceRaised))
                        .overlay(Circle().strokeBorder(HD.hairline))
                }
                .accessibilityLabel("Previous step")
            }
            if let next = InspectionStep(rawValue: step.rawValue + 1) {
                Button("Continue to \(next.title)") { go(to: next) }
                    .buttonStyle(GoldButtonStyle())
            } else {
                Button("Complete Pickup") {}
                    .buttonStyle(GoldButtonStyle())
                    .disabled(true)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .frame(maxWidth: 640)
        .frame(maxWidth: .infinity)
        .background(
            LinearGradient(colors: [HD.canvas.opacity(0), HD.canvas.opacity(0.95), HD.canvas], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
        )
    }

    private func go(to s: InspectionStep) {
        withAnimation(.snappy) {
            transport.pickupInspectionStep = s.rawValue
        }
        transport.touch()
        try? modelContext.save()
        stepChanged += 1
    }
}

// MARK: - Components

private struct DraftChipStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) {
            configuration.icon.foregroundStyle(HD.gold)
            configuration.title.foregroundStyle(HD.text)
        }
        .font(.caption.weight(.medium))
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Capsule().fill(Color.white.opacity(0.08)))
    }
}

private struct ChecklistButton: View {
    let symbol: String
    let label: String
    let isOn: Bool
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(isOn ? Color.black : tint)
                .frame(width: 34, height: 34)
                .background(Circle().fill(isOn ? tint : tint.opacity(0.12)))
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: isOn)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

struct MarkerBadge: View {
    let number: Int
    var size: CGFloat = 28
    var body: some View {
        Text("\(number)")
            .font(.system(size: size * 0.5, weight: .bold))
            .foregroundStyle(.black.opacity(0.85))
            .frame(width: size, height: size)
            .background(Circle().fill(HD.goldGradient))
    }
}

private struct InspectionPhotoThumb: View {
    let name: String
    let transportID: UUID
    let onDelete: () -> Void
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                HD.surfaceRaised
            }
        }
        .frame(width: 104, height: 104)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .contextMenu {
            Button("Remove Photo", systemImage: "trash", role: .destructive, action: onDelete)
        }
        .task(id: name) {
            image = PhotoStore.image(named: name, transportID: transportID)?.resized(maxDimension: 320)
        }
    }
}

private struct DamageKindSheet: View {
    let area: String
    let onSelect: (DamageKind) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Damage · \(area)")
                .font(.headline)
                .foregroundStyle(HD.text)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 3), spacing: 10) {
                ForEach(DamageKind.allCases) { kind in
                    Button {
                        onSelect(kind)
                        dismiss()
                    } label: {
                        Text(kind.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(HD.text)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 16)
                            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(HD.surfaceRaised))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(HD.hairline))
                    }
                    .buttonStyle(PressableStyle())
                }
            }
            Button("Cancel", role: .cancel) { dismiss() }
                .frame(maxWidth: .infinity)
                .foregroundStyle(HD.gold)
        }
        .padding(20)
        .presentationBackground(HD.surface)
    }
}

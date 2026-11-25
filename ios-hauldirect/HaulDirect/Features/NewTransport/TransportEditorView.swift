import SwiftData
import SwiftUI

struct TransportEditorView: View {
    @Bindable var transport: Transport

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(AppRouter.self) private var router

    @State private var decodeState: DecodeState = .idle
    @State private var lastDecodedVIN = ""
    @State private var showScanner = false
    @State private var scheduledSuccess = 0
    @FocusState private var focusedField: Field?

    private let decoder = NHTSAVINDecoder()
    private let isNew: Bool

    enum Field: Hashable { case vin, odometer }

    enum DecodeState: Equatable {
        case idle
        case loading
        case decoded(warnings: [String])
        case failed(String)
    }

    init(transport: Transport) {
        self.transport = transport
        isNew = transport.status == .draft
    }

    var body: some View {
        NavigationStack {
            Form {
                headerSection
                vehicleSection
                vehicleDetailsSection
                AddressSection(
                    title: "Pickup", symbol: "arrow.up.circle",
                    business: $transport.pickupBusiness, contact: $transport.pickupContact,
                    phone: $transport.pickupPhone, street: $transport.pickupStreet,
                    city: $transport.pickupCity, state: $transport.pickupState, zip: $transport.pickupZip,
                    date: $transport.pickupDate, dateLabel: "Pickup time"
                )
                AddressSection(
                    title: "Delivery", symbol: "arrow.down.circle",
                    business: $transport.deliveryBusiness, contact: $transport.deliveryContact,
                    phone: $transport.deliveryPhone, street: $transport.deliveryStreet,
                    city: $transport.deliveryCity, state: $transport.deliveryState, zip: $transport.deliveryZip,
                    date: $transport.deliveryDate, dateLabel: "Delivery by"
                )
                Section("Notes") {
                    TextField("Gate codes, keys, special handling…", text: $transport.notes, axis: .vertical)
                        .lineLimit(2...5)
                }
                if !transport.isReadyToSchedule {
                    Section {
                        missingList
                    } header: {
                        Text("Required to schedule")
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(HDBackground())
            .readableWidth(760)
            .background(HDBackground())
            .navigationTitle(isNew ? "New Transport" : "Edit Transport")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isNew ? "Close" : "Done", action: close)
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") { focusedField = nil }
                }
            }
            .safeAreaInset(edge: .bottom) { bottomBar }
            .fullScreenCover(isPresented: $showScanner) {
                VINScannerView { result in
                    apply(scan: result)
                }
            }
            .onChange(of: transport.vin) { _, newValue in
                handleVINChange(newValue)
            }
            .onChange(of: transport.updatedAt) { _, _ in
                try? modelContext.save()
            }
            .sensoryFeedback(.success, trigger: scheduledSuccess)
        }
        .interactiveDismissDisabled()
    }

    // MARK: Sections

    private var headerSection: some View {
        Section {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(transport.reference)
                        .font(.title3.weight(.bold).monospacedDigit())
                        .foregroundStyle(HD.gold)
                    Text(isNew ? "Saved automatically as you type" : StatusText.forTransport(transport))
                        .font(.footnote)
                        .foregroundStyle(HD.silver)
                }
                Spacer()
                Label("Saved on device", systemImage: "internaldrive")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(HD.silver)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Capsule().fill(Color.white.opacity(0.08)))
            }
        }
    }

    private var vehicleSection: some View {
        Section {
            Button {
                focusedField = nil
                showScanner = true
            } label: {
                Label("Scan VIN with Camera", systemImage: "barcode.viewfinder")
            }
            .buttonStyle(GoldButtonStyle())
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))

            HStack {
                TextField("Enter 17-character VIN", text: vinBinding)
                    .font(.body.monospacedDigit())
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .focused($focusedField, equals: .vin)
                    .submitLabel(.search)
                    .onSubmit { Task { await decode(force: true) } }
                Text("\(VINValidator.normalize(transport.vin).count)/17")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(VINValidator.normalize(transport.vin).count == 17 ? HD.gold : HD.silver)
            }

            vinStatusRow
        } header: {
            Text("Vehicle")
        } footer: {
            Text("Vehicle details are decoded live from the NHTSA vPIC database. You can correct anything that's missing or wrong.")
        }
    }

    @ViewBuilder
    private var vinStatusRow: some View {
        let issue = VINValidator.validate(transport.vin)
        if let issue, issue != .empty {
            Label(issue.message, systemImage: issue.isBlocking ? "exclamationmark.triangle.fill" : "exclamationmark.circle")
                .font(.footnote)
                .foregroundStyle(issue.isBlocking ? HD.danger : HD.gold)
        }
        switch decodeState {
        case .idle:
            if VINValidator.isWellFormed(transport.vin) {
                Button("Decode VIN", systemImage: "arrow.down.doc") { Task { await decode(force: true) } }
            }
        case .loading:
            HStack(spacing: 10) {
                ProgressView()
                Text("Decoding with NHTSA…").font(.footnote).foregroundStyle(HD.silver)
            }
        case .decoded(let warnings):
            VStack(alignment: .leading, spacing: 6) {
                Label("VIN decoded · NHTSA", systemImage: "checkmark.seal.fill")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(HD.gold)
                ForEach(warnings, id: \.self) { w in
                    Text(w).font(.caption).foregroundStyle(HD.silver)
                }
            }
        case .failed(let message):
            VStack(alignment: .leading, spacing: 8) {
                Label(message, systemImage: "wifi.exclamationmark")
                    .font(.footnote)
                    .foregroundStyle(HD.danger)
                Button("Try Again", systemImage: "arrow.clockwise") { Task { await decode(force: true) } }
                    .font(.footnote)
            }
        }
    }

    private var vehicleDetailsSection: some View {
        Section {
            LabeledField(label: "Year") {
                TextField("YYYY", text: $transport.year).keyboardType(.numberPad)
            }
            LabeledField(label: "Make") {
                TextField("Make", text: $transport.make).textInputAutocapitalization(.words)
            }
            LabeledField(label: "Model") {
                TextField("Model", text: $transport.model).textInputAutocapitalization(.words)
            }
            LabeledField(label: "Trim") {
                TextField("Optional", text: $transport.trim)
            }
            LabeledField(label: "Body") {
                TextField("Body style", text: $transport.bodyStyle)
            }
            LabeledField(label: "Drive") {
                TextField("Optional", text: $transport.driveType)
            }
            VStack(alignment: .leading, spacing: 10) {
                Text("Color").font(.subheadline).foregroundStyle(HD.silver)
                ScrollView(.horizontal) {
                    HStack(spacing: 10) {
                        ForEach(VehicleColors.all, id: \.name) { option in
                            ColorChip(name: option.name, color: option.color, isSelected: transport.color == option.name) {
                                transport.color = transport.color == option.name ? "" : option.name
                                transport.touch()
                            }
                        }
                    }
                    .padding(.vertical, 2)
                }
                .scrollIndicators(.hidden)
            }
            LabeledField(label: "Odometer") {
                TextField("Miles", value: $transport.odometer, format: .number)
                    .keyboardType(.numberPad)
                    .focused($focusedField, equals: .odometer)
            }
            Picker("Condition", selection: $transport.conditionRaw) {
                ForEach(VehicleCondition.allCases) { c in
                    Text(c.title).tag(c.rawValue)
                }
            }
            .pickerStyle(.segmented)
        } header: {
            HStack {
                Text("Vehicle Details")
                Spacer()
                if transport.decodeSource == .nhtsa {
                    Text("From NHTSA").foregroundStyle(HD.gold)
                } else if transport.decodeSource == .manual {
                    Text("Entered manually")
                }
            }
        }
    }

    private var missingList: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !VINValidator.isWellFormed(transport.vin) { MissingRow(text: "Valid 17-character VIN") }
            if transport.year.isEmpty || transport.make.isEmpty || transport.model.isEmpty {
                MissingRow(text: "Year, make and model")
            }
            if !transport.isPickupComplete { MissingRow(text: "Pickup street, city and state") }
            if !transport.isDeliveryComplete { MissingRow(text: "Delivery street, city and state") }
        }
    }

    private var bottomBar: some View {
        VStack(spacing: 8) {
            Button(isNew ? "Schedule Transport" : "Save Changes", action: schedule)
                .buttonStyle(GoldButtonStyle())
                .disabled(!transport.isReadyToSchedule)
            if isNew {
                Text("Close anytime — your draft stays in Transports › Drafts.")
                    .font(.caption)
                    .foregroundStyle(HD.silver)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .frame(maxWidth: 640)
        .frame(maxWidth: .infinity)
        .background(
            LinearGradient(colors: [HD.canvas.opacity(0), HD.canvas.opacity(0.95), HD.canvas], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
        )
    }

    // MARK: Actions

    private var vinBinding: Binding<String> {
        Binding(
            get: { transport.vin },
            set: { newValue in
                let normalized = String(VINValidator.normalize(newValue).prefix(17))
                if normalized != transport.vin {
                    transport.vin = normalized
                    transport.touch()
                }
            }
        )
    }

    private func handleVINChange(_ vin: String) {
        if vin != lastDecodedVIN, case .decoded = decodeState { decodeState = .idle }
        if case .failed = decodeState { decodeState = .idle }
        if VINValidator.isWellFormed(vin), vin != lastDecodedVIN, VINValidator.validate(vin)?.isBlocking != true {
            Task { await decode(force: false) }
        }
    }

    private func decode(force: Bool) async {
        let vin = VINValidator.normalize(transport.vin)
        guard VINValidator.isWellFormed(vin) else { return }
        if !force && vin == lastDecodedVIN { return }
        decodeState = .loading
        do {
            let result = try await decoder.decode(vin: vin)
            guard VINValidator.normalize(transport.vin) == vin else { return }
            apply(decoded: result)
            lastDecodedVIN = vin
            decodeState = .decoded(warnings: result.warnings)
        } catch {
            guard VINValidator.normalize(transport.vin) == vin else { return }
            lastDecodedVIN = vin
            decodeState = .failed(error.localizedDescription)
            if transport.decodeSource == .none { transport.decodeSource = .manual }
        }
    }

    private func apply(decoded: DecodedVehicle) {
        transport.year = decoded.year
        transport.make = decoded.make
        transport.model = decoded.model
        transport.trim = decoded.trim
        transport.bodyStyle = decoded.bodyStyle
        transport.driveType = decoded.driveType
        transport.decodeSource = .nhtsa
        transport.decodedAt = Date()
        transport.touch()
    }

    private func apply(scan: VINScanResult) {
        lastDecodedVIN = scan.vin
        transport.vin = scan.vin
        if let vehicle = scan.vehicle {
            apply(decoded: vehicle)
            decodeState = .decoded(warnings: vehicle.warnings)
        } else {
            decodeState = .idle
            transport.touch()
            Task { await decode(force: true) }
        }
    }

    private func schedule() {
        if isNew { transport.status = .scheduled } else { transport.touch() }
        try? modelContext.save()
        scheduledSuccess += 1
        if isNew {
            router.transportsFilter = .active
            router.selectedTab = .transports
        }
        dismiss()
    }

    private func close() {
        if isNew && !transport.hasAnyContent {
            PhotoStore.deleteAll(for: transport.id)
            modelContext.delete(transport)
        }
        try? modelContext.save()
        dismiss()
    }
}

enum StatusText {
    static func forTransport(_ t: Transport) -> String {
        "\(t.status.title) · updated \(t.updatedAt.formatted(.relative(presentation: .named)))"
    }
}

// MARK: - Components

struct AddressSection: View {
    let title: String
    let symbol: String
    @Binding var business: String
    @Binding var contact: String
    @Binding var phone: String
    @Binding var street: String
    @Binding var city: String
    @Binding var state: String
    @Binding var zip: String
    @Binding var date: Date?
    let dateLabel: String

    var body: some View {
        Section {
            TextField("Business or dealership (optional)", text: $business)
                .textContentType(.organizationName)
            TextField("Street address", text: $street)
                .textContentType(.fullStreetAddress)
            HStack(spacing: 12) {
                TextField("City", text: $city)
                    .textContentType(.addressCity)
                Divider()
                TextField("ST", text: stateBinding)
                    .textContentType(.addressState)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .frame(width: 44)
                Divider()
                TextField("ZIP", text: $zip)
                    .textContentType(.postalCode)
                    .keyboardType(.numbersAndPunctuation)
                    .frame(width: 76)
            }
            TextField("Contact name (optional)", text: $contact)
                .textContentType(.name)
            TextField("Contact phone (optional)", text: $phone)
                .textContentType(.telephoneNumber)
                .keyboardType(.phonePad)
            Toggle(isOn: hasDate) {
                Text("Schedule \(dateLabel.lowercased())")
            }
            if let current = date {
                DatePicker(dateLabel, selection: Binding(get: { current }, set: { date = $0 }))
            }
        } header: {
            Label(title, systemImage: symbol)
        }
    }

    private var stateBinding: Binding<String> {
        Binding(get: { state }, set: { state = String($0.uppercased().filter(\.isLetter).prefix(2)) })
    }

    private var hasDate: Binding<Bool> {
        Binding(
            get: { date != nil },
            set: { on in
                if on {
                    let base = Calendar.current.date(byAdding: .hour, value: 2, to: Date()) ?? Date()
                    date = Calendar.current.date(bySetting: .minute, value: 0, of: base) ?? base
                } else {
                    date = nil
                }
            }
        )
    }
}

struct LabeledField<Content: View>: View {
    let label: String
    @ViewBuilder var content: Content
    var body: some View {
        HStack {
            Text(label)
                .foregroundStyle(HD.silver)
                .frame(width: 90, alignment: .leading)
            content
                .multilineTextAlignment(.trailing)
        }
    }
}

struct ColorChip: View {
    let name: String
    let color: Color
    let isSelected: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Circle()
                    .fill(color)
                    .frame(width: 30, height: 30)
                    .overlay(Circle().strokeBorder(Color.white.opacity(0.25), lineWidth: 1))
                    .overlay(Circle().strokeBorder(HD.gold, lineWidth: isSelected ? 2.5 : 0).padding(-4))
                Text(name)
                    .font(.caption2)
                    .foregroundStyle(isSelected ? HD.gold : HD.silver)
            }
            .frame(minWidth: 44)
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: isSelected)
        .accessibilityLabel(name)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

private struct MissingRow: View {
    let text: String
    var body: some View {
        Label(text, systemImage: "circle")
            .font(.footnote)
            .foregroundStyle(HD.silver)
    }
}

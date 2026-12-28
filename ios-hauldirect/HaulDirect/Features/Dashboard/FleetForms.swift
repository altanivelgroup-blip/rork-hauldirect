import SwiftUI

struct FleetLoadForm: View {
    let store: FleetStore
    let lang: FleetLang
    let data: FleetSnapshot
    let single: Bool
    var lead: FleetLead?
    @State private var contact = FleetContact()
    @Environment(\.dismiss) private var dismiss

    @State private var originCity = ""
    @State private var originState = ""
    @State private var destCity = ""
    @State private var destState = ""
    @State private var pickupDate = Date()
    @State private var deliveryDate = Date()
    @State private var pickupWindow = false
    @State private var pickupStart = Date()
    @State private var pickupEnd = Date().addingTimeInterval(7200)
    @State private var deliveryWindow = false
    @State private var deliveryStart = Date()
    @State private var deliveryEnd = Date().addingTimeInterval(7200)
    @State private var equipment = "wedge3"
    @State private var vin = ""
    @State private var year = ""
    @State private var make = ""
    @State private var model = ""
    @State private var commodity = ""
    @State private var rate = ""
    @State private var loaded = ""
    @State private var deadhead = ""
    @State private var truckId = ""
    @State private var driverId = ""
    @State private var decodedVIN = ""
    @State private var missing = false

    private var rateCents: Int { Int(((Double(rate.replacingOccurrences(of: ",", with: ".")) ?? 0) * 100).rounded()) }
    private var trucks: [FleetUnit] { data.units.filter(\.isTruck) }

    var body: some View {
        NavigationStack {
            Form {
                if let lead {
                    Section(lang("directLead")) { Text("\(lead.pickup) → \(lead.delivery)") }
                }
                place(lang("origin"), city: $originCity, state: $originState)
                place(lang("destination"), city: $destCity, state: $destState)
                when(lang("pickup"), date: $pickupDate, window: $pickupWindow, start: $pickupStart, end: $pickupEnd)
                when(lang("delivery"), date: $deliveryDate, window: $deliveryWindow, start: $deliveryStart, end: $deliveryEnd)
                Section {
                    Picker(lang("equipment"), selection: $equipment) {
                        ForEach(FleetFormat.equipment, id: \.self) { Text(lang($0)).tag($0) }
                    }
                    TextField("\(lang("vin")) (\(lang("optional")))", text: $vin)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                    if !vin.isEmpty, decodedVIN == vin.uppercased() {
                        Label("NHTSA", systemImage: "checkmark.seal.fill").foregroundStyle(HD.success)
                    }
                    TextField(lang("year"), text: $year).keyboardType(.numberPad)
                    TextField(lang("make"), text: $make)
                    TextField(lang("model"), text: $model)
                    TextField("\(lang("commodity")) (\(lang("optional")))", text: $commodity)
                }
                Section(lang("rate")) {
                    TextField(lang("grossRate"), text: $rate).keyboardType(.decimalPad)
                    TextField(lang("loadedMiles"), text: $loaded).keyboardType(.numberPad)
                    TextField(lang("deadheadMiles"), text: $deadhead).keyboardType(.numberPad)
                    let rpm = FleetFormat.ratePerMile(rate: rateCents, loaded: Int(loaded) ?? 0, deadhead: Int(deadhead) ?? 0)
                    LabeledContent(lang("perMile")) {
                        Text(rpm > 0 ? FleetFormat.money(rpm, decimals: 2) : "—").font(.title2.bold().monospacedDigit()).foregroundStyle(HD.goldHighlight)
                    }
                }
                if !single {
                    Section {
                        Picker(lang("truck"), selection: $truckId) {
                            Text(lang("choose")).tag("")
                            ForEach(trucks.filter { !$0.inShop }) { Text("#\($0.unitNumber)").tag($0.id) }
                        }
                        Picker(lang("driver"), selection: $driverId) {
                            Text(lang("choose")).tag("")
                            Text(lang("meOwner")).tag(FleetFormat.owner)
                            ForEach(data.drivers) { Text($0.name).tag($0.id) }
                        }
                    }
                }
                FleetContactSection(contact: $contact, connected: data.sending?.any ?? false, lang: lang)
                Section {
                    if missing { Text(lang("required")).foregroundStyle(HD.danger) }
                    if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                    Button {
                        Task { await submit() }
                    } label: {
                        if store.isWorking { ProgressView().tint(.black) } else { Text(lang("save")) }
                    }
                    .buttonStyle(GoldButtonStyle())
                    .disabled(store.isWorking)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
            }
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(HDBackground())
            .navigationTitle(lang("newLoad"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang("cancel")) { dismiss() } } }
        }
        .onAppear {
            store.error = nil
            if let lead, commodity.isEmpty {
                commodity = lead.cargo
                contact = FleetContact(name: lead.contactName, email: lead.email, phone: lead.phone, lang: lead.lang)
            }
        }
        .onChange(of: truckId) { _, id in
            if let usual = trucks.first(where: { $0.id == id })?.driverId, !usual.isEmpty { driverId = usual }
        }
        .task(id: vin) {
            let value = vin.uppercased()
            guard value.count == 17, let decoded = try? await NHTSAVINDecoder().decode(vin: value), !Task.isCancelled else { return }
            year = decoded.year
            make = decoded.make
            model = decoded.model
            decodedVIN = value
        }
    }

    private func place(_ title: String, city: Binding<String>, state: Binding<String>) -> some View {
        Section(title) {
            TextField(lang("city"), text: city)
            TextField(lang("state"), text: state)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .onChange(of: state.wrappedValue) { _, value in
                    if value.count > 2 { state.wrappedValue = String(value.prefix(2)) }
                }
        }
    }

    private func when(_ title: String, date: Binding<Date>, window: Binding<Bool>, start: Binding<Date>, end: Binding<Date>) -> some View {
        Section(title) {
            DatePicker(lang("date"), selection: date, displayedComponents: .date)
            Toggle(lang("window"), isOn: window).tint(HD.gold)
            if window.wrappedValue {
                DatePicker(lang("from"), selection: start, displayedComponents: .hourAndMinute)
                DatePicker(lang("to"), selection: end, displayedComponents: .hourAndMinute)
            }
        }
    }

    private func submit() async {
        let truck = single ? trucks.first?.id ?? "" : truckId
        let usual = trucks.first?.driverId ?? ""
        let driver = single ? (usual.isEmpty ? FleetFormat.owner : usual) : driverId
        let places = [originCity, originState, destCity, destState].map { $0.trimmingCharacters(in: .whitespaces) }
        missing = places.contains("") || rateCents <= 0 || (Int(loaded) ?? 0) <= 0 || truck.isEmpty || driver.isEmpty
        guard !missing else { return }
        let time = { (on: Bool, date: Date) in on ? FleetFormat.string(date, "HH:mm") : "" }
        var fields: [String: Any] = [
            "originCity": places[0], "originState": places[1], "destCity": places[2], "destState": places[3],
            "pickupDate": FleetFormat.string(pickupDate, "yyyy-MM-dd"),
            "pickupStart": time(pickupWindow, pickupStart), "pickupEnd": time(pickupWindow, pickupEnd),
            "deliveryDate": FleetFormat.string(deliveryDate, "yyyy-MM-dd"),
            "deliveryStart": time(deliveryWindow, deliveryStart), "deliveryEnd": time(deliveryWindow, deliveryEnd),
            "equipment": equipment, "vin": vin.uppercased(), "year": year, "make": make, "model": model, "commodity": commodity,
            "rateCents": rateCents, "loadedMiles": Int(loaded) ?? 0, "deadheadMiles": Int(deadhead) ?? 0,
            "truckId": truck, "driverId": driver, "leadId": lead?.id ?? "",
        ]
        fields.merge(contact.fields) { $1 }
        if await store.act("createLoad", fields) { dismiss() }
    }
}

struct FleetUnitForm: View {
    let store: FleetStore
    let lang: FleetLang
    let data: FleetSnapshot
    @State var kind: String
    @Environment(\.dismiss) private var dismiss
    @State private var unitNumber = ""
    @State private var specs = ""
    @State private var driverId = ""

    var body: some View {
        NavigationStack {
            Form {
                Picker(lang("equipment"), selection: $kind) {
                    Text(lang("truck")).tag("truck")
                    Text(lang("trailer")).tag("trailer")
                }
                TextField(lang("unit"), text: $unitNumber).autocorrectionDisabled()
                TextField(lang("specs"), text: $specs)
                if kind == "truck" {
                    Picker(lang("defaultDriver"), selection: $driverId) {
                        Text("—").tag("")
                        Text(lang("meOwner")).tag(FleetFormat.owner)
                        ForEach(data.drivers) { Text($0.name).tag($0.id) }
                    }
                }
                if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                Button(lang("add")) {
                    Task {
                        if await store.act("addUnit", ["kind": kind, "unitNumber": unitNumber, "specs": specs, "driverId": driverId]) {
                            dismiss()
                        }
                    }
                }
                .buttonStyle(GoldButtonStyle())
                .disabled(unitNumber.trimmingCharacters(in: .whitespaces).isEmpty || store.isWorking)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            .scrollContentBackground(.hidden)
            .background(HDBackground())
            .navigationTitle(lang("addUnit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang("cancel")) { dismiss() } } }
        }
        .onAppear { store.error = nil }
        .presentationDetents([.medium, .large])
    }
}

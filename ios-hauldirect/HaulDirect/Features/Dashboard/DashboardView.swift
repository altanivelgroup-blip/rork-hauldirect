import SwiftUI

private enum FleetSheet: Identifiable {
    case newLoad(String)
    case invoice(String)
    case newUnit(String)
    case signoff(String)

    var id: String {
        switch self {
        case .newLoad(let leadId): "load-\(leadId)"
        case .invoice(let loadId): "invoice-\(loadId)"
        case .newUnit(let kind): "unit-\(kind)"
        case .signoff(let loadId): "sign-\(loadId)"
        }
    }
}

struct DashboardView: View {
    @State private var store = FleetStore()
    @AppStorage("hd.lang") private var lang: FleetLang = .device
    @Environment(\.scenePhase) private var scenePhase
    @State private var sheet: FleetSheet?
    @State private var fleetWanted = false
    @State private var truckFilter = ""
    @State private var driverFilter = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("Language", selection: $lang) {
                    Text("EN").tag(FleetLang.en)
                    Text("ES").tag(FleetLang.es)
                }
                .pickerStyle(.segmented)
                .frame(width: 130)
                .frame(maxWidth: .infinity, alignment: .trailing)

                if let error = store.error {
                    Label(lang(error), systemImage: "exclamationmark.triangle")
                        .font(.subheadline)
                        .foregroundStyle(HD.text)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(HD.danger.opacity(0.18), in: .rect(cornerRadius: 14))
                }

                if !store.isSignedIn {
                    FleetSignInView(store: store, lang: lang)
                } else if let data = store.snapshot {
                    content(data)
                } else {
                    ProgressView().tint(HD.gold).frame(maxWidth: .infinity).padding(.top, 80)
                }
            }
            .padding(18)
            .readableWidth()
        }
        .background(HDBackground())
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink {
                    MyQRCardView()
                } label: {
                    Label(lang("myCard"), systemImage: "qrcode")
                }
            }
            if store.isSignedIn {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(lang("signOut"), systemImage: "rectangle.portrait.and.arrow.right") { store.signOut() }
                }
            }
        }
        .refreshable { await store.reload() }
        .task(id: "\(store.isSignedIn)-\(scenePhase == .active)") {
            while store.isSignedIn, scenePhase == .active, !Task.isCancelled {
                if !store.isWorking { await store.reload() }
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .newLoad(let leadId):
                if let data = store.snapshot {
                    FleetLoadForm(store: store, lang: lang, data: data, single: !isFleet(data), lead: data.leads?.first { $0.id == leadId })
                }
            case .invoice(let loadId):
                FleetInvoiceView(store: store, lang: lang, loadId: loadId)
            case .newUnit(let kind):
                if let data = store.snapshot {
                    FleetUnitForm(store: store, lang: lang, data: data, kind: kind)
                }
            case .signoff(let loadId):
                FleetSignoffView(store: store, lang: lang, loadId: loadId)
            }
        }
        .sensoryFeedback(.success, trigger: store.snapshot?.loads.map(\.status).joined()) { old, new in
            old != nil && new != nil && old != new
        }
    }

    private var title: String {
        guard store.isSignedIn, let data = store.snapshot else { return lang("entry") }
        if data.me.role != "owner" { return lang("myLoads") }
        return lang(isFleet(data) ? "fleetDispatch" : "myRig")
    }

    private func isFleet(_ data: FleetSnapshot) -> Bool {
        let count = data.units.filter(\.isTruck).count
        return count >= 2 || (fleetWanted && count >= 1)
    }

    @ViewBuilder
    private func content(_ data: FleetSnapshot) -> some View {
        let owner = data.me.role == "owner"
        let trucks = data.units.filter(\.isTruck)
        let fleet = isFleet(data)
        let loads = data.loads.filter {
            (!fleet || truckFilter.isEmpty || $0.truckId == truckFilter) && (!fleet || driverFilter.isEmpty || $0.driverId == driverFilter)
        }
        let done = loads.filter(\.isDelivered).reversed()

        if let kpis = data.kpis {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible())], spacing: 10) {
                kpi(lang("activeLoads"), "\(kpis.activeLoads)")
                kpi(lang("availableTrucks"), "\(kpis.availableTrucks)")
                kpi(lang("gross30"), FleetFormat.money(kpis.gross30Cents))
                kpi(lang("avgRpm"), kpis.avgRatePerMileCents > 0 ? FleetFormat.money(kpis.avgRatePerMileCents, decimals: 2) : "—")
            }
        }

        if owner {
            if trucks.isEmpty {
                VStack(spacing: 10) {
                    Image(systemName: "truck.box").font(.largeTitle).foregroundStyle(HD.gold)
                    Text(lang("setupTitle")).font(.title3.bold()).foregroundStyle(HD.text)
                    Text(lang("setupBody")).font(.subheadline).foregroundStyle(HD.silver).multilineTextAlignment(.center)
                    Button(lang("addTruck"), systemImage: "plus") { sheet = .newUnit("truck") }
                        .buttonStyle(GoldButtonStyle())
                }
                .frame(maxWidth: .infinity)
                .hdCard()
            } else {
                Button(lang("createLoad"), systemImage: "plus") { sheet = .newLoad("") }
                    .buttonStyle(GoldButtonStyle())
            }

            if !fleet, !trucks.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    SectionHeader(title: lang("myEquipment"), symbol: "truck.box")
                    ForEach(data.units) { unitRow($0) }
                    HStack {
                        smallButton(lang("trailer"), "plus") { sheet = .newUnit("trailer") }
                        smallButton(lang("addTruck"), "plus") {
                            fleetWanted = true
                            sheet = .newUnit("truck")
                        }
                    }
                }
                .hdCard()
            }

            if fleet {
                if trucks.count < 2 {
                    Button(lang("backToRig")) { fleetWanted = false }.font(.footnote).tint(HD.silver)
                }
                HStack {
                    Picker(lang("truck"), selection: $truckFilter) {
                        Text(lang("allTrucks")).tag("")
                        ForEach(trucks) { Text("#\($0.unitNumber)").tag($0.id) }
                    }
                    Spacer()
                    Picker(lang("driver"), selection: $driverFilter) {
                        Text(lang("allDrivers")).tag("")
                        Text(lang("meOwner")).tag(FleetFormat.owner)
                        ForEach(data.drivers) { Text($0.name).tag($0.id) }
                    }
                }
                .tint(HD.goldHighlight)
            }
        }

        ForEach(data.leads ?? []) { leadCard($0, hasTruck: !trucks.isEmpty) }

        SectionHeader(title: lang("board"), symbol: "shippingbox")
        let active = loads.filter { !$0.isDelivered }
        if active.isEmpty {
            Text(lang("noLoads")).font(.subheadline).foregroundStyle(HD.silver).frame(maxWidth: .infinity, alignment: .leading).hdCard()
        }
        ForEach(active) { loadCard($0, data: data, fleet: fleet) }

        if !done.isEmpty {
            SectionHeader(title: lang("delivered_list"), symbol: "checkmark.seal")
            ForEach(Array(done)) { loadCard($0, data: data, fleet: fleet) }
        }

        if owner, fleet {
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: lang("roster"), symbol: "list.bullet.rectangle")
                ForEach(data.units) { unitRow($0) }
                smallButton(lang("addUnit"), "plus") { sheet = .newUnit("truck") }
            }
            .hdCard()
        }
    }

    private func kpi(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(HD.silver).lineLimit(1).minimumScaleFactor(0.8)
            Text(value).font(.title2.bold().monospacedDigit()).foregroundStyle(HD.text).lineLimit(1).minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .hdCard(padding: 12)
    }

    private func smallButton(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(title, systemImage: symbol, action: action)
            .font(.subheadline.weight(.semibold))
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
            .tint(HD.gold)
    }

    private func unitRow(_ unit: FleetUnit) -> some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(lang(unit.kind)) #\(unit.unitNumber)").font(.subheadline.weight(.semibold)).foregroundStyle(HD.text)
                Text(unit.specs.isEmpty ? "—" : unit.specs).font(.caption).foregroundStyle(HD.silver)
                pill(lang(unit.inShop ? "maintenance" : unit.onLoad ? "onLoad" : "available"),
                     unit.inShop ? HD.danger : unit.onLoad ? HD.goldHighlight : HD.success)
            }
            Spacer()
            smallButton(lang(unit.inShop ? "toAvailable" : "toShop"), unit.inShop ? "checkmark" : "wrench.and.screwdriver") {
                Task { await store.act("unitStatus", ["id": unit.id, "status": unit.inShop ? "available" : "maintenance"]) }
            }
            .disabled(store.isWorking)
        }
    }

    private func pill(_ text: String, _ tint: Color) -> some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .foregroundStyle(tint)
            .background(tint.opacity(0.16), in: .capsule)
    }

    private func driverName(_ id: String, _ data: FleetSnapshot) -> String {
        id == FleetFormat.owner ? lang("meOwner") : data.drivers.first { $0.id == id }?.name ?? "—"
    }

    private func loadCard(_ load: FleetLoad, data: FleetSnapshot, fleet: Bool) -> some View {
        let owner = data.me.role == "owner"
        let truck = data.units.first { $0.id == load.truckId }
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(load.reference).font(.caption.monospaced()).foregroundStyle(HD.silver)
                Spacer()
                pill(lang(load.status), load.isDelivered ? HD.success : load.status == "booked" ? HD.silver : HD.goldHighlight)
            }
            Text(load.route).font(.title3.weight(.semibold)).foregroundStyle(HD.text)
            Text("\(load.pickupDate) \(window(load.pickupStart, load.pickupEnd)) → \(load.deliveryDate) \(window(load.deliveryStart, load.deliveryEnd))")
                .font(.caption).foregroundStyle(HD.silver)
            VStack(alignment: .leading, spacing: 2) {
                Text(!load.vehicle.isEmpty ? load.vehicle : !load.commodity.isEmpty ? load.commodity : lang(load.equipment))
                    .font(.subheadline).foregroundStyle(HD.text)
                Text(load.vin.isEmpty ? lang(load.equipment) : load.vin).font(.caption.monospaced()).foregroundStyle(HD.silver)
            }
            if owner, fleet, !load.isDelivered {
                HStack {
                    Picker(lang("truck"), selection: Binding(get: { load.truckId }, set: { id in
                        Task { await store.act("assign", ["id": load.id, "truckId": id, "driverId": load.driverId]) }
                    })) {
                        ForEach(data.units.filter { $0.isTruck && (!$0.inShop || $0.id == load.truckId) }) { Text("#\($0.unitNumber)").tag($0.id) }
                    }
                    Picker(lang("driver"), selection: Binding(get: { load.driverId }, set: { id in
                        Task { await store.act("assign", ["id": load.id, "truckId": load.truckId, "driverId": id]) }
                    })) {
                        Text(lang("meOwner")).tag(FleetFormat.owner)
                        ForEach(data.drivers) { Text($0.name).tag($0.id) }
                    }
                }
                .tint(HD.goldHighlight)
                .disabled(store.isWorking)
            } else {
                Label("#\(truck?.unitNumber ?? "—") · \(driverName(load.driverId, data))", systemImage: "truck.box")
                    .font(.subheadline).foregroundStyle(HD.silver)
            }
            if owner {
                HStack(alignment: .firstTextBaseline) {
                    Text(FleetFormat.money(load.rateCents)).font(.title3.bold().monospacedDigit()).foregroundStyle(HD.text)
                    Spacer()
                    Text("\(FleetFormat.money(FleetFormat.ratePerMile(rate: load.rateCents, loaded: load.loadedMiles, deadhead: load.deadheadMiles), decimals: 2))/mi")
                        .font(.subheadline.monospacedDigit()).foregroundStyle(HD.goldHighlight)
                }
                HStack {
                    if let invoice = data.invoices?.first(where: { $0.loadId == load.id }) {
                        pill(lang(invoice.status), invoice.status == "paid" ? HD.success : invoice.status == "overdue" ? HD.danger : HD.goldHighlight)
                    }
                    Spacer()
                    smallButton(lang("invoice"), "doc.text") { sheet = .invoice(load.id) }
                }
            }
            if !load.isDelivered {
                Button(lang("next_\(load.status)")) {
                    Task { await store.act("advance", ["id": load.id, "from": load.status]) }
                }
                .buttonStyle(GoldButtonStyle())
                .disabled(store.isWorking)
            }
            Button {
                sheet = .signoff(load.id)
            } label: {
                Label(lang("bol"), systemImage: "signature")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .overlay(Capsule().strokeBorder(HD.hairline, lineWidth: 1))
                    .contentShape(.capsule)
            }
            .buttonStyle(PressableStyle())
            .foregroundStyle(HD.goldHighlight)
        }
        .hdCard()
    }

    private func leadCard(_ lead: FleetLead, hasTruck: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            pill("\(lang("directLead")) · \(lang("pending"))", HD.goldHighlight)
            Text("\(lead.pickup) → \(lead.delivery)").font(.headline).foregroundStyle(HD.text)
            Text(lead.cargo).font(.subheadline).foregroundStyle(HD.text)
            Text([lead.contactName, lead.phone, lead.email].filter { !$0.isEmpty }.joined(separator: " · "))
                .font(.caption).foregroundStyle(HD.silver)
                .textSelection(.enabled)
            HStack {
                smallButton(lang("book"), "checkmark") { sheet = hasTruck ? .newLoad(lead.id) : .newUnit("truck") }
                smallButton(lang("dismiss"), "xmark") { Task { await store.act("dismissLead", ["id": lead.id]) } }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .hdCard()
    }

    private func window(_ start: String, _ end: String) -> String {
        [start, end].filter { !$0.isEmpty }.joined(separator: "–")
    }
}

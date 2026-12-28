import SwiftUI

struct FleetContactSection: View {
    @Binding var contact: FleetContact
    let connected: Bool
    let lang: FleetLang
    @State private var explain = false

    var body: some View {
        Section(lang("shipper")) {
            TextField(lang("shipperName"), text: $contact.name).textContentType(.name)
            TextField(lang("shipperEmail"), text: $contact.email)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            TextField(lang("shipperPhone"), text: $contact.phone)
                .textContentType(.telephoneNumber)
                .keyboardType(.phonePad)
            Picker(lang("shipperLang"), selection: $contact.lang) {
                Text("English").tag("en")
                Text("Español").tag("es")
            }
            Toggle(isOn: Binding(get: { contact.autoSend }, set: { on in
                if connected { contact.autoSend = on } else { explain = true }
            })) {
                VStack(alignment: .leading) {
                    Text(lang("autoSend"))
                    if !connected { Text(lang("notConnected")).font(.caption).foregroundStyle(HD.silver) }
                }
            }
            .tint(HD.gold)
            if explain { Text(lang("autoSendOff")).font(.footnote).foregroundStyle(HD.silver) }
        }
    }
}

struct FleetInvoiceView: View {
    let store: FleetStore
    let lang: FleetLang
    let loadId: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var contact = FleetContact()
    @State private var note = ""

    private var load: FleetLoad? { store.snapshot?.loads.first { $0.id == loadId } }
    private var invoice: FleetInvoice? { store.snapshot?.invoices?.first { $0.loadId == loadId } }
    private var sending: FleetSending { store.snapshot?.sending ?? FleetSending(email: false, sms: false) }

    var body: some View {
        NavigationStack {
            Form {
                if let load {
                    Section {
                        Text("\(load.reference) · \(load.route)").font(.footnote).foregroundStyle(HD.silver)
                        if let invoice {
                            LabeledContent(invoice.number) { Text(lang(invoice.status)).foregroundStyle(tint(invoice.status)) }
                            Text(FleetFormat.money(invoice.amountCents, decimals: 2)).font(.title.bold().monospacedDigit())
                            LabeledContent(lang("due"), value: invoice.dueDate)
                        } else if load.isDelivered {
                            Button(lang("createInvoice")) { Task { await store.act("createInvoice", ["id": loadId]) } }
                        }
                    }
                }
                if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                if !note.isEmpty { Text(note).foregroundStyle(HD.success) }
                FleetContactSection(contact: $contact, connected: sending.any, lang: lang)
                Section {
                    Button(lang("saveContact"), systemImage: "person.crop.circle.badge.checkmark") {
                        Task { if await save() { note = lang("saved") } }
                    }
                }
                if let invoice { actions(invoice) }
            }
            .disabled(store.isWorking)
            .tint(HD.goldHighlight)
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(HDBackground())
            .navigationTitle(lang("invoice"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
        }
        .onAppear {
            store.error = nil
            contact = load?.contact ?? FleetContact()
        }
    }

    @ViewBuilder
    private func actions(_ invoice: FleetInvoice) -> some View {
        Section {
            Button(lang("sendEmail"), systemImage: "envelope") { Task { await send("email", reminder: false) } }
            Button(lang("sendSms"), systemImage: "message") { Task { await send("sms", reminder: false) } }
        } footer: {
            if !sending.any { Text(lang("autoSendOff")) }
        }
        if invoice.status != "paid" {
            Section(lang("reminder")) {
                Button(lang("sendEmail"), systemImage: "bell") { Task { await send("email", reminder: true) } }
                Button(lang("sendSms"), systemImage: "bell.badge") { Task { await send("sms", reminder: true) } }
            }
        }
        Section {
            if let url = URL(string: invoice.url) {
                if let preview = URL(string: invoice.url + "?preview=1") {
                    Link(destination: preview) { Label(lang("viewInvoice"), systemImage: "doc.text") }
                }
                ShareLink(item: url) { Label(lang("shareCard"), systemImage: "square.and.arrow.up") }
            }
            if invoice.status != "paid" {
                Button(lang("markPaid"), systemImage: "checkmark.seal") { Task { await store.act("markPaid", ["id": invoice.id]) } }
            }
        }
        Section(lang("timeline")) {
            ForEach(Array(invoice.events.reversed().enumerated()), id: \.offset) { _, event in
                VStack(alignment: .leading, spacing: 2) {
                    Text(lang("ev_\(event.type)")).font(.subheadline.weight(.semibold))
                    Text([when(event.at), event.to].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(HD.silver)
                }
            }
        }
    }

    private func tint(_ status: String) -> Color {
        status == "paid" ? HD.success : status == "overdue" ? HD.danger : HD.goldHighlight
    }

    private func when(_ iso: String) -> String {
        let style = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        guard let date = try? style.parse(iso) else { return iso }
        return date.formatted(.dateTime.month().day().hour().minute().locale(Locale(identifier: lang == .es ? "es_US" : "en_US")))
    }

    private func save() async -> Bool {
        var fields = contact.fields
        fields["id"] = loadId
        return await store.act("saveContact", fields)
    }

    private func send(_ channel: String, reminder: Bool) async {
        note = ""
        // Saved first, so the message is written in the shipper's language.
        guard await save(), let invoice else { return }
        let to = channel == "email" ? contact.email : contact.phone.filter { $0.isNumber || $0 == "+" }
        let connected = channel == "email" ? sending.email : sending.sms
        var fields: [String: Any] = ["id": invoice.id, "channel": channel, "reminder": reminder, "opened": !connected]
        // With no recipient the server answers with what's missing.
        if connected || to.isEmpty {
            await store.act("sendInvoice", fields)
            return
        }
        let message = reminder ? invoice.reminder : invoice.message
        let encode = { (text: String) in text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }
        let link = channel == "email"
            ? "mailto:\(to)?subject=\(encode(message.subject))&body=\(encode(message.body))"
            : "sms:\(to)&body=\(encode(message.body))"
        guard let url = URL(string: link) else { return }
        fields["opened"] = true
        openURL(url) { accepted in
            Task {
                if accepted {
                    await store.act("sendInvoice", fields)
                } else {
                    store.error = "retry"
                }
            }
        }
    }
}

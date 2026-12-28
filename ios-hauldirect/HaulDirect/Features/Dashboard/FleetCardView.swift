import CoreImage.CIFilterBuiltins
import Photos
import PhotosUI
import SwiftUI

/// The carrier's digital business card. Its QR opens the public page where shippers request loads.
struct MyQRCardView: View {
    @State private var store = FleetStore()
    @AppStorage("hd.lang") private var lang: FleetLang = .device
    @State private var editing = false
    @State private var logo: PhotosPickerItem?
    @State private var contactFile: URL?
    @State private var note = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                if !store.isSignedIn {
                    FleetSignInView(store: store, lang: lang)
                } else if let data = store.snapshot {
                    if let card = data.profile {
                        businessCard(card)
                        actions(card, owner: data.me.role == "owner")
                    } else if data.me.role == "owner" {
                        Image(systemName: "qrcode").font(.system(size: 52)).foregroundStyle(HD.gold).padding(.top, 40)
                        Button(lang("saveCard")) { editing = true }.buttonStyle(GoldButtonStyle())
                    } else {
                        Text(lang("noCard")).foregroundStyle(HD.silver)
                    }
                } else {
                    ProgressView().tint(HD.gold).padding(.top, 80)
                }
            }
            .padding(18)
            .readableWidth(520)
        }
        .background(HDBackground())
        .navigationTitle(lang("myCard"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .task(id: store.isSignedIn) { await store.reload() }
        .task(id: store.snapshot?.profile.map { "\($0.slug)-\($0.companyName)-\($0.phone)-\($0.email)" }) { await fetchContact() }
        .refreshable { await store.reload() }
        .sheet(isPresented: $editing) {
            FleetCardForm(store: store, lang: lang, card: store.snapshot?.profile)
        }
        .onChange(of: logo) { _, item in
            guard let item else { return }
            Task { await upload(item) }
        }
    }

    private func businessCard(_ card: CarrierProfile) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                AsyncImage(url: URL(string: card.logoUrl)) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Text(card.companyName.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased())
                        .font(.title3.weight(.black))
                        .foregroundStyle(.black)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(HD.goldGradient)
                }
                .frame(width: 56, height: 56)
                .clipShape(.circle)
                VStack(alignment: .leading) {
                    Text(card.companyName).font(.title2.bold()).foregroundStyle(HD.text)
                    if !card.driverName.isEmpty { Text(card.driverName).font(.subheadline).foregroundStyle(HD.silver) }
                }
            }
            LazyVGrid(columns: [GridItem(.flexible(), alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)], spacing: 10) {
                item("USDOT", card.usdot)
                item("MC", card.mc)
                item(lang("fleetSize"), card.fleetSize > 0 ? "\(card.fleetSize)" : "")
                item(lang("equipmentSpecs"), card.equipment)
            }
            if !card.insurance.isEmpty {
                Label(card.insurance, systemImage: "checkmark.shield").font(.footnote.weight(.semibold)).foregroundStyle(HD.goldHighlight)
            }
            if !(card.usdot + card.mc + card.insurance).isEmpty {
                HStack {
                    Text(lang("selfReported")).foregroundStyle(HD.silver)
                    if !card.usdot.isEmpty, let safer = URL(string: "https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=\(card.usdot)") {
                        Link(lang("lookupDot"), destination: safer).tint(HD.goldHighlight)
                    }
                }
                .font(.caption)
            }
            if let qr = qrImage(card.url) {
                Image(uiImage: qr)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 210, height: 210)
                    .background(.white)
                    .clipShape(.rect(cornerRadius: 14))
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("QR \(card.url)")
            }
        }
        .padding(20)
        .background(HD.canvas, in: .rect(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).strokeBorder(HD.gold.opacity(0.7), lineWidth: 1))
    }

    @ViewBuilder
    private func item(_ label: String, _ value: String) -> some View {
        if !value.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption2.weight(.semibold)).textCase(.uppercase).foregroundStyle(HD.goldHighlight)
                Text(value).font(.subheadline.weight(.semibold)).foregroundStyle(HD.text)
            }
        }
    }

    @ViewBuilder
    private func actions(_ card: CarrierProfile, owner: Bool) -> some View {
        Button(lang("saveQr"), systemImage: "square.and.arrow.down") { Task { await saveQR(card.url) } }
            .buttonStyle(GoldButtonStyle())
        if !note.isEmpty { Text(note).font(.subheadline.weight(.semibold)).foregroundStyle(HD.text) }
        VStack(spacing: 16) {
            if let contactFile {
                ShareLink(item: contactFile) { Label(lang("saveContactFile"), systemImage: "person.crop.circle.badge.plus") }
            }
            if let url = URL(string: card.url) {
                ShareLink(item: url) { Label(lang("shareCard"), systemImage: "square.and.arrow.up") }
            }
            if owner {
                Button(lang("editCard"), systemImage: "pencil") { editing = true }
                PhotosPicker(selection: $logo, matching: .images) { Label(lang("addLogo"), systemImage: "photo") }
            }
        }
        .font(.subheadline.weight(.semibold))
        .tint(HD.goldHighlight)
        .frame(maxWidth: .infinity)
        .hdCard()
    }

    private func qrImage(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        // A white quiet zone keeps the saved image scannable.
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 24, y: 24))
        let framed = scaled.composited(over: CIImage(color: .white).cropped(to: scaled.extent.insetBy(dx: -96, dy: -96)))
        guard let image = CIContext().createCGImage(framed, from: framed.extent) else { return nil }
        return UIImage(cgImage: image)
    }

    private func saveQR(_ url: String) async {
        guard let image = qrImage(url) else { return }
        do {
            try await PHPhotoLibrary.shared().performChanges { @Sendable in
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }
            note = lang("saved")
        } catch {
            note = lang == .es ? "Permita guardar en Fotos en Ajustes." : "Allow adding to Photos in Settings."
        }
    }

    private func fetchContact() async {
        contactFile = nil
        guard let card = store.snapshot?.profile,
              let url = URL(string: "\(FleetStore.base)/api/public/card/\(card.slug)?vcf=1"),
              let (data, response) = try? await URLSession.shared.data(from: url),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return }
        let file = URL.temporaryDirectory.appending(path: "\(card.slug).vcf")
        do {
            try data.write(to: file, options: .atomic)
            contactFile = file
        } catch {
            note = lang("retry")
        }
    }

    private func upload(_ item: PhotosPickerItem) async {
        defer { logo = nil }
        guard let data = try? await item.loadTransferable(type: Data.self), let source = UIImage(data: data) else {
            note = lang("retry")
            return
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let jpeg = UIGraphicsImageRenderer(size: CGSize(width: 512, height: 512), format: format).jpegData(withCompressionQuality: 0.85) { context in
            UIColor.white.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 512, height: 512))
            let ratio = max(512 / source.size.width, 512 / source.size.height)
            let size = CGSize(width: source.size.width * ratio, height: source.size.height * ratio)
            source.draw(in: CGRect(x: (512 - size.width) / 2, y: (512 - size.height) / 2, width: size.width, height: size.height))
        }
        _ = await store.uploadLogo(jpeg)
    }
}

private struct FleetCardForm: View {
    let store: FleetStore
    let lang: FleetLang
    let card: CarrierProfile?
    @Environment(\.dismiss) private var dismiss
    @State private var values: [String: String] = [:]

    private let fields = [
        ("companyName", "company"), ("driverName", "driverName"), ("phone", "phone"), ("email", "shipperEmail"),
        ("usdot", "USDOT"), ("mc", "MC"), ("insurance", "insurance"), ("equipment", "equipmentSpecs"), ("paymentLink", "paymentLink"),
    ]

    var body: some View {
        NavigationStack {
            Form {
                ForEach(fields, id: \.0) { key, label in
                    Section(lang(label)) {
                        TextField(lang(label), text: Binding(get: { values[key] ?? "" }, set: { values[key] = $0 }))
                            .keyboardType(key == "email" ? .emailAddress : key == "paymentLink" ? .URL : key == "phone" ? .phonePad : .default)
                            .textInputAutocapitalization(key == "email" || key == "paymentLink" ? .never : .words)
                            .autocorrectionDisabled()
                    }
                }
                if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                Button(lang("saveCard")) {
                    Task { if await store.act("saveProfile", values) { dismiss() } }
                }
                .buttonStyle(GoldButtonStyle())
                .disabled(store.isWorking)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            .scrollContentBackground(.hidden)
            .background(HDBackground())
            .navigationTitle(lang("editCard"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang("cancel")) { dismiss() } } }
        }
        .onAppear {
            store.error = nil
            guard let card, values.isEmpty else { return }
            values = [
                "companyName": card.companyName, "driverName": card.driverName, "phone": card.phone, "email": card.email,
                "usdot": card.usdot, "mc": card.mc, "insurance": card.insurance, "equipment": card.equipment, "paymentLink": card.paymentLink,
            ]
        }
    }
}

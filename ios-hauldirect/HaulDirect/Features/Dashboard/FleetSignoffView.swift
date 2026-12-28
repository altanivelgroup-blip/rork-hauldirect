import PhotosUI
import SwiftUI

struct FleetSignoffView: View {
    let store: FleetStore
    let lang: FleetLang
    let loadId: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                if let load = store.snapshot?.loads.first(where: { $0.id == loadId }) {
                    VStack(alignment: .leading, spacing: 14) {
                        Text("\(load.reference) · \(load.route)").font(.subheadline).foregroundStyle(HD.silver)
                        if let error = store.error { Text(lang(error)).foregroundStyle(HD.danger) }
                        SignoffSection(store: store, lang: lang, load: load, phase: .pickup)
                        SignoffSection(store: store, lang: lang, load: load, phase: .delivery)
                    }
                    .padding(18)
                    .readableWidth()
                }
            }
            .background(HDBackground())
            .navigationTitle(lang("bol"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("OK") { dismiss() } } }
        }
        .onAppear { store.error = nil }
    }
}

private struct SignoffSection: View {
    let store: FleetStore
    let lang: FleetLang
    let load: FleetLoad
    let phase: FleetPhase

    @State private var picked: PhotosPickerItem?
    @State private var name = ""
    @State private var strokes: [[CGPoint]] = []
    @State private var drawing = false
    @State private var padSize = CGSize(width: 300, height: 120)
    @State private var needsSignature = false

    private var data: FleetSignoff { phase == .pickup ? load.pickup : load.delivery }
    private var locked: Bool { phase == .delivery && load.status != "in_transit" && load.status != "delivered" }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang(phase.rawValue)).font(.headline).foregroundStyle(HD.text)
            if locked {
                Text(lang("deliveryLocked")).font(.subheadline).foregroundStyle(HD.silver)
            } else {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                    ForEach(data.photos) { photo in
                        PrivateImage(store: store, loadId: load.id, fileKey: photo.key, fill: true)
                            .frame(height: 96)
                            .clipShape(.rect(cornerRadius: 12))
                    }
                    if data.signedAt.isEmpty, data.photos.count < 12 {
                        PhotosPicker(selection: $picked, matching: .images) {
                            VStack(spacing: 6) {
                                if store.isWorking { ProgressView() } else { Image(systemName: "camera") }
                                Text(lang("addPhoto")).font(.caption.weight(.semibold))
                            }
                            .foregroundStyle(HD.goldHighlight)
                            .frame(maxWidth: .infinity, minHeight: 96)
                            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(HD.gold.opacity(0.6), style: StrokeStyle(lineWidth: 1, dash: [5])))
                        }
                        .disabled(store.isWorking)
                    }
                }
                if !data.signedAt.isEmpty {
                    Label("\(lang("signedBy")) \(data.signerName) · \(signedDate)", systemImage: "checkmark.seal.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(HD.success)
                    PrivateImage(store: store, loadId: load.id, fileKey: data.signatureKey, fill: false)
                        .frame(width: 240, height: 80)
                        .background(HD.text, in: .rect(cornerRadius: 10))
                } else {
                    TextField(lang("signerName"), text: $name)
                        .padding(12)
                        .background(HD.canvas, in: .rect(cornerRadius: 14))
                    pad
                    if needsSignature { Text(lang("needSignature")).font(.footnote).foregroundStyle(HD.danger) }
                    HStack {
                        Button(lang("clear")) { strokes = [] }.buttonStyle(.bordered).buttonBorderShape(.capsule).tint(HD.gold)
                        Button(lang("sign")) { Task { await sign() } }
                            .buttonStyle(GoldButtonStyle())
                            .disabled(store.isWorking)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .hdCard()
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                defer { picked = nil }
                guard let raw = try? await item.loadTransferable(type: Data.self), let jpeg = resized(raw) else {
                    store.error = "retry"
                    return
                }
                _ = await store.upload(loadId: load.id, phase: phase, kind: "photo", signerName: "", file: jpeg)
            }
        }
    }

    private var signedDate: String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return parser.date(from: data.signedAt)?.formatted(date: .abbreviated, time: .shortened) ?? data.signedAt
    }

    private var pad: some View {
        Canvas { context, _ in
            for stroke in strokes {
                var path = Path()
                path.addLines(stroke)
                context.stroke(path, with: .color(HD.canvas), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            }
        }
        .frame(height: 120)
        .background(HD.text, in: .rect(cornerRadius: 14))
        .onGeometryChange(for: CGSize.self) { $0.size } action: { padSize = $0 }
        .contentShape(.rect)
        .highPriorityGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    if !drawing {
                        strokes.append([])
                        drawing = true
                    }
                    strokes[strokes.count - 1].append(value.location)
                }
                .onEnded { _ in drawing = false }
        )
        .accessibilityLabel(lang("signature"))
    }

    private func sign() async {
        needsSignature = name.trimmingCharacters(in: .whitespaces).count < 2 || !strokes.contains { $0.count > 3 }
        guard !needsSignature else { return }
        let png = UIGraphicsImageRenderer(size: padSize).pngData { context in
            let cg = context.cgContext
            cg.setStrokeColor(UIColor(HD.canvas).cgColor)
            cg.setLineWidth(2.5)
            cg.setLineCap(.round)
            cg.setLineJoin(.round)
            for stroke in strokes where !stroke.isEmpty {
                cg.addLines(between: stroke)
                cg.strokePath()
            }
        }
        _ = await store.upload(loadId: load.id, phase: phase, kind: "signature", signerName: name, file: png)
    }

    /// JPEG no larger than 1600 px on the long side.
    private func resized(_ raw: Data) -> Data? {
        guard let image = UIImage(data: raw) else { return nil }
        let scale = min(1, 1600 / max(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.8) { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}

private struct PrivateImage: View {
    let store: FleetStore
    let loadId: String
    let fileKey: String
    let fill: Bool
    @State private var image: UIImage?

    var body: some View {
        Color.clear
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().aspectRatio(contentMode: fill ? .fill : .fit)
                } else {
                    ProgressView()
                }
            }
            .clipped()
            .task(id: fileKey) {
                if let data = await store.file(loadId: loadId, key: fileKey) { image = UIImage(data: data) }
            }
    }
}

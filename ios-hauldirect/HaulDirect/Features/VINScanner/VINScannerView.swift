import AVFoundation
import SwiftUI

struct VINScanResult {
    let vin: String
    let vehicle: DecodedVehicle?
}

@Observable
final class VINScannerModel {
    enum CameraState: Equatable {
        case checking
        case running
        case denied
        case unavailable
    }

    enum Phase: Equatable {
        case scanning
        case manual
        case decoding(String)
        case decoded(DecodedVehicle)
        case decodeFailed(vin: String, message: String)
    }

    var camera: CameraState = .checking
    var phase: Phase = .scanning
    var torchOn = false
    var manualVIN = ""
    var foundCount = 0

    let controller = VINCaptureController()
    private let decoder = NHTSAVINDecoder()

    init() {
        controller.onVINFound = { [weak self] vin in
            self?.handleFound(vin)
        }
    }

    func start() async {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            startSession()
        case .notDetermined:
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            if granted { startSession() } else { camera = .denied; phase = .manual }
        default:
            camera = .denied
            phase = .manual
        }
    }

    private func startSession() {
        controller.start { [weak self] result in
            guard let model = self else { return }
            let started: Bool
            switch result {
            case .success: started = true
            case .failure: started = false
            }
            Task { @MainActor in
                if started {
                    model.camera = .running
                } else {
                    model.camera = .unavailable
                    model.phase = .manual
                }
            }
        }
    }

    func stop() {
        if torchOn { controller.setTorch(false) }
        controller.stop()
    }

    func toggleTorch() {
        torchOn.toggle()
        controller.setTorch(torchOn)
    }

    func rescan() {
        phase = camera == .running ? .scanning : .manual
        controller.resumeScanning()
    }

    func showManual() {
        phase = .manual
    }

    func submitManual() {
        let vin = VINValidator.normalize(manualVIN)
        guard VINValidator.isWellFormed(vin) else { return }
        decode(vin)
    }

    private func handleFound(_ vin: String) {
        guard phase == .scanning else { return }
        foundCount += 1
        decode(vin)
    }

    private func decode(_ vin: String) {
        phase = .decoding(vin)
        Task {
            do {
                let vehicle = try await decoder.decode(vin: vin)
                if case .decoding(let current) = phase, current == vin { phase = .decoded(vehicle) }
            } catch {
                if case .decoding(let current) = phase, current == vin {
                    phase = .decodeFailed(vin: vin, message: error.localizedDescription)
                }
            }
        }
    }
}

struct VINScannerView: View {
    let onUse: (VINScanResult) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var model = VINScannerModel()
    @State private var scanLine = false
    @FocusState private var manualFocused: Bool

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            cameraLayer
            VStack(spacing: 0) {
                topBar
                if model.camera == .running {
                    Text("Align the VIN inside the frame")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .shadow(radius: 6)
                        .padding(.top, 18)
                    scanFrame
                        .padding(.top, 24)
                } else {
                    cameraMessage
                }
                Spacer(minLength: 12)
                bottomPanel
            }
        }
        .task { await model.start() }
        .onDisappear { model.stop() }
        .sensoryFeedback(.success, trigger: model.foundCount)
        .statusBarHidden(false)
    }

    // MARK: Camera

    @ViewBuilder
    private var cameraLayer: some View {
        if model.camera == .running {
            CameraPreview(session: model.controller.session)
                .ignoresSafeArea()
                .overlay(
                    LinearGradient(colors: [.black.opacity(0.55), .clear, .clear, .black.opacity(0.7)], startPoint: .top, endPoint: .bottom)
                        .ignoresSafeArea()
                )
        } else {
            HDBackground()
        }
    }

    private var topBar: some View {
        HStack {
            CircleIconButton(symbol: "xmark", label: "Close") { dismiss() }
            Spacer()
            Text("Scan VIN")
                .font(.headline)
                .foregroundStyle(.white)
            Spacer()
            if model.camera == .running && model.controller.hasTorch {
                CircleIconButton(symbol: model.torchOn ? "flashlight.on.fill" : "flashlight.off.fill", label: "Flashlight") {
                    model.toggleTorch()
                }
            } else {
                Color.clear.frame(width: 44, height: 44)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
    }

    private var scanFrame: some View {
        GeometryReader { geo in
            let width = min(geo.size.width - 48, 560)
            let height = width * 0.42
            ZStack {
                ScanBrackets()
                    .stroke(HD.goldGradient, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .frame(width: width, height: height)
                    .shadow(color: HD.gold.opacity(0.5), radius: 8)
                if model.phase == .scanning {
                    Rectangle()
                        .fill(LinearGradient(colors: [.clear, HD.goldHighlight, .clear], startPoint: .leading, endPoint: .trailing))
                        .frame(width: width - 16, height: 2)
                        .shadow(color: HD.gold, radius: 6)
                        .offset(y: scanLine ? height / 2 - 12 : -height / 2 + 12)
                        .animation(.easeInOut(duration: 1.6).repeatForever(autoreverses: true), value: scanLine)
                        .onAppear { scanLine = true }
                }
            }
            .frame(maxWidth: .infinity)
        }
        .frame(height: 220)
    }

    @ViewBuilder
    private var cameraMessage: some View {
        VStack(spacing: 14) {
            switch model.camera {
            case .checking:
                ProgressView().tint(HD.gold)
                Text("Starting camera…").foregroundStyle(HD.silver)
            case .denied:
                Image(systemName: "camera.badge.ellipsis")
                    .font(.system(size: 44))
                    .foregroundStyle(HD.goldGradient)
                Text("Camera access is off")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(HD.text)
                Text("Allow camera access in Settings to scan VINs, or enter the VIN below.")
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
                    .multilineTextAlignment(.center)
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                }
                .font(.headline)
                .foregroundStyle(HD.gold)
            case .unavailable:
                Image(systemName: "video.slash")
                    .font(.system(size: 44))
                    .foregroundStyle(HD.goldGradient)
                Text("No camera available")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(HD.text)
                Text("Enter the VIN manually below.")
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
            case .running:
                EmptyView()
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity)
    }

    // MARK: Bottom panel

    private var bottomPanel: some View {
        VStack(spacing: 14) {
            switch model.phase {
            case .scanning:
                VStack(spacing: 6) {
                    HStack(spacing: 10) {
                        ProgressView().tint(HD.gold)
                        Text("Looking for a VIN…")
                            .font(.headline)
                            .foregroundStyle(HD.text)
                    }
                    Text("Windshield plate, door-jamb sticker or barcode")
                        .font(.subheadline)
                        .foregroundStyle(HD.silver)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                manualLink
            case .manual:
                manualEntry
            case .decoding(let vin):
                vinCard(vin: vin, verified: false, caption: "Decoding with NHTSA…")
                ProgressView().tint(HD.gold).padding(.vertical, 8)
            case .decoded(let vehicle):
                vinCard(vin: vehicle.vin, verified: true, caption: "VIN decoded · NHTSA")
                VStack(spacing: 0) {
                    DetailRow(label: "Year", value: vehicle.year)
                    Divider().overlay(Color.white.opacity(0.08))
                    DetailRow(label: "Make", value: vehicle.make)
                    Divider().overlay(Color.white.opacity(0.08))
                    DetailRow(label: "Model", value: vehicle.model)
                    Divider().overlay(Color.white.opacity(0.08))
                    DetailRow(label: "Body", value: vehicle.bodySummary)
                }
                .padding(.horizontal, 16)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white.opacity(0.04)))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.white.opacity(0.08)))
                if !vehicle.warnings.isEmpty {
                    Text(vehicle.warnings.joined(separator: " "))
                        .font(.caption)
                        .foregroundStyle(HD.silver)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Button("Use This Vehicle") {
                    onUse(VINScanResult(vin: vehicle.vin, vehicle: vehicle))
                    dismiss()
                }
                .buttonStyle(GoldButtonStyle())
                Button("Scan Again") { model.rescan() }
                    .font(.headline)
                    .foregroundStyle(HD.gold)
            case .decodeFailed(let vin, let message):
                vinCard(vin: vin, verified: false, caption: "Not decoded")
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(HD.silver)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button("Use VIN & Enter Details") {
                    onUse(VINScanResult(vin: vin, vehicle: nil))
                    dismiss()
                }
                .buttonStyle(GoldButtonStyle())
                Button("Scan Again") { model.rescan() }
                    .font(.headline)
                    .foregroundStyle(HD.gold)
            }
        }
        .padding(20)
        .frame(maxWidth: 560)
        .background(
            UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous)
                .fill(LinearGradient(colors: [HD.surfaceRaised, HD.canvas], startPoint: .top, endPoint: .bottom))
                .ignoresSafeArea(edges: .bottom)
                .shadow(color: .black.opacity(0.5), radius: 20, y: -6)
        )
        .frame(maxWidth: .infinity)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: model.phase)
    }

    private var manualLink: some View {
        Button("Enter VIN Manually") {
            model.showManual()
            manualFocused = true
        }
        .font(.headline)
        .foregroundStyle(HD.gold)
    }

    private var manualEntry: some View {
        let issue = VINValidator.validate(model.manualVIN)
        return VStack(alignment: .leading, spacing: 12) {
            Text("Enter VIN")
                .font(.headline)
                .foregroundStyle(HD.text)
            HStack {
                TextField("17 characters", text: Binding(
                    get: { model.manualVIN },
                    set: { model.manualVIN = String(VINValidator.normalize($0).prefix(17)) }
                ))
                .font(.title3.monospacedDigit())
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .keyboardType(.asciiCapable)
                .focused($manualFocused)
                .submitLabel(.search)
                .onSubmit { model.submitManual() }
                Text("\(model.manualVIN.count)/17")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(model.manualVIN.count == 17 ? HD.gold : HD.silver)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.white.opacity(0.06)))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(HD.hairline))
            if let issue, issue != .empty {
                Text(issue.message)
                    .font(.footnote)
                    .foregroundStyle(issue.isBlocking ? HD.danger : HD.gold)
            }
            Button("Decode VIN") { model.submitManual() }
                .buttonStyle(GoldButtonStyle())
                .disabled(!VINValidator.isWellFormed(model.manualVIN) || issue?.isBlocking == true)
            if model.camera == .running {
                Button("Back to Camera") { model.rescan() }
                    .font(.headline)
                    .foregroundStyle(HD.gold)
                    .frame(maxWidth: .infinity)
            }
        }
    }

    private func vinCard(vin: String, verified: Bool, caption: String) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(vin)
                    .font(.system(size: 24, weight: .bold).monospacedDigit())
                    .foregroundStyle(HD.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(caption)
                    .font(.subheadline)
                    .foregroundStyle(HD.silver)
            }
            Spacer()
            if verified {
                Image(systemName: "checkmark.seal.fill")
                    .font(.system(size: 34))
                    .foregroundStyle(.black.opacity(0.85), HD.gold)
                    .symbolRenderingMode(.palette)
                    .transition(.scale.combined(with: .opacity))
            }
        }
        .padding(16)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white.opacity(0.04)))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(HD.hairline))
    }
}

// MARK: - Pieces

private struct DetailRow: View {
    let label: String
    let value: String
    var body: some View {
        HStack {
            Text(label).foregroundStyle(HD.silver)
            Spacer()
            Text(value.isEmpty ? "Not provided" : value)
                .foregroundStyle(value.isEmpty ? HD.silver.opacity(0.6) : HD.text)
                .multilineTextAlignment(.trailing)
        }
        .font(.body)
        .padding(.vertical, 12)
    }
}

struct CircleIconButton: View {
    let symbol: String
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .background(Circle().fill(.ultraThinMaterial))
                .overlay(Circle().strokeBorder(Color.white.opacity(0.15)))
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(label)
    }
}

struct ScanBrackets: Shape {
    func path(in rect: CGRect) -> Path {
        let len = min(rect.width, rect.height) * 0.22
        let r: CGFloat = 14
        var p = Path()
        // top-left
        p.move(to: CGPoint(x: rect.minX, y: rect.minY + len))
        p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + r))
        p.addQuadCurve(to: CGPoint(x: rect.minX + r, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.minX + len, y: rect.minY))
        // top-right
        p.move(to: CGPoint(x: rect.maxX - len, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + r), control: CGPoint(x: rect.maxX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + len))
        // bottom-right
        p.move(to: CGPoint(x: rect.maxX, y: rect.maxY - len))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - r))
        p.addQuadCurve(to: CGPoint(x: rect.maxX - r, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - len, y: rect.maxY))
        // bottom-left
        p.move(to: CGPoint(x: rect.minX + len, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.minX + r, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - r), control: CGPoint(x: rect.minX, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - len))
        return p
    }
}

struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        view.backgroundColor = .black
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}
}

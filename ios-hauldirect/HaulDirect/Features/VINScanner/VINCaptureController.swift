import AVFoundation
import UIKit
import Vision

/// Runs the camera and looks for a VIN in two ways:
/// 1. Barcodes (Code 39 / Code 128 / Data Matrix / QR on door jambs and windshield labels)
/// 2. On-device text recognition (Vision) of printed VIN plates
/// A VIN is reported only after its check digit validates and it is seen consistently.
nonisolated final class VINCaptureController: NSObject, @unchecked Sendable {
    let session = AVCaptureSession()

    /// Called on the main actor when a VIN is confirmed.
    var onVINFound: (@MainActor (String) -> Void)?

    private let sessionQueue = DispatchQueue(label: "hd.vin.session")
    private let videoQueue = DispatchQueue(label: "hd.vin.video")
    private let videoOutput = AVCaptureVideoDataOutput()
    private let metadataOutput = AVCaptureMetadataOutput()
    private var device: AVCaptureDevice?
    private var isConfigured = false

    // Accessed only on videoQueue
    private var lastOCRTime: CFAbsoluteTime = 0
    private var candidateCounts: [String: Int] = [:]
    private var reported = false
    private var isExternalCamera = false

    static func discoverCamera() -> AVCaptureDevice? {
        let discovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .builtInDualCamera, .builtInTripleCamera, .external],
            mediaType: .video,
            position: .unspecified
        )
        return discovery.devices.first(where: { $0.position == .back })
            ?? discovery.devices.first(where: { $0.deviceType == .external })
            ?? discovery.devices.first
    }

    enum SetupError: Error { case noCamera, cannotAddInput }

    func start(completion: @escaping @Sendable (Result<Void, SetupError>) -> Void) {
        sessionQueue.async { [self] in
            if !isConfigured {
                guard let camera = Self.discoverCamera() else {
                    completion(.failure(.noCamera))
                    return
                }
                guard let input = try? AVCaptureDeviceInput(device: camera) else {
                    completion(.failure(.cannotAddInput))
                    return
                }
                session.beginConfiguration()
                session.sessionPreset = .high
                guard session.canAddInput(input) else {
                    session.commitConfiguration()
                    completion(.failure(.cannotAddInput))
                    return
                }
                session.addInput(input)

                if session.canAddOutput(videoOutput) {
                    videoOutput.alwaysDiscardsLateVideoFrames = true
                    videoOutput.setSampleBufferDelegate(self, queue: videoQueue)
                    session.addOutput(videoOutput)
                }
                if session.canAddOutput(metadataOutput) {
                    session.addOutput(metadataOutput)
                    metadataOutput.setMetadataObjectsDelegate(self, queue: videoQueue)
                    let wanted: [AVMetadataObject.ObjectType] = [.code39, .code39Mod43, .code128, .dataMatrix, .qr, .pdf417]
                    metadataOutput.metadataObjectTypes = wanted.filter { metadataOutput.availableMetadataObjectTypes.contains($0) }
                }
                session.commitConfiguration()

                if camera.isFocusModeSupported(.continuousAutoFocus), (try? camera.lockForConfiguration()) != nil {
                    camera.focusMode = .continuousAutoFocus
                    if camera.isAutoFocusRangeRestrictionSupported { camera.autoFocusRangeRestriction = .near }
                    camera.unlockForConfiguration()
                }
                device = camera
                isExternalCamera = camera.deviceType == .external
                isConfigured = true
            }
            videoQueue.sync {
                reported = false
                candidateCounts = [:]
            }
            if !session.isRunning { session.startRunning() }
            completion(.success(()))
        }
    }

    func stop() {
        sessionQueue.async { [self] in
            if session.isRunning { session.stopRunning() }
        }
    }

    func resumeScanning() {
        videoQueue.async { [self] in
            reported = false
            candidateCounts = [:]
        }
    }

    var hasTorch: Bool { device?.hasTorch ?? false }

    func setTorch(_ on: Bool) {
        sessionQueue.async { [self] in
            guard let device, device.hasTorch, (try? device.lockForConfiguration()) != nil else { return }
            device.torchMode = on ? .on : .off
            device.unlockForConfiguration()
        }
    }

    // MARK: Candidate handling (videoQueue)

    private func consider(_ text: String, requiredHits: Int) {
        guard !reported else { return }
        var raw = text.uppercased().filter { $0.isLetter || $0.isNumber }
        // Some Code 39 VIN labels prefix an "I" (import) marker: 18 chars.
        if raw.count == 18, raw.first == "I" { raw.removeFirst() }
        for vin in VINValidator.extractCandidates(from: raw) {
            let hits = (candidateCounts[vin] ?? 0) + 1
            candidateCounts[vin] = hits
            if hits >= requiredHits {
                reported = true
                let callback = onVINFound
                DispatchQueue.main.async {
                    MainActor.assumeIsolated { callback?(vin) }
                }
                return
            }
        }
    }
}

extension VINCaptureController: AVCaptureVideoDataOutputSampleBufferDelegate {
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard !reported else { return }
        let now = CFAbsoluteTimeGetCurrent()
        guard now - lastOCRTime > 0.35 else { return }
        lastOCRTime = now
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.minimumTextHeight = 0.02
        let orientation: CGImagePropertyOrientation = isExternalCamera ? .up : .right
        let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: orientation, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return
        }
        let observations = request.results ?? []
        for observation in observations {
            for candidate in observation.topCandidates(3) {
                consider(candidate.string, requiredHits: 2)
                if reported { return }
            }
        }
    }
}

extension VINCaptureController: AVCaptureMetadataOutputObjectsDelegate {
    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        for object in metadataObjects {
            if let code = object as? AVMetadataMachineReadableCodeObject, let value = code.stringValue {
                consider(value, requiredHits: 1)
            }
        }
    }
}

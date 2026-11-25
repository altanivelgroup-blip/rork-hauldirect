import Foundation
import SwiftData
import UIKit

/// Generates human-readable transport references (HD-1001, HD-1002…).
/// Local-only for Milestone 1; once cloud sync is connected, references must be issued server-side
/// to stay unique across devices.
enum TransportReference {
    private static let key = "hd.nextReferenceNumber"

    static func next() -> String {
        let defaults = UserDefaults.standard
        let current = max(defaults.integer(forKey: key), 1001)
        defaults.set(current + 1, forKey: key)
        return "HD-\(current)"
    }
}

/// Stores inspection photos on-device in Application Support with full file protection.
/// Cloud upload (Firebase Storage) is a later milestone.
enum PhotoStore {
    static func directory(for transportID: UUID) throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let dir = base.appending(path: "Inspections", directoryHint: .isDirectory)
            .appending(path: transportID.uuidString, directoryHint: .isDirectory)
        if !FileManager.default.fileExists(atPath: dir.path()) {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        return dir
    }

    /// Saves a downscaled JPEG and returns its file name.
    static func save(_ image: UIImage, for transportID: UUID) throws -> String {
        let resized = image.resized(maxDimension: 2048)
        guard let data = resized.jpegData(compressionQuality: 0.82) else {
            throw CocoaError(.fileWriteUnknown)
        }
        let name = "\(UUID().uuidString).jpg"
        let url = try directory(for: transportID).appending(path: name)
        try data.write(to: url, options: [.atomic, .completeFileProtection])
        return name
    }

    static func url(for name: String, transportID: UUID) -> URL? {
        try? directory(for: transportID).appending(path: name)
    }

    static func image(named name: String, transportID: UUID) -> UIImage? {
        guard let url = url(for: name, transportID: transportID) else { return nil }
        return UIImage(contentsOfFile: url.path())
    }

    static func delete(_ name: String, transportID: UUID) {
        if let url = url(for: name, transportID: transportID) {
            try? FileManager.default.removeItem(at: url)
        }
    }

    static func deleteAll(for transportID: UUID) {
        if let dir = try? directory(for: transportID) {
            try? FileManager.default.removeItem(at: dir)
        }
    }
}

extension UIImage {
    func resized(maxDimension: CGFloat) -> UIImage {
        let largest = max(size.width, size.height)
        guard largest > maxDimension else { return self }
        let scale = maxDimension / largest
        let newSize = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: newSize, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: newSize))
        }
    }
}

/// Opens turn-by-turn navigation in the driver's installed map app.
enum MapsLauncher {
    enum Provider: String, CaseIterable, Identifiable {
        case apple = "Apple Maps"
        case google = "Google Maps"
        case waze = "Waze"
        var id: String { rawValue }
    }

    static func url(for address: String, provider: Provider) -> URL? {
        guard let q = address.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) else { return nil }
        switch provider {
        case .apple: return URL(string: "https://maps.apple.com/?daddr=\(q)&dirflg=d")
        case .google: return URL(string: "https://www.google.com/maps/dir/?api=1&destination=\(q)&travelmode=driving")
        case .waze: return URL(string: "https://waze.com/ul?q=\(q)&navigate=yes")
        }
    }
}

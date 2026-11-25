import Foundation

// MARK: - Cloud sync integration point (Firebase — NOT CONNECTED)
//
// HaulDirect is designed to sync with its OWN, independent Firebase project
// (never the VelozOS project). Nothing in this file talks to Firebase yet.
//
// To connect in a later milestone:
//  1. Create a new Firebase project dedicated to HaulDirect.
//  2. Register the iOS app with this app's bundle identifier and download GoogleService-Info.plist.
//  3. Add the plist to the HaulDirect target and add the Firebase iOS SDK
//     (FirebaseAuth, FirebaseFirestore, FirebaseStorage) as a Swift package.
//  4. Implement `FirebaseTransportSync` conforming to `TransportSyncing`, writing
//     `TransportRecordDTO` documents to `drivers/{uid}/transports/{transportId}` and photos
//     to `drivers/{uid}/transports/{transportId}/photos/` in Storage, behind security rules
//     that only allow the owning driver to read/write. Customer access goes through short-lived,
//     server-issued tokens — never public document links.
//  5. Swap `CloudSync.current` to the Firebase implementation.

enum CloudSyncStatus: Equatable {
    case notConfigured
    case configuredButSignedOut
    case active

    var title: String {
        switch self {
        case .notConfigured: "Not connected"
        case .configuredButSignedOut: "Configured · sign-in required"
        case .active: "Syncing"
        }
    }

    var detail: String {
        switch self {
        case .notConfigured:
            "Records are saved only on this device. Firebase sync will be enabled once the HaulDirect Firebase project is configured."
        case .configuredButSignedOut:
            "A Firebase configuration file was found, but the sync service is not implemented in this build."
        case .active:
            "Records sync to the HaulDirect cloud."
        }
    }
}

protocol TransportSyncing {
    var status: CloudSyncStatus { get }
    func upload(_ record: TransportRecordDTO) async throws
}

enum CloudSyncError: LocalizedError {
    case notConfigured
    var errorDescription: String? { "Cloud sync is not connected yet." }
}

/// Milestone 1 implementation: everything stays on the device.
struct LocalOnlySync: TransportSyncing {
    var status: CloudSyncStatus {
        FirebaseConfiguration.hasConfigFile ? .configuredButSignedOut : .notConfigured
    }

    func upload(_ record: TransportRecordDTO) async throws {
        throw CloudSyncError.notConfigured
    }
}

enum CloudSync {
    static var current: TransportSyncing = LocalOnlySync()
}

enum FirebaseConfiguration {
    /// True only when a real GoogleService-Info.plist has been added to the app bundle.
    static var hasConfigFile: Bool {
        Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist") != nil
    }
}

/// Firestore-ready snapshot of a transport. Photos are referenced by storage path, never embedded.
nonisolated struct TransportRecordDTO: Codable, Sendable {
    var id: String
    var reference: String
    var status: String
    var createdAt: Date
    var updatedAt: Date
    var vehicle: Vehicle
    var pickup: Stop
    var delivery: Stop
    var notes: String

    nonisolated struct Vehicle: Codable, Sendable {
        var vin: String
        var year: String
        var make: String
        var model: String
        var trim: String
        var bodyStyle: String
        var driveType: String
        var color: String
        var odometer: Int?
        var condition: String
        var decodeSource: String
    }

    nonisolated struct Stop: Codable, Sendable {
        var business: String
        var contact: String
        var phone: String
        var street: String
        var city: String
        var state: String
        var zip: String
        var scheduledAt: Date?
    }
}

extension Transport {
    var recordDTO: TransportRecordDTO {
        TransportRecordDTO(
            id: id.uuidString,
            reference: reference,
            status: statusRaw,
            createdAt: createdAt,
            updatedAt: updatedAt,
            vehicle: .init(vin: vin, year: year, make: make, model: model, trim: trim, bodyStyle: bodyStyle,
                           driveType: driveType, color: color, odometer: odometer, condition: conditionRaw,
                           decodeSource: decodeSourceRaw),
            pickup: .init(business: pickupBusiness, contact: pickupContact, phone: pickupPhone, street: pickupStreet,
                          city: pickupCity, state: pickupState, zip: pickupZip, scheduledAt: pickupDate),
            delivery: .init(business: deliveryBusiness, contact: deliveryContact, phone: deliveryPhone,
                            street: deliveryStreet, city: deliveryCity, state: deliveryState, zip: deliveryZip,
                            scheduledAt: deliveryDate),
            notes: notes
        )
    }
}

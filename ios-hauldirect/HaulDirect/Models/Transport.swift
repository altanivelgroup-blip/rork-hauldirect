import Foundation
import SwiftData
import SwiftUI

enum TransportStatus: String, Codable, CaseIterable, Identifiable {
    case draft
    case scheduled
    case pickedUp
    case delivered
    case cancelled

    var id: String { rawValue }

    var title: String {
        switch self {
        case .draft: "Draft"
        case .scheduled: "Scheduled"
        case .pickedUp: "In Transit"
        case .delivered: "Delivered"
        case .cancelled: "Cancelled"
        }
    }

    var symbol: String {
        switch self {
        case .draft: "square.and.pencil"
        case .scheduled: "calendar"
        case .pickedUp: "truck.box"
        case .delivered: "checkmark.circle.fill"
        case .cancelled: "xmark.circle"
        }
    }

    var tint: Color {
        switch self {
        case .draft: HD.silver
        case .scheduled: HD.gold
        case .pickedUp: HD.goldHighlight
        case .delivered: HD.success
        case .cancelled: HD.danger
        }
    }

    var isActive: Bool { self == .scheduled || self == .pickedUp }
}

/// Where a record lives. Milestone 1 stores everything on this device only.
enum SyncState: String, Codable {
    case localOnly
    case pendingUpload
    case synced
}

enum DecodeSource: String, Codable {
    case none
    case nhtsa
    case manual
}

enum VehicleCondition: String, Codable, CaseIterable, Identifiable {
    case excellent, good, fair, poor
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

/// One transport job. Persisted locally with SwiftData; mapped to Firestore later via `TransportRecordDTO`.
@Model
final class Transport {
    @Attribute(.unique) var id: UUID
    var reference: String
    var createdAt: Date
    var updatedAt: Date
    var statusRaw: String
    var syncStateRaw: String

    // Vehicle
    var vin: String
    var year: String
    var make: String
    var model: String
    var trim: String
    var bodyStyle: String
    var driveType: String
    var color: String
    var odometer: Int?
    var conditionRaw: String
    var decodeSourceRaw: String
    var decodedAt: Date?

    // Pickup
    var pickupBusiness: String
    var pickupContact: String
    var pickupPhone: String
    var pickupStreet: String
    var pickupCity: String
    var pickupState: String
    var pickupZip: String
    var pickupDate: Date?

    // Delivery
    var deliveryBusiness: String
    var deliveryContact: String
    var deliveryPhone: String
    var deliveryStreet: String
    var deliveryCity: String
    var deliveryState: String
    var deliveryZip: String
    var deliveryDate: Date?

    var notes: String

    // Pickup inspection (draft data, local only)
    var pickupInspectionStartedAt: Date?
    var pickupInspectionStep: Int
    var pickupChecklistData: Data?
    var pickupDamageData: Data?
    var pickupPhotoFiles: [String]

    init(reference: String) {
        let now = Date()
        id = UUID()
        self.reference = reference
        createdAt = now
        updatedAt = now
        statusRaw = TransportStatus.draft.rawValue
        syncStateRaw = SyncState.localOnly.rawValue
        vin = ""
        year = ""
        make = ""
        model = ""
        trim = ""
        bodyStyle = ""
        driveType = ""
        color = ""
        odometer = nil
        conditionRaw = VehicleCondition.good.rawValue
        decodeSourceRaw = DecodeSource.none.rawValue
        decodedAt = nil
        pickupBusiness = ""
        pickupContact = ""
        pickupPhone = ""
        pickupStreet = ""
        pickupCity = ""
        pickupState = ""
        pickupZip = ""
        pickupDate = nil
        deliveryBusiness = ""
        deliveryContact = ""
        deliveryPhone = ""
        deliveryStreet = ""
        deliveryCity = ""
        deliveryState = ""
        deliveryZip = ""
        deliveryDate = nil
        notes = ""
        pickupInspectionStartedAt = nil
        pickupInspectionStep = 0
        pickupChecklistData = nil
        pickupDamageData = nil
        pickupPhotoFiles = []
    }

    var status: TransportStatus {
        get { TransportStatus(rawValue: statusRaw) ?? .draft }
        set { statusRaw = newValue.rawValue; touch() }
    }

    var syncState: SyncState {
        get { SyncState(rawValue: syncStateRaw) ?? .localOnly }
        set { syncStateRaw = newValue.rawValue }
    }

    var condition: VehicleCondition {
        get { VehicleCondition(rawValue: conditionRaw) ?? .good }
        set { conditionRaw = newValue.rawValue }
    }

    var decodeSource: DecodeSource {
        get { DecodeSource(rawValue: decodeSourceRaw) ?? .none }
        set { decodeSourceRaw = newValue.rawValue }
    }

    func touch() { updatedAt = Date() }

    // MARK: Display helpers

    var vehicleTitle: String {
        let parts = [year, make, model].map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return parts.isEmpty ? "Vehicle not set" : parts.joined(separator: " ")
    }

    var pickupCityState: String { Self.cityState(pickupCity, pickupState) }
    var deliveryCityState: String { Self.cityState(deliveryCity, deliveryState) }

    var pickupFullAddress: String {
        Self.fullAddress(pickupStreet, pickupCity, pickupState, pickupZip)
    }

    var deliveryFullAddress: String {
        Self.fullAddress(deliveryStreet, deliveryCity, deliveryState, deliveryZip)
    }

    static func cityState(_ city: String, _ state: String) -> String {
        let c = city.trimmingCharacters(in: .whitespaces)
        let s = state.trimmingCharacters(in: .whitespaces)
        switch (c.isEmpty, s.isEmpty) {
        case (false, false): return "\(c), \(s)"
        case (false, true): return c
        case (true, false): return s
        default: return "—"
        }
    }

    static func fullAddress(_ street: String, _ city: String, _ state: String, _ zip: String) -> String {
        let line2 = [cityState(city, state) == "—" ? "" : cityState(city, state), zip.trimmingCharacters(in: .whitespaces)]
            .filter { !$0.isEmpty }.joined(separator: " ")
        return [street.trimmingCharacters(in: .whitespaces), line2].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    // MARK: Validation

    var isVehicleComplete: Bool {
        VINValidator.isWellFormed(vin) && !make.isEmpty && !model.isEmpty && !year.isEmpty
    }

    var isPickupComplete: Bool {
        !pickupStreet.trimmingCharacters(in: .whitespaces).isEmpty
            && !pickupCity.trimmingCharacters(in: .whitespaces).isEmpty
            && !pickupState.trimmingCharacters(in: .whitespaces).isEmpty
    }

    var isDeliveryComplete: Bool {
        !deliveryStreet.trimmingCharacters(in: .whitespaces).isEmpty
            && !deliveryCity.trimmingCharacters(in: .whitespaces).isEmpty
            && !deliveryState.trimmingCharacters(in: .whitespaces).isEmpty
    }

    var isReadyToSchedule: Bool { isVehicleComplete && isPickupComplete && isDeliveryComplete }

    var hasAnyContent: Bool {
        !vin.isEmpty || !make.isEmpty || !model.isEmpty || !pickupStreet.isEmpty || !pickupBusiness.isEmpty
            || !deliveryStreet.isEmpty || !deliveryBusiness.isEmpty || odometer != nil || !notes.isEmpty
    }

    // MARK: Inspection payloads

    var pickupDamage: [DamageMarker] {
        get {
            guard let data = pickupDamageData else { return [] }
            return (try? JSONDecoder().decode([DamageMarker].self, from: data)) ?? []
        }
        set {
            pickupDamageData = try? JSONEncoder().encode(newValue)
            touch()
        }
    }

    var pickupChecklist: [String: ChecklistResult] {
        get {
            guard let data = pickupChecklistData else { return [:] }
            return (try? JSONDecoder().decode([String: ChecklistResult].self, from: data)) ?? [:]
        }
        set {
            pickupChecklistData = try? JSONEncoder().encode(newValue)
            touch()
        }
    }
}

nonisolated struct DamageMarker: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    /// Normalised position on the top-down diagram (0...1).
    var x: Double
    var y: Double
    var kind: DamageKind
    var area: String
    var note: String = ""
    var createdAt: Date = Date()
}

nonisolated enum DamageKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case scratch, dent, chip, crack, scuff, missing
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

nonisolated enum ChecklistResult: String, Codable, Sendable {
    case ok
    case issue
    case notApplicable
}

enum InspectionChecklist {
    static let items: [String] = [
        "Exterior body panels",
        "Windshield & glass",
        "Lights & mirrors",
        "Wheels & tires",
        "Interior & upholstery",
        "Keys & fobs",
        "Personal items removed",
        "Fuel / charge level noted",
    ]
}

enum VehicleColors {
    static let all: [(name: String, color: Color)] = [
        ("Black", .black),
        ("White", .white),
        ("Silver", Color(white: 0.75)),
        ("Gray", Color(white: 0.45)),
        ("Blue", Color(red: 0.12, green: 0.25, blue: 0.55)),
        ("Red", Color(red: 0.65, green: 0.1, blue: 0.12)),
        ("Green", Color(red: 0.12, green: 0.35, blue: 0.2)),
        ("Brown", Color(red: 0.4, green: 0.28, blue: 0.18)),
        ("Gold", HD.gold),
    ]
}

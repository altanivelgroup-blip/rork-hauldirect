import Foundation

// The JSON shapes from web-hauldirect/src/lib/fleet.ts.
nonisolated struct FleetPhoto: Codable, Sendable, Identifiable { var id: String; var key: String }

nonisolated struct FleetSignoff: Codable, Sendable {
    var photos: [FleetPhoto]
    var signerName: String
    var signedAt: String
    var signatureKey: String
}

nonisolated enum FleetPhase: String, Sendable { case pickup, delivery }

nonisolated struct FleetUnit: Codable, Sendable, Identifiable {
    var id: String
    var kind: String
    var unitNumber: String
    var specs: String
    var status: String
    var driverId: String
    var onLoad: Bool
    var isTruck: Bool { kind == "truck" }
    var inShop: Bool { status == "maintenance" }
}

nonisolated struct FleetLoad: Codable, Sendable, Identifiable {
    var id, reference, originCity, originState, destCity, destState: String
    var pickupDate, pickupStart, pickupEnd, deliveryDate, deliveryStart, deliveryEnd: String
    var equipment, vin, year, make, model, commodity: String
    var rateCents, loadedMiles, deadheadMiles: Int
    var truckId, driverId, status: String
    var pickup, delivery: FleetSignoff
    // Optional so the app still opens against a server without invoicing.
    var contact: FleetContact?
    var invoiceId: String?

    var route: String { "\(originCity), \(originState) → \(destCity), \(destState)" }
    var vehicle: String { [year, make, model].filter { !$0.isEmpty }.joined(separator: " ") }
    var isDelivered: Bool { status == "delivered" }
}

nonisolated struct FleetPerson: Codable, Sendable, Identifiable { var id: String; var name: String }
nonisolated struct FleetMe: Codable, Sendable { var role, driverId, name: String }
nonisolated struct FleetKpis: Codable, Sendable { var activeLoads, availableTrucks, gross30Cents, avgRatePerMileCents: Int }

nonisolated struct FleetSnapshot: Codable, Sendable {
    var me: FleetMe
    var units: [FleetUnit]
    var loads: [FleetLoad]
    var drivers: [FleetPerson]
    var kpis: FleetKpis?
    var invoices: [FleetInvoice]?
    var leads: [FleetLead]?
    var profile: CarrierProfile?
    var sending: FleetSending?
}

// The JSON shapes from web-hauldirect/src/lib/billing.ts.
nonisolated struct FleetContact: Codable, Sendable {
    var name = ""
    var email = ""
    var phone = ""
    var lang = "en"
    var autoSend = false

    var fields: [String: Any] {
        ["contactName": name, "contactEmail": email, "contactPhone": phone, "contactLang": lang, "autoSend": autoSend]
    }
}

nonisolated struct FleetInvoiceEvent: Codable, Sendable { var type, at, to: String }
nonisolated struct FleetMessage: Codable, Sendable { var subject, body: String }

nonisolated struct FleetInvoice: Codable, Sendable, Identifiable {
    var id, number, loadId: String
    var amountCents: Int
    var dueDate, status, url: String
    var events: [FleetInvoiceEvent]
    var message, reminder: FleetMessage
}

nonisolated struct FleetLead: Codable, Sendable, Identifiable {
    var id, pickup, delivery, cargo, contactName, phone, email, lang: String
}

nonisolated struct CarrierProfile: Codable, Sendable {
    var companyName, driverName, phone, email, usdot, mc, insurance, equipment, paymentLink: String
    var slug, url, logoUrl: String
    var fleetSize: Int
}

nonisolated struct FleetSending: Codable, Sendable {
    var email, sms: Bool
    var any: Bool { email || sms }
}

nonisolated enum FleetFormat {
    static let equipment = ["wedge3", "gooseneck40", "hotshot", "dryvan", "semi"]
    static let owner = "owner"

    static func money(_ cents: Int, decimals: Int = 0) -> String {
        (Double(cents) / 100).formatted(.currency(code: "USD").precision(.fractionLength(decimals)).locale(Locale(identifier: "en_US")))
    }

    static func ratePerMile(rate: Int, loaded: Int, deadhead: Int) -> Int {
        let miles = loaded + deadhead
        return miles > 0 ? Int((Double(rate) / Double(miles)).rounded()) : 0
    }

    static func string(_ date: Date, _ format: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = format
        return formatter.string(from: date)
    }
}

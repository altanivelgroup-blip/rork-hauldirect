import Foundation

/// Vehicle details decoded from the NHTSA vPIC database.
nonisolated struct DecodedVehicle: Equatable, Sendable {
    var vin: String
    var year: String
    var make: String
    var model: String
    var trim: String
    var bodyStyle: String
    var driveType: String
    var vehicleType: String
    /// NHTSA's own notes (e.g. check digit errors). Empty when the VIN decoded clean.
    var warnings: [String]

    var isUsable: Bool { !make.isEmpty || !model.isEmpty || !year.isEmpty }
    var title: String { [year, make, model].filter { !$0.isEmpty }.joined(separator: " ") }
    var bodySummary: String { [bodyStyle, driveType].filter { !$0.isEmpty }.joined(separator: " · ") }
}

nonisolated enum NHTSADecodeError: LocalizedError {
    case invalidVIN
    case network(String)
    case badResponse
    case noVehicleData(String)

    var errorDescription: String? {
        switch self {
        case .invalidVIN: "That VIN isn't valid. Check it and try again."
        case .network(let message): "Couldn't reach NHTSA: \(message). You can enter the details manually."
        case .badResponse: "NHTSA returned an unexpected response. You can enter the details manually."
        case .noVehicleData(let reason): "NHTSA couldn't decode this VIN. \(reason)"
        }
    }
}

/// Live decoder for the public NHTSA vPIC API (no key required).
/// https://vpic.nhtsa.dot.gov/api/
nonisolated struct NHTSAVINDecoder: Sendable {
    var session: URLSession = .shared

    func decode(vin raw: String) async throws -> DecodedVehicle {
        let vin = VINValidator.normalize(raw)
        guard VINValidator.isWellFormed(vin) else { throw NHTSADecodeError.invalidVIN }
        guard let url = URL(string: "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/\(vin)?format=json") else {
            throw NHTSADecodeError.invalidVIN
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw NHTSADecodeError.network(error.localizedDescription)
        }
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw NHTSADecodeError.badResponse
        }
        return try Self.parse(data: data, vin: vin)
    }

    static func parse(data: Data, vin: String) throws -> DecodedVehicle {
        guard
            let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let results = root["Results"] as? [[String: Any]],
            let first = results.first
        else { throw NHTSADecodeError.badResponse }

        func value(_ key: String) -> String {
            let raw = (first[key] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return raw == "Not Applicable" ? "" : raw
        }

        let errorCode = value("ErrorCode")
        let errorText = value("ErrorText")
        let codes = errorCode.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        let isClean = codes.isEmpty || codes == ["0"]

        let vehicle = DecodedVehicle(
            vin: vin,
            year: value("ModelYear"),
            make: prettify(value("Make")),
            model: value("Model"),
            trim: value("Trim"),
            bodyStyle: simplifyBody(value("BodyClass")),
            driveType: simplifyDrive(value("DriveType")),
            vehicleType: prettify(value("VehicleType")),
            warnings: isClean || errorText.isEmpty ? [] : errorText
                .components(separatedBy: ";")
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { !$0.isEmpty }
        )

        if !vehicle.isUsable {
            throw NHTSADecodeError.noVehicleData(errorText.isEmpty ? "No details were returned." : errorText)
        }
        return vehicle
    }

    /// "CADILLAC" → "Cadillac", keeps short acronyms like "BMW"/"GMC".
    static func prettify(_ value: String) -> String {
        guard !value.isEmpty, value == value.uppercased() else { return value }
        return value.split(separator: " ").map { word in
            word.count <= 3 ? String(word) : word.prefix(1) + word.dropFirst().lowercased()
        }.joined(separator: " ")
    }

    /// "Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)" → "Sport Utility Vehicle"
    static func simplifyBody(_ value: String) -> String {
        guard let first = value.components(separatedBy: "/").first else { return value }
        if let paren = first.range(of: " (") {
            return String(first[..<paren.lowerBound]).trimmingCharacters(in: .whitespaces)
        }
        return first.trimmingCharacters(in: .whitespaces)
    }

    /// "4WD/4-Wheel Drive/4x4" → "4WD"
    static func simplifyDrive(_ value: String) -> String {
        value.components(separatedBy: "/").first?.trimmingCharacters(in: .whitespaces) ?? value
    }
}

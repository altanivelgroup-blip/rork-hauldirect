import Foundation

/// ISO 3779 / North American VIN validation (17 characters, no I/O/Q, position-9 check digit).
nonisolated enum VINValidator {
    static let allowed = Set("ABCDEFGHJKLMNPRSTUVWXYZ0123456789")

    private static let transliteration: [Character: Int] = [
        "A": 1, "B": 2, "C": 3, "D": 4, "E": 5, "F": 6, "G": 7, "H": 8,
        "J": 1, "K": 2, "L": 3, "M": 4, "N": 5, "P": 7, "R": 9,
        "S": 2, "T": 3, "U": 4, "V": 5, "W": 6, "X": 7, "Y": 8, "Z": 9,
        "0": 0, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
    ]
    private static let weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2]

    enum Issue: Equatable {
        case empty
        case wrongLength(Int)
        case invalidCharacters(String)
        case checkDigitMismatch(expected: Character, found: Character)

        var message: String {
            switch self {
            case .empty: return "Enter the 17-character VIN."
            case .wrongLength(let n): return "VIN must be 17 characters (\(n) entered)."
            case .invalidCharacters(let chars): return "VINs never contain \(chars). Check for O→0, I→1, Q→0."
            case .checkDigitMismatch(let expected, let found):
                return "Check digit is \(found), expected \(expected). Double-check the VIN — some non-North American VINs don't use a check digit."
            }
        }

        /// A check-digit mismatch is a warning: the VIN can still be decoded and corrected.
        var isBlocking: Bool {
            if case .checkDigitMismatch = self { return false }
            return true
        }
    }

    /// Uppercases, strips spaces/dashes, and keeps only plausible characters.
    static func normalize(_ raw: String) -> String {
        String(raw.uppercased().filter { $0.isLetter || $0.isNumber })
    }

    static func validate(_ raw: String) -> Issue? {
        let vin = normalize(raw)
        if vin.isEmpty { return .empty }
        let bad = Set(vin.filter { !allowed.contains($0) })
        if !bad.isEmpty {
            return .invalidCharacters(bad.sorted().map(String.init).joined(separator: ", "))
        }
        if vin.count != 17 { return .wrongLength(vin.count) }
        if let expected = expectedCheckDigit(vin) {
            let found = vin[vin.index(vin.startIndex, offsetBy: 8)]
            if found != expected { return .checkDigitMismatch(expected: expected, found: found) }
        }
        return nil
    }

    /// 17 allowed characters (check digit not enforced).
    static func isWellFormed(_ raw: String) -> Bool {
        let vin = normalize(raw)
        return vin.count == 17 && vin.allSatisfy { allowed.contains($0) }
    }

    static func hasValidCheckDigit(_ raw: String) -> Bool {
        let vin = normalize(raw)
        guard isWellFormed(vin), let expected = expectedCheckDigit(vin) else { return false }
        return vin[vin.index(vin.startIndex, offsetBy: 8)] == expected
    }

    static func expectedCheckDigit(_ vin: String) -> Character? {
        guard vin.count == 17 else { return nil }
        var sum = 0
        for (i, ch) in vin.enumerated() {
            guard let value = transliteration[ch] else { return nil }
            sum += value * weights[i]
        }
        let remainder = sum % 11
        return remainder == 10 ? "X" : Character(String(remainder))
    }

    /// Finds VIN candidates inside OCR / barcode text. Applies safe O→0, I→1, Q→0 corrections
    /// and only returns VINs whose check digit validates (to avoid false scans).
    static func extractCandidates(from text: String) -> [String] {
        let cleaned = text.uppercased()
            .replacingOccurrences(of: " ", with: "")
            .replacingOccurrences(of: "-", with: "")
        let corrected = String(cleaned.map { ch -> Character in
            switch ch {
            case "O", "Q": return "0"
            case "I": return "1"
            default: return ch
            }
        })
        let chars = Array(corrected)
        guard chars.count >= 17 else { return [] }
        var results: [String] = []
        for start in 0...(chars.count - 17) {
            let slice = String(chars[start..<(start + 17)])
            if slice.allSatisfy({ allowed.contains($0) }), hasValidCheckDigit(slice), !results.contains(slice) {
                results.append(slice)
            }
        }
        return results
    }
}

import Foundation
import Testing
@testable import HaulDirect

@MainActor
struct VINValidatorTests {
    @Test func acceptsVINWithValidCheckDigit() {
        #expect(VINValidator.validate("1M8GDM9AXKP042788") == nil)
        #expect(VINValidator.hasValidCheckDigit("1M8GDM9AXKP042788"))
        #expect(VINValidator.validate("11111111111111111") == nil)
    }

    @Test func normalizesSpacesDashesAndCase() {
        #expect(VINValidator.normalize(" 1m8-gdm9a xkp042788 ") == "1M8GDM9AXKP042788")
        #expect(VINValidator.validate("1m8gdm9axkp042788") == nil)
    }

    @Test func reportsCheckDigitMismatchAsNonBlockingWarning() {
        let issue = VINValidator.validate("1M8GDM9A1KP042788")
        #expect(issue == .checkDigitMismatch(expected: "X", found: "1"))
        #expect(issue?.isBlocking == false)
    }

    @Test func blocksWrongLengthEmptyAndForbiddenLetters() {
        #expect(VINValidator.validate("") == .empty)
        #expect(VINValidator.validate("1M8GDM9AXKP04278") == .wrongLength(16))
        #expect(VINValidator.validate("1M8GDM9AXKP04278O") == .invalidCharacters("O"))
        #expect(VINValidator.validate("1M8GDM9AXKP04278O")?.isBlocking == true)
    }

    @Test func extractsVINFromOCRTextWithLetterCorrections() {
        // OCR misreads 0 as O inside a longer label line.
        let found = VINValidator.extractCandidates(from: "VIN: 1M8GDM9AXKP O42788 MFD 2019")
        #expect(found.contains("1M8GDM9AXKP042788"))
    }

    @Test func ignoresOCRTextWithoutAValidVIN() {
        #expect(VINValidator.extractCandidates(from: "GVWR 7200 LB").isEmpty)
        #expect(VINValidator.extractCandidates(from: "1M8GDM9A1KP042788").isEmpty)
    }
}

@MainActor
struct NHTSAParsingTests {
    @Test func parsesDecodedVehicleAndSimplifiesFields() throws {
        let json = """
        {"Count":1,"Results":[{"ErrorCode":"0","ErrorText":"0 - VIN decoded clean.",
        "ModelYear":"2024","Make":"CADILLAC","Model":"Escalade","Trim":"Premium Luxury",
        "BodyClass":"Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)",
        "DriveType":"4WD/4-Wheel Drive/4x4","VehicleType":"MULTIPURPOSE PASSENGER VEHICLE (MPV)"}]}
        """
        let vehicle = try NHTSAVINDecoder.parse(data: Data(json.utf8), vin: "1GYS4DKL9PR123456")
        #expect(vehicle.year == "2024")
        #expect(vehicle.make == "Cadillac")
        #expect(vehicle.model == "Escalade")
        #expect(vehicle.bodyStyle == "Sport Utility Vehicle")
        #expect(vehicle.driveType == "4WD")
        #expect(vehicle.title == "2024 Cadillac Escalade")
        #expect(vehicle.warnings.isEmpty)
    }

    @Test func throwsWhenNHTSAReturnsNoVehicleData() {
        let json = """
        {"Results":[{"ErrorCode":"11","ErrorText":"11 - Incorrect Model Year","ModelYear":"","Make":"","Model":""}]}
        """
        #expect(throws: NHTSADecodeError.self) {
            try NHTSAVINDecoder.parse(data: Data(json.utf8), vin: "11111111111111111")
        }
    }

    @Test func throwsOnMalformedResponse() {
        #expect(throws: NHTSADecodeError.self) {
            try NHTSAVINDecoder.parse(data: Data("not json".utf8), vin: "11111111111111111")
        }
    }

    @Test func prettifyKeepsShortAcronyms() {
        #expect(NHTSAVINDecoder.prettify("GMC") == "GMC")
        #expect(NHTSAVINDecoder.prettify("LAND ROVER") == "Land Rover")
        #expect(NHTSAVINDecoder.prettify("Tesla") == "Tesla")
    }
}

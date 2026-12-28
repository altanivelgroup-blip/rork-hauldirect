import Foundation
import Observation
import Security

/// Signed-in session and data for the dispatch dashboard. All access goes through the web server.
@Observable
final class FleetStore {
    #if DEBUG
    static let base = "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live"
    #else
    static let base = "https://hauldirect.rork.app"
    #endif

    private(set) var snapshot: FleetSnapshot?
    private(set) var isSignedIn = Keychain.read() != nil
    private(set) var isWorking = false
    /// A string key from FleetLang, or a message from the server.
    var error: String?

    private var idToken = ""
    private var expires = Date.distantPast
    private var apiKey = ""

    // MARK: Session

    func signIn(email: String, password: String) async {
        isWorking = true
        defer { isWorking = false }
        error = nil
        do {
            let key = try await webKey()
            let body = try JSONSerialization.data(withJSONObject: [
                "email": email.trimmingCharacters(in: .whitespaces), "password": password, "returnSecureToken": true,
            ])
            let (json, status) = try await json(
                "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=\(key)",
                body: body, type: "application/json")
            guard status == 200, let token = json["idToken"] as? String, let refresh = json["refreshToken"] as? String else {
                error = "badLogin"
                return
            }
            Keychain.save(refresh)
            remember(token, lifetime: json["expiresIn"] as? String)
            isSignedIn = true
            await reload()
        } catch {
            self.error = "offline"
        }
    }

    func signOut() {
        Keychain.delete()
        idToken = ""
        expires = .distantPast
        snapshot = nil
        isSignedIn = false
    }

    private func webKey() async throws -> String {
        if !apiKey.isEmpty { return apiKey }
        let (json, _) = try await json("\(Self.base)/api/config")
        guard let firebase = json["firebase"] as? [String: Any], let key = firebase["apiKey"] as? String else {
            throw URLError(.badServerResponse)
        }
        apiKey = key
        return key
    }

    private func remember(_ token: String, lifetime: String?) {
        idToken = token
        expires = Date().addingTimeInterval((Double(lifetime ?? "") ?? 3600) - 60)
    }

    private func token() async throws -> String {
        if !idToken.isEmpty, expires > Date() { return idToken }
        guard let refresh = Keychain.read() else { throw URLError(.userAuthenticationRequired) }
        let key = try await webKey()
        var form = URLComponents()
        form.queryItems = [.init(name: "grant_type", value: "refresh_token"), .init(name: "refresh_token", value: refresh)]
        let (json, status) = try await json(
            "https://securetoken.googleapis.com/v1/token?key=\(key)",
            body: Data((form.percentEncodedQuery ?? "").utf8), type: "application/x-www-form-urlencoded")
        guard status == 200, let token = json["id_token"] as? String else {
            if status == 400 { signOut() }
            throw URLError(.userAuthenticationRequired)
        }
        if let next = json["refresh_token"] as? String { Keychain.save(next) }
        remember(token, lifetime: json["expires_in"] as? String)
        return token
    }

    private func json(_ url: String, body: Data? = nil, type: String? = nil) async throws -> ([String: Any], Int) {
        guard let url = URL(string: url) else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue(type, forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        return (object ?? [:], (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    // MARK: Data

    private func send(_ path: String, body: Data? = nil, type: String? = nil) async throws -> (Data, Int) {
        guard let url = URL(string: Self.base + path) else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.timeoutInterval = 30
        request.setValue("Bearer \(try await token())", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue(type, forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    private func load(_ path: String, body: Data? = nil, type: String? = nil) async -> Bool {
        do {
            let (data, status) = try await send(path, body: body, type: type)
            guard isSignedIn else { return false }
            guard status == 200 else {
                let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
                if status == 401 { expires = .distantPast }
                error = object?["error"] as? String ?? "offline"
                return false
            }
            snapshot = try JSONDecoder().decode(FleetSnapshot.self, from: data)
            return true
        } catch {
            if isSignedIn, !(error is CancellationError), (error as? URLError)?.code != .cancelled {
                self.error = "offline"
            }
            return false
        }
    }

    func reload() async {
        guard isSignedIn else { return }
        if await load("/api/fleet"), error == "offline" { error = nil }
    }

    /// One server action; the response is the fresh dashboard.
    @discardableResult
    func act(_ action: String, _ fields: [String: Any]) async -> Bool {
        guard !isWorking else { return false }
        isWorking = true
        defer { isWorking = false }
        error = nil
        var body = fields
        body["action"] = action
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return false }
        let ok = await load("/api/fleet", body: data, type: "application/json")
        if !ok { _ = await load("/api/fleet") }
        return ok
    }

    func upload(loadId: String, phase: FleetPhase, kind: String, signerName: String, file: Data) async -> Bool {
        isWorking = true
        defer { isWorking = false }
        error = nil
        let boundary = UUID().uuidString
        var body = Data()
        func add(_ text: String) { body.append(Data(text.utf8)) }
        for (name, value) in [("id", loadId), ("phase", phase.rawValue), ("kind", kind), ("signerName", signerName)] {
            add("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n")
        }
        let isPhoto = kind == "photo"
        add("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(isPhoto ? "photo.jpg" : "signature.png")\"\r\n")
        add("Content-Type: \(isPhoto ? "image/jpeg" : "image/png")\r\n\r\n")
        body.append(file)
        add("\r\n--\(boundary)--\r\n")
        return await load("/api/fleet/file", body: body, type: "multipart/form-data; boundary=\(boundary)")
    }

    func uploadLogo(_ jpeg: Data) async -> Bool {
        isWorking = true
        defer { isWorking = false }
        error = nil
        let boundary = UUID().uuidString
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"logo.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8)
        body.append(jpeg)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return await load("/api/fleet/logo", body: body, type: "multipart/form-data; boundary=\(boundary)")
    }

    func file(loadId: String, key: String) async -> Data? {
        var query = URLComponents()
        query.queryItems = [.init(name: "id", value: loadId), .init(name: "key", value: key)]
        guard let (data, status) = try? await send("/api/fleet/file?\(query.percentEncodedQuery ?? "")"), status == 200 else { return nil }
        return data
    }
}

/// Keeps only the refresh token, on this device.
private enum Keychain {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "hauldirect.fleet", kSecAttrAccount as String: "refresh"]
    }

    static func read() -> String? {
        var request = query
        request[kSecReturnData as String] = true
        var result: AnyObject?
        guard SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ value: String) {
        delete()
        var item = query
        item[kSecValueData as String] = Data(value.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func delete() { SecItemDelete(query as CFDictionary) }
}

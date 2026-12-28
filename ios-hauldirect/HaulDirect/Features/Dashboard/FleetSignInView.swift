import SwiftUI

struct FleetSignInView: View {
    let store: FleetStore
    let lang: FleetLang
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang("signInNeeded")).font(.headline).foregroundStyle(HD.text)
            TextField(lang("email"), text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(14)
                .background(HD.canvas, in: .rect(cornerRadius: 14))
            SecureField(lang("password"), text: $password)
                .textContentType(.password)
                .padding(14)
                .background(HD.canvas, in: .rect(cornerRadius: 14))
            Button {
                Task { await store.signIn(email: email, password: password) }
            } label: {
                if store.isWorking { ProgressView().tint(.black) } else { Text(lang("signIn")) }
            }
            .buttonStyle(GoldButtonStyle())
            .disabled(email.isEmpty || password.isEmpty || store.isWorking)
        }
        .hdCard()
    }
}

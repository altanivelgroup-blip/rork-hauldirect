import SwiftData
import SwiftUI

struct ProfileView: View {
    @AppStorage("hd.driverName") private var driverName = ""
    @AppStorage("hd.companyName") private var companyName = ""
    @AppStorage("hd.driverPhone") private var driverPhone = ""
    @AppStorage("hd.usdot") private var usdot = ""
    @Query private var transports: [Transport]
    @AppStorage("hd.lang") private var lang: FleetLang = .device

    private let sync = CloudSync.current

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        ZStack {
                            Circle().fill(HD.goldGradient).frame(width: 56, height: 56)
                            Text(initials)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(.black.opacity(0.85))
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(driverName.isEmpty ? "Your name" : driverName)
                                .font(.headline)
                                .foregroundStyle(driverName.isEmpty ? HD.silver : HD.text)
                            Text(companyName.isEmpty ? "Company" : companyName)
                                .font(.subheadline)
                                .foregroundStyle(HD.silver)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section {
                    NavigationLink {
                        MyQRCardView()
                    } label: {
                        Label(lang("myCard"), systemImage: "qrcode")
                    }
                }

                Section("Driver") {
                    TextField("Full name", text: $driverName)
                        .textContentType(.name)
                    TextField("Company", text: $companyName)
                        .textContentType(.organizationName)
                    TextField("Phone", text: $driverPhone)
                        .textContentType(.telephoneNumber)
                        .keyboardType(.phonePad)
                    TextField("USDOT number (optional)", text: $usdot)
                        .keyboardType(.numberPad)
                }

                Section {
                    LabeledContent("Cloud sync", value: sync.status.title)
                    LabeledContent("Account", value: "Not signed in")
                    LabeledContent("Records on this device", value: "\(transports.count)")
                } header: {
                    Text("Data & Sync")
                } footer: {
                    Text(sync.status.detail)
                }

                Section {
                    StatusRow(title: "Dashboard & navigation", state: .done)
                    StatusRow(title: "New transport & local drafts", state: .done)
                    StatusRow(title: "VIN entry, validation & NHTSA decode", state: .done)
                    StatusRow(title: "Camera VIN scanning", state: .needsDevice)
                    StatusRow(title: "Pickup & delivery addresses", state: .done)
                    StatusRow(title: "Pickup inspection (checklist, damage, photos)", state: .partial)
                    StatusRow(title: "GPS capture & signatures", state: .planned)
                    StatusRow(title: "Delivery inspection & PDF report", state: .planned)
                    StatusRow(title: "QR codes & secure customer access", state: .planned)
                    StatusRow(title: "Firebase auth, database & storage", state: .planned)
                    StatusRow(title: "Directory, messaging & notifications", state: .planned)
                } header: {
                    Text("Build Status · Milestone 1")
                } footer: {
                    Text("HaulDirect is not production-ready. Backend security, photo uploads, signatures, PDF generation, QR access and offline sync still need to be built and verified on real devices.")
                }

                Section {
                    LabeledContent("Version", value: appVersion)
                }
            }
            .scrollContentBackground(.hidden)
            .background(HDBackground())
            .navigationTitle("Profile")
        }
    }

    private var initials: String {
        let parts = driverName.split(separator: " ").prefix(2).compactMap(\.first)
        return parts.isEmpty ? "HD" : String(parts).uppercased()
    }

    private var appVersion: String {
        let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0"
        let b = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1"
        return "\(v) (\(b))"
    }
}

private struct StatusRow: View {
    enum State {
        case done, partial, needsDevice, planned
        var label: String {
            switch self {
            case .done: "Working"
            case .partial: "Partial"
            case .needsDevice: "Built · needs device test"
            case .planned: "Planned"
            }
        }
        var color: Color {
            switch self {
            case .done: HD.success
            case .partial, .needsDevice: HD.gold
            case .planned: HD.silver
            }
        }
    }

    let title: String
    let state: State

    var body: some View {
        HStack {
            Text(title).font(.subheadline)
            Spacer()
            Text(state.label)
                .font(.caption.weight(.semibold))
                .foregroundStyle(state.color)
                .multilineTextAlignment(.trailing)
        }
    }
}

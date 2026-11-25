import SwiftUI

/// Honest "not built yet" screen used for modules scheduled in later milestones.
struct UpcomingModuleView: View {
    let symbol: String
    let title: String
    let summary: String
    let milestone: String
    let bullets: [String]

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                ZStack {
                    Circle().fill(HD.gold.opacity(0.1)).frame(width: 120, height: 120)
                    Circle().strokeBorder(HD.hairline, lineWidth: 1).frame(width: 120, height: 120)
                    Image(systemName: symbol)
                        .font(.system(size: 46))
                        .foregroundStyle(HD.goldGradient)
                }
                .padding(.top, 24)

                VStack(spacing: 8) {
                    MilestoneBadge(text: milestone)
                    Text(title)
                        .font(.title2.weight(.bold))
                        .foregroundStyle(HD.text)
                    Text(summary)
                        .font(.body)
                        .foregroundStyle(HD.silver)
                        .multilineTextAlignment(.center)
                }

                VStack(alignment: .leading, spacing: 12) {
                    Text("Planned")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(HD.gold)
                        .textCase(.uppercase)
                    ForEach(bullets, id: \.self) { bullet in
                        Label {
                            Text(bullet).foregroundStyle(HD.text)
                        } icon: {
                            Image(systemName: "circle.dashed").foregroundStyle(HD.silver)
                        }
                        .font(.subheadline)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .hdCard()
            }
            .padding(20)
            .readableWidth(640)
        }
        .background(HDBackground())
    }
}

struct MyQRCardView: View {
    @AppStorage("hd.driverName") private var driverName = ""
    @AppStorage("hd.companyName") private var companyName = ""

    var body: some View {
        UpcomingModuleView(
            symbol: "qrcode",
            title: companyName.isEmpty ? "HaulDirect Business QR" : companyName,
            summary: "Your permanent QR code will open a public company profile. It isn't generated yet because the profile link must be hosted securely first — a QR pointing nowhere would mislead customers.",
            milestone: "Coming in Milestone 3",
            bullets: [
                "Professional company profile\(driverName.isEmpty ? "" : " for \(driverName)")",
                "Live driver availability",
                "Request a quote",
                "Direct customer messaging",
            ]
        )
        .navigationTitle("My QR Card")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
    }
}

struct MessagesPlaceholderView: View {
    var body: some View {
        UpcomingModuleView(
            symbol: "bubble.left.and.bubble.right",
            title: "Messages",
            summary: "Direct messaging with dealerships and customers requires the HaulDirect cloud backend and sign-in.",
            milestone: "Coming in Milestone 3",
            bullets: [
                "Quote requests from your QR profile",
                "Conversation per customer and per transport",
                "Push notifications for new messages",
            ]
        )
        .navigationTitle("Messages")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
    }
}

struct DirectoryView: View {
    var body: some View {
        NavigationStack {
            UpcomingModuleView(
                symbol: "person.2.crop.square.stack",
                title: "Customer Directory",
                summary: "Dealership and individual customer profiles will live here, with contact details and full transport history.",
                milestone: "Coming in Milestone 3",
                bullets: [
                    "Dealership & individual profiles",
                    "Contact information",
                    "Transport history per customer",
                    "Quote requests and messaging",
                ]
            )
            .navigationTitle("Directory")
        }
    }
}

import SwiftUI

/// HaulDirect design tokens. See .rork/DESIGN.md for the full contract.
enum HD {
    static let canvas = Color(red: 10 / 255, green: 12 / 255, blue: 16 / 255)        // #0A0C10
    static let navy = Color(red: 15 / 255, green: 26 / 255, blue: 43 / 255)          // #0F1A2B
    static let surface = Color(red: 20 / 255, green: 26 / 255, blue: 36 / 255)       // #141A24
    static let surfaceRaised = Color(red: 27 / 255, green: 34 / 255, blue: 46 / 255) // #1B222E
    static let gold = Color(red: 201 / 255, green: 162 / 255, blue: 75 / 255)        // #C9A24B
    static let goldHighlight = Color(red: 232 / 255, green: 201 / 255, blue: 121 / 255) // #E8C979
    static let silver = Color(red: 199 / 255, green: 204 / 255, blue: 211 / 255)     // #C7CCD3
    static let text = Color(red: 244 / 255, green: 241 / 255, blue: 234 / 255)       // #F4F1EA
    static let success = Color(red: 52 / 255, green: 199 / 255, blue: 89 / 255)      // #34C759
    static let danger = Color(red: 229 / 255, green: 72 / 255, blue: 77 / 255)       // #E5484D
    static let hairline = gold.opacity(0.4)

    static let goldGradient = LinearGradient(
        colors: [goldHighlight, gold, Color(red: 168 / 255, green: 128 / 255, blue: 48 / 255)],
        startPoint: .top, endPoint: .bottom
    )
    static let chromeGradient = LinearGradient(
        colors: [.white, silver, Color(red: 130 / 255, green: 136 / 255, blue: 146 / 255), silver],
        startPoint: .top, endPoint: .bottom
    )
    static let backgroundGradient = LinearGradient(
        colors: [navy, canvas, canvas],
        startPoint: .top, endPoint: .bottom
    )

    static let corner: CGFloat = 18
    static let maxContentWidth: CGFloat = 980
}

// MARK: - Background

struct HDBackground: View {
    var body: some View {
        ZStack {
            HD.canvas
            HD.backgroundGradient
            RadialGradient(colors: [HD.gold.opacity(0.08), .clear], center: .top, startRadius: 0, endRadius: 520)
        }
        .ignoresSafeArea()
    }
}

// MARK: - Card

struct HDCardModifier: ViewModifier {
    var padding: CGFloat = 16
    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(
                RoundedRectangle(cornerRadius: HD.corner, style: .continuous)
                    .fill(
                        LinearGradient(colors: [HD.surfaceRaised, HD.surface], startPoint: .top, endPoint: .bottom)
                    )
            )
            .overlay(
                RoundedRectangle(cornerRadius: HD.corner, style: .continuous)
                    .strokeBorder(HD.hairline, lineWidth: 1)
            )
    }
}

extension View {
    func hdCard(padding: CGFloat = 16) -> some View { modifier(HDCardModifier(padding: padding)) }

    /// Constrains content to a readable width on iPad while staying full-width on iPhone.
    func readableWidth(_ width: CGFloat = HD.maxContentWidth) -> some View {
        frame(maxWidth: width).frame(maxWidth: .infinity)
    }
}

// MARK: - Buttons

struct GoldButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(Color.black.opacity(isEnabled ? 0.88 : 0.5))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 16)
            .background(
                Capsule().fill(HD.goldGradient).opacity(isEnabled ? 1 : 0.35)
            )
            .overlay(Capsule().strokeBorder(HD.goldHighlight.opacity(0.6), lineWidth: 1))
            .shadow(color: HD.gold.opacity(isEnabled ? 0.35 : 0), radius: 14, y: 6)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

struct PressableStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.9 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

// MARK: - Wordmark

struct HDWordmark: View {
    var scale: CGFloat = 1

    var body: some View {
        VStack(spacing: 4 * scale) {
            HStack(spacing: 8 * scale) {
                Text("HD")
                    .font(.system(size: 40 * scale, weight: .black).width(.expanded))
                    .italic()
                    .foregroundStyle(HD.chromeGradient)
                    .overlay(alignment: .bottomTrailing) {
                        Capsule()
                            .fill(HD.goldGradient)
                            .frame(width: 46 * scale, height: 3 * scale)
                            .rotationEffect(.degrees(-8))
                            .offset(x: 8 * scale, y: -14 * scale)
                    }
                HStack(spacing: 0) {
                    Text("HAUL").foregroundStyle(HD.chromeGradient)
                    Text("DIRECT").foregroundStyle(HD.goldGradient)
                }
                .font(.system(size: 30 * scale, weight: .black).width(.expanded))
                .italic()
            }
            .shadow(color: .black.opacity(0.6), radius: 6, y: 3)
            .minimumScaleFactor(0.6)
            .lineLimit(1)

            HStack(spacing: 8 * scale) {
                Rectangle().fill(HD.silver.opacity(0.5)).frame(width: 22 * scale, height: 1)
                Text("PREMIUM AUTO TRANSPORT")
                    .font(.system(size: 11 * scale, weight: .semibold))
                    .tracking(4 * scale)
                    .foregroundStyle(HD.silver)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Rectangle().fill(HD.silver.opacity(0.5)).frame(width: 22 * scale, height: 1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("HaulDirect, Premium Auto Transport")
    }
}

// MARK: - Status capsule

struct StatusCapsule: View {
    let status: TransportStatus

    var body: some View {
        Label(status.title, systemImage: status.symbol)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .foregroundStyle(status == .delivered ? Color.white : status.tint)
            .background(
                Capsule().fill(status == .delivered ? AnyShapeStyle(HD.success) : AnyShapeStyle(status.tint.opacity(0.16)))
            )
    }
}

/// Small honest label for features that are not built yet.
struct MilestoneBadge: View {
    let text: String
    var body: some View {
        Label(text, systemImage: "hammer")
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .foregroundStyle(HD.silver)
            .background(Capsule().fill(Color.white.opacity(0.08)))
    }
}

struct SectionHeader: View {
    let title: String
    var symbol: String? = nil
    var body: some View {
        HStack(spacing: 8) {
            if let symbol {
                Image(systemName: symbol).foregroundStyle(HD.gold)
            }
            Text(title).font(.headline).foregroundStyle(HD.text)
            Spacer()
        }
    }
}

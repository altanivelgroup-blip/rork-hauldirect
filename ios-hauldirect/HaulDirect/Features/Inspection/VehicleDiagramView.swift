import SwiftUI

/// Top-down SUV outline (front at the top). Tap to place numbered damage pins.
struct VehicleDiagramView: View {
    let markers: [DamageMarker]
    let onTap: (Double, Double) -> Void

    var body: some View {
        GeometryReader { geo in
            let rect = Self.carRect(in: geo.size)
            ZStack(alignment: .topLeading) {
                SUVOutline()
                    .stroke(HD.chromeGradient, style: StrokeStyle(lineWidth: 1.6, lineJoin: .round))
                    .frame(width: rect.width, height: rect.height)
                    .offset(x: rect.minX, y: rect.minY)
                    .shadow(color: .white.opacity(0.15), radius: 4)

                ForEach(Array(markers.enumerated()), id: \.element.id) { index, marker in
                    MarkerPin(number: index + 1)
                        .position(x: rect.minX + marker.x * rect.width, y: rect.minY + marker.y * rect.height - 16)
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .contentShape(Rectangle())
            .onTapGesture { location in
                let x = (location.x - rect.minX) / rect.width
                let y = (location.y - rect.minY) / rect.height
                guard (0...1).contains(x), (0...1).contains(y) else { return }
                onTap(x, y)
            }
            .animation(.spring(response: 0.35, dampingFraction: 0.7), value: markers)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Vehicle diagram with \(markers.count) damage marks. Tap to add damage.")
        .accessibilityAddTraits(.isButton)
    }

    static func carRect(in size: CGSize) -> CGRect {
        let aspect: CGFloat = 0.46
        let height = size.height - 8
        let width = min(height * aspect, size.width - 24)
        let h = width / aspect
        return CGRect(x: (size.width - width) / 2, y: (size.height - h) / 2, width: width, height: h)
    }

    static func area(x: Double, y: Double) -> String {
        if y > 0.16 && y < 0.82 {
            if x < 0.2 { return y < 0.5 ? "Driver front door" : "Driver rear door" }
            if x > 0.8 { return y < 0.5 ? "Passenger front door" : "Passenger rear door" }
        }
        switch y {
        case ..<0.07: return "Front bumper"
        case ..<0.24: return "Hood"
        case ..<0.34: return "Windshield"
        case ..<0.72: return "Roof"
        case ..<0.82: return "Rear window"
        case ..<0.93: return "Liftgate"
        default: return "Rear bumper"
        }
    }
}

private struct MarkerPin: View {
    let number: Int
    var body: some View {
        VStack(spacing: -4) {
            MarkerBadge(number: number, size: 28)
                .shadow(color: HD.gold.opacity(0.6), radius: 6)
            Image(systemName: "arrowtriangle.down.fill")
                .font(.system(size: 10))
                .foregroundStyle(HD.gold)
        }
    }
}

struct SUVOutline: Shape {
    func path(in r: CGRect) -> Path {
        let w = r.width, h = r.height
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x * w, y: r.minY + y * h) }
        var path = Path()

        // Body
        path.addRoundedRect(in: CGRect(x: r.minX + 0.04 * w, y: r.minY, width: 0.92 * w, height: h),
                            cornerSize: CGSize(width: 0.3 * w, height: 0.07 * h), style: .continuous)

        // Hood lines
        path.move(to: p(0.22, 0.05)); path.addQuadCurve(to: p(0.24, 0.24), control: p(0.2, 0.15))
        path.move(to: p(0.78, 0.05)); path.addQuadCurve(to: p(0.76, 0.24), control: p(0.8, 0.15))

        // Windshield
        path.move(to: p(0.16, 0.27))
        path.addQuadCurve(to: p(0.84, 0.27), control: p(0.5, 0.22))
        path.addLine(to: p(0.78, 0.36))
        path.addQuadCurve(to: p(0.22, 0.36), control: p(0.5, 0.33))
        path.closeSubpath()

        // Roof + sunroof
        path.addRoundedRect(in: CGRect(x: r.minX + 0.2 * w, y: r.minY + 0.37 * h, width: 0.6 * w, height: 0.36 * h),
                            cornerSize: CGSize(width: 0.08 * w, height: 0.03 * h))
        path.addRoundedRect(in: CGRect(x: r.minX + 0.32 * w, y: r.minY + 0.44 * h, width: 0.36 * w, height: 0.14 * h),
                            cornerSize: CGSize(width: 0.04 * w, height: 0.02 * h))

        // Roof rails
        path.move(to: p(0.26, 0.4)); path.addLine(to: p(0.26, 0.7))
        path.move(to: p(0.74, 0.4)); path.addLine(to: p(0.74, 0.7))

        // Rear window
        path.move(to: p(0.22, 0.74))
        path.addQuadCurve(to: p(0.78, 0.74), control: p(0.5, 0.76))
        path.addLine(to: p(0.82, 0.82))
        path.addQuadCurve(to: p(0.18, 0.82), control: p(0.5, 0.85))
        path.closeSubpath()

        // Side windows
        path.move(to: p(0.12, 0.38)); path.addLine(to: p(0.12, 0.72))
        path.move(to: p(0.88, 0.38)); path.addLine(to: p(0.88, 0.72))
        // Door seams
        path.move(to: p(0.04, 0.5)); path.addLine(to: p(0.16, 0.5))
        path.move(to: p(0.84, 0.5)); path.addLine(to: p(0.96, 0.5))

        // Mirrors
        path.addEllipse(in: CGRect(x: r.minX - 0.04 * w, y: r.minY + 0.3 * h, width: 0.1 * w, height: 0.035 * h))
        path.addEllipse(in: CGRect(x: r.minX + 0.94 * w, y: r.minY + 0.3 * h, width: 0.1 * w, height: 0.035 * h))

        // Wheels hint
        for (x, y) in [(0.02, 0.15), (0.92, 0.15), (0.02, 0.76), (0.92, 0.76)] {
            path.addRoundedRect(in: CGRect(x: r.minX + x * w, y: r.minY + y * h, width: 0.06 * w, height: 0.09 * h),
                                cornerSize: CGSize(width: 0.02 * w, height: 0.02 * w))
        }

        // Lights
        path.move(to: p(0.12, 0.015)); path.addLine(to: p(0.3, 0.008))
        path.move(to: p(0.88, 0.015)); path.addLine(to: p(0.7, 0.008))
        path.move(to: p(0.1, 0.985)); path.addLine(to: p(0.28, 0.992))
        path.move(to: p(0.9, 0.985)); path.addLine(to: p(0.72, 0.992))
        return path
    }
}

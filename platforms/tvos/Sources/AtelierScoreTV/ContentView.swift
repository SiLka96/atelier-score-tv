import SwiftUI

// MARK: - Atelier Quiet-Luxury Design Tokens
private enum AtelierPalette {
    static let alabaster = Color(red: 234 / 255, green: 231 / 255, blue: 225 / 255)      // #EAE7E1
    static let ivory = Color(red: 250 / 255, green: 248 / 255, blue: 245 / 255)          // #FAF8F5
    static let charcoal = Color(red: 28 / 255, green: 27 / 255, blue: 25 / 255)          // #1C1B19
    static let charcoalSoft = Color(red: 42 / 255, green: 40 / 255, blue: 37 / 255)      // #2A2825
    static let champagne = Color(red: 169 / 255, green: 129 / 255, blue: 77 / 255)       // #A9814D
    static let champagneLight = Color(red: 212 / 255, green: 180 / 255, blue: 131 / 255) // #D4B483
    static let terracotta = Color(red: 200 / 255, green: 109 / 255, blue: 81 / 255)      // #C86D51
    static let slate = Color(red: 91 / 255, green: 124 / 255, blue: 153 / 255)           // #5B7C99
}

enum ScoreMode: String, CaseIterable, Identifiable {
    case padel = "PADEL"
    case team = "TEAM"
    case hiit = "HIIT"
    case poker = "POKER"

    var id: String { rawValue }

    var subtitle: String {
        switch self {
        case .padel: return "Golden Point · Sets"
        case .team: return "Match · Clock"
        case .hiit: return "Rounds · Intervals"
        case .poker: return "Blinds · Structure"
        }
    }

    var leftLabel: String {
        switch self {
        case .padel: return "NORTH"
        case .team: return "HOME"
        case .hiit: return "ROUND"
        case .poker: return "SMALL BLIND"
        }
    }

    var rightLabel: String {
        switch self {
        case .padel: return "SOUTH"
        case .team: return "AWAY"
        case .hiit: return "WORK (S)"
        case .poker: return "BIG BLIND"
        }
    }
}

struct ContentView: View {
    @EnvironmentObject private var storeKit: StoreKitManager
    @EnvironmentObject private var remoteListener: LocalRemoteListener

    @State private var selectedMode: ScoreMode = .padel
    @State private var leftScore: Int = 0
    @State private var rightScore: Int = 0
    @State private var isDarkTheme: Bool = true
    @FocusState private var focusedMode: ScoreMode?

    private let padelScale = ["0", "15", "30", "40", "AD"]

    private var background: Color { isDarkTheme ? AtelierPalette.charcoal : AtelierPalette.alabaster }
    private var surface: Color { isDarkTheme ? AtelierPalette.charcoalSoft : AtelierPalette.ivory }
    private var primaryText: Color { isDarkTheme ? AtelierPalette.ivory : AtelierPalette.charcoal }
    private var accent: Color { isDarkTheme ? AtelierPalette.champagneLight : AtelierPalette.champagne }

    var body: some View {
        ZStack {
            background.ignoresSafeArea()

            VStack(spacing: 40) {
                // Header
                HStack(alignment: .center) {
                    HStack(spacing: 16) {
                        Text("atelier")
                            .font(.system(size: 46, weight: .regular, design: .serif))
                            .foregroundColor(primaryText)
                        Circle()
                            .fill(accent)
                            .frame(width: 10, height: 10)
                        Text("SCORE")
                            .font(.system(size: 28, weight: .semibold))
                            .tracking(8)
                            .foregroundColor(primaryText.opacity(0.88))
                    }

                    Spacer()

                    HStack(spacing: 24) {
                        Button(action: { isDarkTheme.toggle() }) {
                            Text(isDarkTheme ? "ALABASTER" : "CHARCOAL")
                                .font(.system(size: 20, weight: .medium))
                                .tracking(3)
                        }
                        .buttonStyle(.bordered)

                        Text(storeKit.isProUnlocked ? "CLUB PRO · ACTIVE" : "CLUB PRO")
                            .font(.system(size: 20, weight: .semibold))
                            .tracking(3)
                            .padding(.horizontal, 24)
                            .padding(.vertical, 12)
                            .background(
                                Capsule().fill(accent.opacity(storeKit.isProUnlocked ? 0.28 : 0.16))
                            )
                            .overlay(
                                Capsule().strokeBorder(accent, lineWidth: 1.5)
                            )
                            .foregroundColor(accent)
                    }
                }
                .padding(.horizontal, 80)
                .padding(.top, 56)

                // 1x4 Focusable Mode Cards
                HStack(spacing: 28) {
                    ForEach(ScoreMode.allCases) { mode in
                        Button {
                            selectedMode = mode
                            leftScore = 0
                            rightScore = 0
                        } label: {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(mode.rawValue)
                                    .font(.system(size: 26, weight: .semibold))
                                    .tracking(4)
                                    .foregroundColor(selectedMode == mode ? accent : primaryText)
                                Text(mode.subtitle)
                                    .font(.system(size: 18, weight: .regular))
                                    .foregroundColor(primaryText.opacity(0.65))
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 24)
                            .padding(.horizontal, 28)
                            .background(
                                RoundedRectangle(cornerRadius: 18)
                                    .fill(surface)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 18)
                                    .strokeBorder(
                                        selectedMode == mode ? accent : primaryText.opacity(0.14),
                                        lineWidth: selectedMode == mode ? 2.5 : 1
                                    )
                            )
                        }
                        .buttonStyle(.card)
                        .focused($focusedMode, equals: mode)
                    }
                }
                .padding(.horizontal, 80)

                // Active Dual Scoreboard Tablet
                HStack(spacing: 36) {
                    scorePanel(
                        title: selectedMode.leftLabel,
                        value: formattedLeft,
                        accentColor: AtelierPalette.slate,
                        onIncrement: { leftScore += 1 },
                        onDecrement: { leftScore = max(0, leftScore - 1) }
                    )

                    scorePanel(
                        title: selectedMode.rightLabel,
                        value: formattedRight,
                        accentColor: AtelierPalette.terracotta,
                        onIncrement: { rightScore += 1 },
                        onDecrement: { rightScore = max(0, rightScore - 1) }
                    )
                }
                .padding(.horizontal, 80)

                // Footer Remote Status
                HStack {
                    Text("LAN REMOTE · \(remoteListener.endpointDescription)")
                        .font(.system(size: 18, weight: .medium, design: .monospaced))
                        .foregroundColor(primaryText.opacity(0.6))
                    Spacer()
                    Button("RESET") {
                        leftScore = 0
                        rightScore = 0
                    }
                    .buttonStyle(.bordered)
                }
                .padding(.horizontal, 80)
                .padding(.bottom, 48)
            }
        }
        .onAppear {
            focusedMode = .padel
        }
    }

    private var formattedLeft: String {
        switch selectedMode {
        case .padel: return padelScale[leftScore % padelScale.count]
        case .team: return "\(leftScore)"
        case .hiit: return "\(leftScore + 1)"
        case .poker: return "\(25 * (leftScore + 1))"
        }
    }

    private var formattedRight: String {
        switch selectedMode {
        case .padel: return padelScale[rightScore % padelScale.count]
        case .team: return "\(rightScore)"
        case .hiit: return "\(20 + rightScore * 10)"
        case .poker: return "\(50 * (leftScore + 1))"
        }
    }

    @ViewBuilder
    private func scorePanel(
        title: String,
        value: String,
        accentColor: Color,
        onIncrement: @escaping () -> Void,
        onDecrement: @escaping () -> Void
    ) -> some View {
        VStack(spacing: 24) {
            Capsule()
                .fill(accentColor)
                .frame(width: 120, height: 6)

            Text(title)
                .font(.system(size: 24, weight: .semibold))
                .tracking(6)
                .foregroundColor(accent)

            Text(value)
                .font(.system(size: 170, weight: .thin).monospacedDigit())
                .foregroundColor(primaryText)
                .minimumScaleFactor(0.5)

            HStack(spacing: 24) {
                Button(action: onDecrement) {
                    Text("−")
                        .font(.system(size: 32, weight: .medium))
                        .frame(width: 96)
                }
                .buttonStyle(.bordered)

                Button(action: onIncrement) {
                    Text("+")
                        .font(.system(size: 32, weight: .medium))
                        .frame(width: 96)
                }
                .buttonStyle(.borderedProminent)
                .tint(accentColor)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.vertical, 40)
        .background(
            RoundedRectangle(cornerRadius: 24)
                .fill(surface)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 24)
                .strokeBorder(primaryText.opacity(0.12), lineWidth: 1)
        )
    }
}

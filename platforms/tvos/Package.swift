// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AtelierScoreTV",
    platforms: [
        .tvOS(.v16)
    ],
    products: [
        .executable(name: "AtelierScoreTV", targets: ["AtelierScoreTV"])
    ],
    targets: [
        .executableTarget(
            name: "AtelierScoreTV",
            path: "Sources/AtelierScoreTV"
        )
    ]
)

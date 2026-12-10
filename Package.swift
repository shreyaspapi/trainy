// swift-tools-version: 6.2
import Foundation
import PackageDescription

// TrainyCore holds everything that is not UI: models, the backend client, and
// the logic that turns backend data into what the screens show. It has no
// SwiftUI or MapKit in it, so its tests run on any machine:
//
//     TRAINY_CORE_ONLY=1 swift test
//
// (The variable leaves the SwiftUI target out, which cannot build off Apple platforms.)
let coreOnly = ProcessInfo.processInfo.environment["TRAINY_CORE_ONLY"] != nil

var products: [Product] = [.library(name: "TrainyCore", targets: ["TrainyCore"])]
var targets: [Target] = [
    .target(name: "TrainyCore", swiftSettings: [.swiftLanguageMode(.v5)]),
    .testTarget(
        name: "TrainyCoreTests",
        dependencies: ["TrainyCore"],
        swiftSettings: [.swiftLanguageMode(.v5)]
    ),
]

if !coreOnly {
    products.insert(.library(name: "Trainy", targets: ["Trainy"]), at: 0)
    targets.append(.target(name: "Trainy", dependencies: ["TrainyCore"], swiftSettings: [.swiftLanguageMode(.v5)]))
}

let package = Package(
    name: "Trainy",
    platforms: [.iOS(.v26), .macOS(.v14)],
    products: products,
    targets: targets
)

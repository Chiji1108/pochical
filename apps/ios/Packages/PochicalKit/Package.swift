// swift-tools-version: 6.2
import PackageDescription

// What the app and its widgets share that is written by hand: the logic
// spec/ describes, checked against spec/vectors, and the database.
let package = Package(
  name: "PochicalKit",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [
    .library(name: "PochicalKit", targets: ["PochicalKit"])
  ],
  dependencies: [
    .package(path: "../PochicalDesign"),
    .package(path: "../PochicalProto"),
    .package(url: "https://github.com/pointfreeco/sqlite-data.git", exact: "1.13.0"),
    // SQLiteData's own, for the device's defaults read through @Shared.
    .package(url: "https://github.com/pointfreeco/swift-sharing", exact: "2.10.1"),
    .package(url: "https://github.com/connectrpc/connect-swift.git", exact: "1.2.3"),
    // SQLiteData's own, for ValueObservation, which it does not export.
    .package(url: "https://github.com/groue/GRDB.swift", exact: "7.12.1"),
    // PochicalProto's, for Message, which it does not export.
    .package(url: "https://github.com/apple/swift-protobuf.git", exact: "1.41.0"),
    // libwebp, for writing a sticker as WebP, which iOS does not write.
    .package(url: "https://github.com/SDWebImage/libwebp-Xcode.git", exact: "1.6.0"),
    // The app's image pipeline, whose caches keep each group's photos apart.
    .package(url: "https://github.com/kean/Nuke", exact: "14.0.0"),
  ],
  targets: [
    .target(
      name: "PochicalKit",
      dependencies: [
        "PochicalDesign",
        "PochicalProto",
        .product(name: "SQLiteData", package: "sqlite-data"),
        .product(name: "Sharing", package: "swift-sharing"),
        .product(name: "Connect", package: "connect-swift"),
        .product(name: "GRDB", package: "GRDB.swift"),
        .product(name: "SwiftProtobuf", package: "swift-protobuf"),
        .product(name: "libwebp", package: "libwebp-Xcode"),
        .product(name: "Nuke", package: "Nuke"),
      ]
    ),
    .testTarget(
      name: "PochicalKitTests",
      dependencies: [
        "PochicalKit", .product(name: "SwiftProtobuf", package: "swift-protobuf"),
        .product(name: "Nuke", package: "Nuke"),
        .product(name: "Sharing", package: "swift-sharing"),
      ]
    ),
  ]
)

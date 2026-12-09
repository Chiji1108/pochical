import Foundation
import PochicalProto
import SQLiteData
import SwiftProtobuf
import Testing

@testable import PochicalKit

/// A Settings on a store of its own, synced with a fresh database.
@MainActor private func syncedSettings() throws -> (Settings, any DatabaseWriter, () -> Void) {
  let suite = "test-\(UUID())"
  let store = try #require(UserDefaults(suiteName: suite))
  let database = try appDatabase()
  let settings = Settings(store: store)
  settings.sync(with: database)
  return (settings, database, { store.removePersistentDomain(forName: suite) })
}

@MainActor @Test func aPreferenceChangedGoesAsAnEditAndTheDevicesOwnStayBehind() throws {
  let (settings, database, done) = try syncedSettings()
  defer { done() }
  settings.device.week.start = 1
  settings.device.appearance = .dark
  settings.device.picture.dark = true
  let sent = try database.read { db in
    try OutboxEdit.order(by: \.id).fetchAll(db).map {
      try Pochical_V1_Change(serializedBytes: $0.change).preference
    }
  }
  #expect(sent.map(\.key) == ["week.v2"])
  // Only what was chosen goes, the rest left to the app's defaults.
  let week = try Pochical_V1_WeekPreferenceV2(serializedBytes: try #require(sent.first).message)
  #expect(week == .with { $0.start = 1 })
}

@MainActor @Test func aPreferenceFromTheAccountIsTakenAndSentNowhere() async throws {
  let (settings, database, done) = try syncedSettings()
  defer { done() }
  try await database.write { db in
    var value = Pochical_V1_PreferenceValue()
    value.key = "theme.v2"
    value.message = try Pochical_V1_ThemePreferenceV2.with { $0.id = "zen" }.serializedData()
    var change = Pochical_V1_Change()
    change.cursor = 1
    change.preference = value
    try OwnValues.take(change, in: db)
  }
  for _ in 0..<100 where settings.device.theme != .zen {
    try await Task.sleep(for: .milliseconds(10))
  }
  #expect(settings.device.theme == .zen)
  #expect(try await database.read { try OutboxEdit.fetchCount($0) } == 0)
}

@Test func aPreferenceWithNothingChosenIsKeptAsNoBytes() async throws {
  // The heading with nothing chosen, which encodes to no bytes, still a
  // value kept rather than none.
  let database = try appDatabase()
  try await database.write { db in
    var value = Pochical_V1_PreferenceValue()
    value.key = "heading.v2"
    value.message = try Pochical_V1_HeadingPreferenceV2().serializedData()
    var change = Pochical_V1_Change()
    change.cursor = 1
    change.preference = value
    try OwnValues.take(change, in: db)
  }
  let kept = try await database.read { try PreferenceRow.find("heading.v2").fetchOne($0) }
  #expect(kept?.value == Data())
}

@Test func anUnreadablePreferenceLeavesTheDevicesOwn() throws {
  var device = DeviceSettings()
  device.week.start = 1
  var look = Look()
  look.style = .emoji
  device.adopt(["week.v2": Data([0xFF]), "look.v2": try look.message.serializedData()])
  #expect(device.week.start == 1)
  #expect(device.look.style == .emoji)
}

/// A value as the vectors write it, JSON of any shape.
enum JSONValue: Codable, Equatable, Sendable {
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  init(from decoder: any Swift.Decoder) throws {
    let container = try decoder.singleValueContainer()
    if let bool = try? container.decode(Bool.self) {
      self = .bool(bool)
    } else if let number = try? container.decode(Double.self) {
      self = .number(number)
    } else if let string = try? container.decode(String.self) {
      self = .string(string)
    } else if let array = try? container.decode([JSONValue].self) {
      self = .array(array)
    } else {
      self = .object(try container.decode([String: JSONValue].self))
    }
  }

  func encode(to encoder: any Swift.Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .bool(let bool): try container.encode(bool)
    case .number(let number): try container.encode(number)
    case .string(let string): try container.encode(string)
    case .array(let array): try container.encode(array)
    case .object(let object): try container.encode(object)
    }
  }
}

struct PreferenceVectors: Decodable {
  struct Case: VectorCase {
    let name: String
    let key: String
    let value: JSONValue
  }

  /// A value, and what a device holds for its key once it takes it.
  struct Taken: VectorCase {
    let name: String
    let key: String
    let value: JSONValue
    let expected: JSONValue
  }

  let messages: [String: String]
  let messagesV1: [String: String]
  let defaults: [String: JSONValue]
  let roundTrips: [Case]
  let takenAs: [Taken]
  let unreadable: [Case]
  let fromV1: [Taken]
  let unreadableV1: [Case]
}

/// The message `key` names, with .v2 or without.
private func message(of key: String) -> (any SwiftProtobuf.Message.Type)? {
  DeviceSettings.preferenceParts.lazy.compactMap {
    $0.key == key ? $0.message : $0.keyV1 == key ? $0.messageV1 : nil
  }.first
}

/// A message as JSON, so the vectors' values and the device's compare alike.
private func json(_ message: any SwiftProtobuf.Message) throws -> JSONValue {
  try JSONDecoder().decode(JSONValue.self, from: message.jsonUTF8Data())
}

/// What the device holds for each key, as JSON of the key's message.
private func held(by device: DeviceSettings) throws -> [String: JSONValue] {
  try Dictionary(
    uniqueKeysWithValues: device.preferences.map { key, value in
      (key, try json(try #require(message(of: key)).init(serializedBytes: value)))
    })
}

/// The vectors' values, read as each key's message and written as JSON again.
private func read(_ values: [String: JSONValue]) throws -> [String: JSONValue] {
  try Dictionary(
    uniqueKeysWithValues: values.map { key, value in
      (key, try json(try #require(message(of: key)).init(jsonUTF8Data: JSONEncoder().encode(value))))
    })
}

/// The account's values, as the vectors write them, as a device takes them:
/// each its key's message encoded, and for a key the app has none of, any
/// bytes.
private func account(_ values: [String: JSONValue]) throws -> [String: Data] {
  try Dictionary(
    uniqueKeysWithValues: values.map { key, value in
      let json = try JSONEncoder().encode(value)
      return (key, try message(of: key).map { try $0.init(jsonUTF8Data: json).serializedData() } ?? json)
    })
}

@Test func eachKeyIsTheMessageItNames() throws {
  let parts = DeviceSettings.preferenceParts
  let vectors = try vectors("preferences", as: PreferenceVectors.self)
  #expect(
    Dictionary(uniqueKeysWithValues: parts.map { ($0.key, $0.message.protoMessageName) })
      == vectors.messages)
  #expect(
    Dictionary(uniqueKeysWithValues: parts.map { ($0.keyV1, $0.messageV1.protoMessageName) })
      == vectors.messagesV1)
}

@Test func aDeviceWhereNothingWasSetHoldsEachKeysDefault() throws {
  #expect(try held(by: DeviceSettings()) == read(vectors("preferences", as: PreferenceVectors.self).defaults))
}

@Test(arguments: try vectors("preferences", as: PreferenceVectors.self).roundTrips)
func aPreferenceTakenIsHeldAgain(_ vector: PreferenceVectors.Case) throws {
  var device = DeviceSettings()
  device.adopt(try account([vector.key: vector.value]))
  var expected = try vectors("preferences", as: PreferenceVectors.self).defaults
  expected[vector.key] = vector.value
  #expect(try held(by: device) == read(expected))
}

@Test(arguments: try vectors("preferences", as: PreferenceVectors.self).takenAs)
func aPreferenceIsHeldAsTheDeviceTookIt(_ vector: PreferenceVectors.Taken) throws {
  var device = DeviceSettings()
  device.adopt(try account([vector.key: vector.value]))
  #expect(try held(by: device)[vector.key] == read([vector.key: vector.expected])[vector.key])
}

@Test(arguments: try vectors("preferences", as: PreferenceVectors.self).unreadable)
func aPreferenceTheDeviceCannotTakeLeavesItsOwn(_ vector: PreferenceVectors.Case) throws {
  let held = try account(
    Dictionary(
      try vectors("preferences", as: PreferenceVectors.self).roundTrips.map { ($0.key, $0.value) },
      uniquingKeysWith: { _, new in new }))
  var device = DeviceSettings()
  device.adopt(held)
  let before = device
  // The account holds the value beside those it held.
  device.adopt(held.merging(try account([vector.key: vector.value])) { _, new in new })
  #expect(device == before)
}

@Test(arguments: try vectors("preferences", as: PreferenceVectors.self).fromV1)
func aPreferenceOfAnAppBefore170IsTakenAsWhatWasChosen(_ vector: PreferenceVectors.Taken) throws {
  let part = try #require(DeviceSettings.preferenceParts.first { $0.keyV1 == vector.key })
  var device = DeviceSettings()
  device.adopt(try account([vector.key: vector.value]))
  #expect(try held(by: device)[part.key] == read([part.key: vector.expected])[part.key])
}

@Test(arguments: try vectors("preferences", as: PreferenceVectors.self).unreadableV1)
func anUnreadablePreferenceOfAnAppBefore170LeavesTheDevicesOwn(_ vector: PreferenceVectors.Case) throws {
  var device = DeviceSettings()
  device.adopt(try account([vector.key: vector.value]))
  #expect(device == DeviceSettings())
}

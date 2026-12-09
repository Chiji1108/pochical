import Foundation
import PochicalDesign
import SQLiteData
import Sharing
import Testing

@testable import PochicalKit

/// Runs `body` with the app's defaults in a store of its own, which it is
/// handed to fill or read as the app before @Shared did.
private func withStore(_ body: (UserDefaults) throws -> Void) throws {
  let suite = "test-\(UUID())"
  let store = try #require(UserDefaults(suiteName: suite))
  defer { store.removePersistentDomain(forName: suite) }
  try withDependencies { $0.defaultAppStorage = store } operation: { try body(store) }
}

@Test func whatADeviceKeptReadsAsItWas() throws {
  try withStore { store in
    // As the app kept them before @Shared.
    store.set(true, forKey: "firstRunDone")
    store.set(true, forKey: "accountDeleted")
    store.set(true, forKey: "reminderOffered")
    store.set(true, forKey: "reminderOfferPending")
    store.set("group-1", forKey: "openGroup")
    let history = ReviewHistory(
      firstOpened: Day(year: 2026, month: 9, day: 1),
      lastOpened: Day(year: 2026, month: 11, day: 30), openDays: 12, openMonths: 3,
      lastAsked: ReviewHistory.Ask(day: Day(year: 2026, month: 10, day: 1), version: "1.5.0"))
    store.set(try JSONEncoder().encode(history), forKey: "reviewHistory")

    #expect(Shared(.firstRunDone).wrappedValue)
    #expect(Shared(.accountDeleted).wrappedValue)
    #expect(Shared(.reminderOffered).wrappedValue)
    #expect(Shared(.reminderOfferPending).wrappedValue)
    #expect(Shared(.openGroup).wrappedValue == "group-1")
    #expect(Shared(.reviewHistory).wrappedValue == history)
  }
}

@Test func whatIsKeptNowIsKeptAsBefore() throws {
  try withStore { store in
    #expect(!Shared(.firstRunDone).wrappedValue)
    #expect(Shared(.openGroup).wrappedValue == nil)
    #expect(Shared(.reviewHistory).wrappedValue == nil)

    Shared(.firstRunDone).withLock { $0 = true }
    Shared(.reminderOffered).withLock { $0 = true }
    Shared(.openGroup).withLock { $0 = "group-2" }
    let history = ReviewHistory.opened(nil, on: Day(year: 2026, month: 12, day: 7))
    Shared(.reviewHistory).withLock { $0 = history }

    // Read as the app read them before @Shared, so a device going back to
    // an older build reads them too.
    #expect(store.object(forKey: "firstRunDone") as? Bool == true)
    #expect(store.object(forKey: "reminderOffered") as? Bool == true)
    #expect(store.string(forKey: "openGroup") == "group-2")
    let data = try #require(store.data(forKey: "reviewHistory"))
    #expect(try JSONDecoder().decode(ReviewHistory.self, from: data) == history)

    Shared(.openGroup).withLock { $0 = nil }
    #expect(store.object(forKey: "openGroup") == nil)
  }
}

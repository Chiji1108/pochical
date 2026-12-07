import Foundation
import Sharing

// What the app keeps in this device's own defaults, never synced, read and
// written through `@Shared`. Each stays under the key and in the type it was
// first kept as (a Bool, a String, ReviewHistory's JSON as Data), as what a
// device stores is the person's. A launch argument setting one, as the UI
// tests do, gives it in that type: `-firstRunDone '<true/>'`, not `YES`.

extension SharedKey where Self == AppStorageKey<Bool>.Default {
  /// はじめの設定 is done on this device.
  public static var firstRunDone: Self { Self[.appStorage("firstRunDone"), default: false] }
  /// The account was just deleted, which the welcome says.
  public static var accountDeleted: Self { Self[.appStorage("accountDeleted"), default: false] }
  /// The reminders were offered once, never again whatever the answer.
  public static var reminderOffered: Self { Self[.appStorage("reminderOffered"), default: false] }
  /// A repeating order was set up, and the calendar is to offer them.
  public static var reminderOfferPending: Self {
    Self[.appStorage("reminderOfferPending"), default: false]
  }
}

extension SharedKey where Self == AppStorageKey<String?> {
  /// The group picked last in グループ, which the app opens on again.
  public static var openGroup: Self { .appStorage("openGroup") }
}

extension SharedKey where Self == AppStorageKey<ReviewHistory?> {
  /// This device's use, for the store's review prompt (spec/review.md).
  public static var reviewHistory: Self { .appStorage("reviewHistory") }
}

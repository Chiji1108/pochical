import XCTest

/// カレンダー, the calendars' page (spec/calendar.md, Calendars), opened from
/// the calendar menu in a sheet and from 設定 over it: one page in both, each
/// calendar's カレンダーの設定 pushed over it, and deleting one going back to
/// it.
@MainActor
final class CalendarsPageTests: XCTestCase {
  private let app = XCUIApplication()
  private var page: XCUIElement { app.navigationBars["カレンダー"] }

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.orientation = .portrait
    app.launchPastFirstRun(["-sample"])
  }

  func testTheCalendarsPageFromTheMenuAndFromSettings() throws {
    openMenu()
    XCTAssertFalse(picking.exists, "one calendar is not picked")
    snap("menu-one", of: app)
    app.buttons["カレンダーを追加"].tap()
    makePlans(named: "推し活")
    openMenu()
    snap("menu", of: app)
    XCTAssertTrue(picking.exists, "two are")
    app.buttons["シフト"].tap()
    XCTAssertTrue(app.buttons["カレンダー、シフト"].waitForExistence(timeout: 5), "the one picked is shown")
    openMenu()
    app.buttons["カレンダーを編集…"].tap()
    XCTAssertTrue(page.waitForExistence(timeout: 5), "カレンダー opens from the menu")
    app.collectionViews.buttons["カレンダーを追加"].tap()
    makePlans(named: "けんた")
    XCTAssertTrue(row("けんた").waitForExistence(timeout: 5), "the new one is listed")
    snap("list", of: app)
    page.buttons["並び替え"].tap()
    snap("sorting", of: app)
    page.buttons["完了"].tap()

    // A name typed is kept as the page is left.
    row("推し活").tap()
    let field = app.textFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 5), "its settings open")
    field.tap()
    field.typeText("2")
    let renamed = try XCTUnwrap(field.value as? String)
    back(from: "推し活")
    XCTAssertTrue(row(renamed).waitForExistence(timeout: 5), "renamed as it is left")
    row("シフト").tap()
    XCTAssertTrue(app.navigationBars["シフト"].waitForExistence(timeout: 5), "titled with its name")
    let off = app.switches["休みの日は入れない"].switches.firstMatch
    XCTAssertEqual(off.value as? String, "0", "off to begin with")
    off.tap()
    XCTAssertTrue(settled { off.value as? String == "1" }, "blank days are off")
    off.tap()
    XCTAssertTrue(settled { off.value as? String == "0" }, "and back")
    snap("settings-shifts", of: app)
    back(from: "シフト")
    delete(renamed)
    page.buttons["閉じる"].tap()

    app.tab("設定").tap()
    let way = app.collectionViews.buttons["カレンダー"]
    for _ in 0..<3 where !way.isHittable { app.collectionViews.firstMatch.swipeUp() }
    way.tap()
    XCTAssertTrue(page.waitForExistence(timeout: 5), "カレンダー opens from 設定")
    snap("list-settings", of: app)
    delete("けんた")
    XCTAssertFalse(page.buttons["並び替え"].exists, "one calendar has no order")
    row("シフト").tap()
    XCTAssertTrue(app.navigationBars["シフト"].waitForExistence(timeout: 5), "the last one opens")
    app.collectionViews.firstMatch.swipeUp()
    XCTAssertFalse(app.buttons["カレンダーを消す"].exists, "the last calendar is not deleted")
    snap("settings-last", of: app)
  }

  /// The calendar menu's calendars to pick from, by their heading.
  private var picking: XCUIElement {
    app.staticTexts["表示するカレンダー"]
  }

  private func row(_ name: String) -> XCUIElement {
    app.collectionViews.buttons[name]
  }

  private func back(from name: String) {
    app.navigationBars[name].buttons["BackButton"].tap()
    XCTAssertTrue(page.waitForExistence(timeout: 5), "back is カレンダー")
  }

  /// Deletes the calendar `name` from its settings, which go back to
  /// カレンダー alone, still there.
  private func delete(_ name: String) {
    row(name).tap()
    XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5), "\(name) opens")
    snap("settings-\(name)", of: app)
    let button = app.buttons["カレンダーを消す"]
    for _ in 0..<3 where !(button.exists && button.isHittable) {
      app.collectionViews.firstMatch.swipeUp()
    }
    button.tap()
    app.alerts.buttons["消す"].tap()
    XCTAssertTrue(page.waitForExistence(timeout: 5), "deleting goes back to カレンダー")
    XCTAssertTrue(settled { self.row(name).exists == false }, "\(name) is gone")
    XCTAssertTrue(settled { self.row("シフト").isHittable }, "カレンダー stays open")
  }

  /// The heading's calendar button, not the tab of the name.
  private func openMenu() {
    let save = app.buttons["この月のシフトを保存"]
    XCTAssertTrue(save.waitForExistence(timeout: 15), "the calendar's heading shows")
    let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'カレンダー'"))
      .allElementsBoundByIndex.first { abs($0.frame.midY - save.frame.midY) < 4 }
    button?.tap()
    XCTAssertTrue(app.buttons["カレンダーを編集…"].waitForExistence(timeout: 5), "the menu opens")
  }

  private func makePlans(named name: String) {
    let field = app.textFields.firstMatch
    XCTAssertTrue(field.waitForExistence(timeout: 5), "カレンダーを追加 opens")
    field.tap()
    field.typeText(name)
    app.segmentedControls.buttons["予定"].tap()
    app.navigationBars["カレンダーを追加"].buttons["追加"].tap()
    XCTAssertTrue(
      settled { !self.app.navigationBars["カレンダーを追加"].exists }, "\(name) is made")
  }
}

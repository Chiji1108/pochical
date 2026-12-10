import XCTest

/// カレンダー, the calendars' page (spec/calendar.md, Calendars), opened from
/// the calendar menu in a sheet and from 設定 over it: one page in both, each
/// calendar's カレンダーの設定 pushed over it, and deleting one going back to
/// it; and the calendar menu's check of those shown, several side by side.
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

  /// Two checked in the menu, which stays open, are a table of the month
  /// to look over; the month turned to is kept from one to several and
  /// back, as a calendar's name tapped shows it alone.
  func testSeveralCalendarsAreSideBySide() throws {
    openMenu()
    app.buttons["カレンダーを追加"].tap()
    makePlans(named: "推し活")
    XCTAssertTrue(app.buttons["カレンダー、推し活"].waitForExistence(timeout: 5), "the new one is shown alone")
    snap("month-named", of: XCUIScreen.main)
    let thisMonth = app.monthTitle.label
    app.swipeLeft()
    XCTAssertTrue(settled { self.app.monthTitle.label != thisMonth }, "the next month shows")
    let month = app.monthTitle.label

    openMenu()
    app.buttons["シフト"].tap()
    XCTAssertTrue(
      app.buttons["カレンダー、2個のカレンダー"].waitForExistence(timeout: 5), "both are shown")
    XCTAssertTrue(picking.exists, "the menu stays open")
    snap("menu-two", of: XCUIScreen.main)
    closeMenu()
    XCTAssertEqual(app.monthTitle.label, month, "the month shown is kept")
    XCTAssertTrue(
      day(holding: "、シフト：").waitForExistence(timeout: 5), "a day's row says each calendar's")
    XCTAssertFalse(app.buttons["ポチポチ入力"].exists, "nothing is entered")
    XCTAssertFalse(app.buttons["この月のシフトを保存"].exists, "nor saved")
    snap("table", of: XCUIScreen.main)
    app.swipeRight()
    XCTAssertTrue(settled { self.app.monthTitle.label == thisMonth }, "the months turn by swiping")
    let today = day(holding: "今日、")
    XCTAssertTrue(settled { today.isHittable }, "this month's opens with today in sight")
    snap("table-today", of: XCUIScreen.main)
    let name = app.buttons["推し活"]
    for side in [UIDeviceOrientation.landscapeLeft, .portrait] {
      XCUIDevice.shared.orientation = side
      XCTAssertTrue(
        settled {
          (self.app.frame.width > self.app.frame.height) == side.isLandscape
            && abs(today.frame.maxX - name.frame.maxX) < 1
        }, "turned, the rows are under their names: \(today.frame), \(name.frame)")
    }
    app.swipeUp(velocity: .fast)
    app.swipeLeft()
    XCTAssertTrue(settled { self.app.monthTitle.label == month }, "the next month again")

    app.buttons["シフト"].tap()
    XCTAssertTrue(app.buttons["カレンダー、シフト"].waitForExistence(timeout: 5), "the one tapped is alone")
    XCTAssertTrue(app.buttons["ポチポチ入力"].waitForExistence(timeout: 5), "it is its month again")
    XCTAssertEqual(app.monthTitle.label, month, "the same one")
    openMenu()
    app.buttons["シフト"].tap()
    XCTAssertTrue(picking.exists, "the menu stays open")
    closeMenu()
    XCTAssertTrue(app.buttons["カレンダー、シフト"].exists, "the last one stays on")

    // 今月 brings this month's back with today in sight.
    openMenu()
    app.buttons["推し活"].tap()
    closeMenu()
    app.buttons["今月に戻る"].tap()
    XCTAssertTrue(settled { self.app.monthTitle.label == thisMonth }, "今月 is this month's")
    XCTAssertTrue(settled { today.isHittable }, "with today in sight")

    // One deleted leaves the table, the month again as one is left.
    openMenu()
    app.buttons["カレンダーを編集…"].tap()
    delete("推し活")
    page.buttons["閉じる"].tap()
    XCTAssertTrue(app.buttons["ポチポチ入力"].waitForExistence(timeout: 5), "one left is its month")
    XCTAssertEqual(app.monthTitle.label, thisMonth, "the same one still")
  }

  /// シフト by a シフトの期間 that began last month beside one by the month:
  /// from the page holding today, it shows its own holding it, named over
  /// it.
  func testTodaysPageIsNamedAcrossPeriods() throws {
    openMenu()
    app.buttons["カレンダーを追加"].tap()
    makePlans(named: "推し活")
    openMenu()
    app.buttons["カレンダーを編集…"].tap()
    pick("28日〜翌月27日")
    page.buttons["閉じる"].tap()
    openMenu()
    app.buttons["シフト"].tap()
    XCTAssertTrue(
      app.buttons["カレンダー、2個のカレンダー"].waitForExistence(timeout: 5), "both are shown")
    closeMenu()

    app.buttons["シフト"].tap()
    XCTAssertTrue(app.buttons["カレンダー、シフト"].waitForExistence(timeout: 5), "the one tapped is alone")
    let calendar = Calendar.current
    let began = calendar.dateComponents(
      [.year, .month], from: calendar.date(byAdding: .day, value: -27, to: .now)!)
    XCTAssertTrue(
      settled {
        self.app.monthTitle.label.hasPrefix("\(began.year!)年\(began.month!)月28日〜")
      }, "the period holding today is named")
    XCTAssertTrue(day(holding: "今日、").isHittable, "today is on it")
    snap("period-today", of: XCUIScreen.main)

    openMenu()
    app.buttons["カレンダーを編集…"].tap()
    pick("1日〜末日")
    delete("推し活")
  }

  /// Gives シフト the シフトの期間 named `period`, the menu's first or last,
  /// in its settings, from カレンダー and back to it.
  private func pick(_ period: String) {
    XCTAssertTrue(page.waitForExistence(timeout: 5), "カレンダー is open")
    row("シフト").tap()
    app.buttons.matching(NSPredicate(format: "label CONTAINS '1ページの期間'")).firstMatch.tap()
    let choice = app.buttons[period]
    let shown = app.buttons.matching(NSPredicate(format: "label MATCHES '[0-9]+日〜翌月[0-9]+日'"))
    // Dragged and held still at the end: a swipe closes the menu.
    for _ in 0..<6 where !(choice.exists && choice.isHittable) {
      let rows = shown.allElementsBoundByIndex.filter(\.isHittable)
      guard let first = rows.first, let last = rows.last else { break }
      let (from, to) = period == "1日〜末日" ? (first, last) : (last, first)
      from.press(forDuration: 0.05, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.3)
    }
    choice.tap()
    back(from: "シフト")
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

  /// A day's row of the table, its spoken words holding `words`.
  private func day(holding words: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words))
      .firstMatch
  }

  private func openMenu() {
    XCTAssertTrue(app.monthTitle.waitForExistence(timeout: 15), "the calendar's heading shows")
    XCTAssertTrue(settled { self.app.calendarButton?.isHittable == true }, "with its calendar button")
    app.calendarButton?.tap()
    XCTAssertTrue(app.buttons["カレンダーを編集…"].waitForExistence(timeout: 5), "the menu opens")
  }

  /// A tap outside it, on the month under it.
  private func closeMenu() {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.7)).tap()
    XCTAssertTrue(settled { !self.app.buttons["カレンダーを編集…"].exists }, "the menu closes")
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

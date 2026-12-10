import XCTest
@MainActor final class ProbeTmpTests: XCTestCase {
  func testWider() throws {
    let app = XCUIApplication()
    let dir = URL(filePath: "/private/tmp/claude-501/probe")
    app.launchPastFirstRun(["-sample"]); sleep(4)
    func menu() { app.calendarButton!.tap(); sleep(1) }
    for name in ["写真", "ヨガ", "読書"] {
      menu(); app.buttons["カレンダーを追加"].tap()
      let f = app.textFields.firstMatch; _ = f.waitForExistence(timeout: 5); f.tap(); f.typeText(name)
      app.segmentedControls.buttons["予定"].tap()
      app.navigationBars["カレンダーを追加"].buttons["追加"].tap(); sleep(2)
    }
    menu()
    for n in ["シフト", "推し活", "けんたの小学校の予定", "習いごと", "バンド", "旅行", "お母さん", "ジム", "写真", "ヨガ"] {
      app.buttons.matching(identifier: n).allElementsBoundByIndex.last!.tap(); sleep(1)
    }
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.8)).tap(); sleep(1)
    snap("wide-0", of: XCUIScreen.main, into: dir)
    for i in 1...3 {
      app.swipeLeft(); sleep(2)
      snap("wide-\(i)", of: XCUIScreen.main, into: dir)
    }
  }
}

import XCTest

/// The screens the stores' screenshots are drawn from (#806), photographed
/// in the order the app is walked rather than the stores': the sample
/// month's リマインド, its reminder of the evening before; the sample month
/// and 端末カレンダーに追加; 学生時代の友だち's 一覧, joined as まい, and
/// 職場のみんな's 全体チャット, joined as 佐藤; a page of a シフトの期間 from
/// the 15th; the month in 墨, in black and white (`Style.sumi`) with
/// 月と曜日 in English, and with
/// its shifts as letters (`Style.letters`); ポチポチ入力 halfway through the
/// month, the days it takes out entered again after; then, every picture
/// of the month taken, what changes its days: the widgets, each put on the
/// Home Screen in turn, in the app's look and in 墨, on each of today's
/// shifts the wall shows, those that can be set to someone also set to the
/// group's first member and to the group, and いまのシフト's once more with
/// a shift on; as it changes the job, 繰り返しを直す on a fixed cycle; and
/// last, as it leaves a group, グループの設定 of one made with an end. Each
/// is kept as the file `packages/prototype/src/lib/store-shots.ts` names.
/// Run by `mise run store:shots:ios`, against the local server it seeds;
/// skipped without it.
final class StoreScreenshotTests: XCTestCase {
  private var app: XCUIApplication!
  /// Where the screens are kept, and the script's invitation is.
  private var raw: URL!

  override func setUpWithError() throws {
    continueAfterFailure = false
    guard let dir = ProcessInfo.processInfo.environment["STORE_SHOTS_DIR"] else {
      throw XCTSkip("run by mise run store:shots:ios")
    }
    raw = URL(filePath: dir)
    app = XCUIApplication()
    // An iPad's pictures are of it on its side, as it opens (the tab bar at the top), where a
    // group's chat beside its column and the day's pane beside the month show (#1226).
    if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
  }

  /// What the cares' shot shows of the app as it starts: リマインド's
  /// reminder of the evening before, the next notification as its page
  /// draws it.
  @MainActor
  func test00Cares() throws {
    launch()
    app.tab("設定").tap()
    open(page: "リマインド")
    press("前日")
    XCTAssertTrue(app.navigationBars["リマインドを編集"].waitForExistence(timeout: 5), "the reminder opens")
    let next = NSPredicate(format: "label BEGINSWITH '次の通知'")
    let heading = app.staticTexts.matching(next).firstMatch
    let banner = app.otherElements.matching(NSPredicate(format: "label BEGINSWITH '通知：'")).firstMatch
    XCTAssertTrue(banner.waitForExistence(timeout: 5), "the next notification is drawn")
    // The page scrolled to its end, the notification with the page's own room under it: on an
    // iPad the page is a sheet, whose foot would otherwise cut through the notification's
    // backdrop. A phone's page is all on the screen.
    swipeUp(on: banner)
    XCTAssertTrue(heading.isHittable, "the heading is still in sight")
    // The notification under its heading, with as much room under it as its heading has over
    // it, and at its sides half the page's margin, which holds its backdrop, drawn wider than
    // it, and leaves out the scroll bar the scroll shows at the page's edge a while.
    let page = app.collectionViews.containing(next).firstMatch
    XCTAssertTrue(page.exists, "the reminder is a list")
    let room = banner.frame.minY - heading.frame.maxY
    let side = (banner.frame.minX - page.frame.minX) / 2
    try snap(
      "tile-reminder", from: heading.frame.minY, until: banner.frame.maxY + room,
      across: (banner.frame.minX - side)...(banner.frame.maxX + side))
  }

  @MainActor
  func test01Month() throws {
    launch()

    // 端末カレンダーに追加, with 自動で反映 turned on.
    let save = app.buttons["この月のシフトを保存"]
    XCTAssertTrue(save.waitForExistence(timeout: 10), "the month can be saved")
    save.tap()
    let item = app.buttons["端末カレンダーに追加"]
    XCTAssertTrue(item.waitForExistence(timeout: 5), "the menu offers the device's calendar")
    item.tap()
    XCTAssertTrue(
      app.navigationBars["端末カレンダーに追加"].waitForExistence(timeout: 10), "the sheet opens")
    let toggle = app.switches.matching(NSPredicate(format: "label BEGINSWITH '自動で反映'"))
      .firstMatch
    for _ in 0..<4 where !(toggle.exists && toggle.isHittable) { app.swipeUp() }
    toggle.switches.firstMatch.tap()
    XCTAssertEqual(toggle.value as? String, "1", "自動で反映 is on")
    snap("06-device-calendar", of: XCUIScreen.main, into: raw)
    try measure("06-device-calendar", ["reflect": toggle.frame])
  }

  /// The friends' group, joined as まい with ひよこ for a face, the name
  /// and the drawing picked there the usual ones from then on.
  @MainActor
  func test02Friends() throws {
    launch()
    try app.joins(invitation: raw.appending(path: "invite-friends"), named: "まい", face: "ひよこ")
    app.buttons["月で見る"].tap()
    // A day says everyone is off once all four's shifts are in the group, まい's sent from here
    // among them: the table is whole then. A row says its day as the calendar does, みんな休み,
    // then who has which shift (PochicalKit's spokenGroupDay).
    let together = app.buttons.matching(
      NSPredicate(format: "label MATCHES %@", "\(Self.spoken("[0-9]+", "[0-9]+"))(.+、)?みんな休み、.*"))
    XCTAssertTrue(together.firstMatch.waitForExistence(timeout: 20), "一覧 shows everyone's shifts")
    snap("03-group-shifts", of: XCUIScreen.main, into: raw)
    // The days everyone is off, the first of them and those right under it.
    let off = together.allElementsBoundByIndex.map(\.frame).filter { app.frame.contains($0) }
    let days = off.dropFirst().reduce(try XCTUnwrap(off.first, "a day everyone is off shows")) {
      $1.minY - $0.maxY < 1 ? $0.union($1) : $0
    }
    try measure("03-group-shifts", ["together": days])
  }

  /// The coworkers' group, joined as 佐藤 there alone, and its chat, which
  /// the seed writes once 佐藤 is in, so every joining is said above its
  /// lines: read down to the latest by its ↓, the poll with its votes, and
  /// opened again, as it is with nothing new in it.
  @MainActor
  func test03Coworkers() throws {
    launch()
    try app.joins(invitation: raw.appending(path: "invite"), named: "佐藤", over: "まい")
    let chat = app.buttons.matching(NSPredicate(format: "label BEGINSWITH '全体チャット'")).firstMatch
    let composer = app.textViews["メッセージ"]
    let votes = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label ENDSWITH 'に行ける人：森、小林'")).firstMatch
    chat.tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15), "the chat opens")
    // ↓ is there while lines under the screen's foot are not yet seen, how many of them its value.
    let down = app.buttons.matching(NSPredicate(format: "label IN {'最新のメッセージへ', 'ここから新着へ'}"))
      .firstMatch
    for _ in 0..<6 where !(votes.waitForExistence(timeout: 10) && !down.exists) {
      if down.exists { down.tap() }
      _ = down.waitForNonExistence(timeout: 3)
    }
    XCTAssertTrue(votes.isHittable && !down.exists, "the chat is read to the poll's votes")
    // Out of the chat: on a phone back to the hub it opened over; on an iPad, where the groups'
    // rail stands beside it, to the friends' group and back, which leaves the group's pages.
    let friends = app.buttons["学生時代の友だち"]
    if friends.isHittable {
      friends.tap()
      app.buttons["職場のみんな"].tap()
    } else {
      button("BackButton", of: app.navigationBars.firstMatch).tap()
    }
    chat.tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15), "the chat opens again")
    XCTAssertTrue(votes.waitForExistence(timeout: 10) && votes.isHittable, "on its latest line")
    XCTAssertFalse(app.staticTexts["ここから新着"].exists, "with nothing new")
    snap("04-chat", of: XCUIScreen.main, into: raw)
    // The poll with the words that ask for it over it, each its whole line of the chat: who asks,
    // the words, the poll and its time.
    let lines = ["label CONTAINS 'ごはん会'", "label == '日にちの投票'"].map {
      app.cells.containing(NSPredicate(format: $0)).firstMatch
    }
    XCTAssertTrue(lines.allSatisfy(\.exists), "the asking and the poll are lines of the chat")
    try measure("04-chat", ["poll": lines[0].frame.union(lines[1].frame)])
  }

  /// A month that runs from the 15th: シフトの期間 set in the calendar's
  /// カレンダーの設定, the page holding today photographed, and the month put
  /// back.
  @MainActor
  func test04Period() throws {
    launch()
    try pick(period: "15日〜翌月14日")
    // The page's heading and its first week.
    let now = Calendar.current.dateComponents([.year, .month, .day], from: .now)
    let first = DateComponents(year: now.year, month: now.month! - (now.day! < 15 ? 1 : 0), day: 15)
    let heading = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS '日〜'")).firstMatch
    XCTAssertTrue(heading.waitForExistence(timeout: 5), "the page is named by its days")
    try snap(
      "tile-period", from: heading.frame.minY,
      until: rowTop(first, after: 7), across: week(first))
    try pick(period: "1日〜末日")
  }

  @MainActor
  func test05Sumi() throws {
    launch()
    pick(.sumi, english: true)
    snap("05-calendar-sumi", of: XCUIScreen.main, into: raw)
  }

  @MainActor
  func test06Letters() throws {
    launch()
    pick(.letters)
    snap("05-calendar-letters", of: XCUIScreen.main, into: raw)
  }

  /// ポチポチ入力 halfway through the month, as the app starts: the sample
  /// month's days from the 16th taken out, as they are before they are
  /// entered, and the 16th the day to enter. The days taken out are entered
  /// again after, each the sample's shift it held, by the tray's keys,
  /// which is all those days held: the month then says what it did.
  @MainActor
  func test07Entry() throws {
    launch()
    pick(.started)
    let before = try monthSaid()
    app.buttons["ポチポチ入力"].tap()
    let month = Calendar.current.component(.month, from: .now)
    let last = Calendar.current.range(of: .day, in: .month, for: .now)!.upperBound - 1
    let clear = app.buttons["消す"]
    let skip = app.buttons["翌日へ"]
    pickDay(month, 16)
    for day in 16...last {
      XCTAssertTrue(entering(month, day).waitForExistence(timeout: 5), "the tray is on \(day)日")
      // A day 夜勤 gave its 明け went with the 夜勤.
      if clear.isEnabled { clear.tap() } else if day < last { skip.tap() }
    }
    XCTAssertTrue(clear.wait(for: \.isEnabled, toEqual: false, timeout: 5), "the last day is blank")
    pickDay(month, 16)
    snap("01-entry", of: XCUIScreen.main, into: raw)
    for day in 16...last {
      let shift = Self.states.map(\.shift).first { shift in
        before.contains { Self.says($0, month, day, holding: shift) }
      }
      let held = try XCTUnwrap(shift, "\(day)日 held one of the sample's shifts")
      pickDay(month, day)
      enter(held, month, day)
    }
    launch()
    XCTAssertEqual(try monthSaid(), before, "the month is as it was before ポチポチ入力")
  }

  @MainActor
  func test08Widgets() throws {
    try photographWidgetStates()
  }

  /// いまのシフト with its ring, which it draws while a shift is on: one of
  /// the sample's that is on now is entered for it, 夜勤 (16:30 to 9:30 the
  /// next day) on the day before until 9:00, 日勤 (9:00 to 18:00) today
  /// until 18:00 and 夜勤 today after, and the widget photographed again
  /// once it says the shift is on. After every picture of the month, as it
  /// changes a day of it. The day before is on the month's page but on the
  /// month's 1st: before 9:00 then the run is not started
  /// (tools/store-screenshots/when.sh).
  @MainActor
  func test10Ring() throws {
    let hour = Calendar.current.component(.hour, from: .now)
    launch()
    app.buttons["ポチポチ入力"].tap()
    let on = Calendar.current.date(byAdding: .day, value: hour < 9 ? -1 : 0, to: .now)!
    let shift = (9..<18).contains(hour) ? "日勤" : "夜勤"
    let month = Calendar.current.component(.month, from: on)
    let day = Calendar.current.component(.day, from: on)
    pickDay(month, day)
    enter(shift, month, day)
    try photographWidgets(into: "02-widgets", only: ["いまのシフト"], saying: { _ in
      NSPredicate(format: "label CONTAINS %@", "\(shift)中")
    })
  }

  /// 繰り返しを直す on a fixed cycle of three days, 当務・非番・週休, in the
  /// month after this one: the job changed in 設定 to the ready-made
  /// 当番・非番・休み, from next month's 1st as it offers, then 当番 and 休み
  /// named as those who work the cycle call them. Last of all, as the days
  /// from then on are the new job's.
  @MainActor
  func test11Repeat() throws {
    launch()
    app.tab("設定").tap()
    open(page: "シフトパターン")
    for step in ["新しい仕事にする", "次へ", "繰り返しがある", "当番・非番・休み", "次へ"] { press(step) }
    XCTAssertTrue(
      app.navigationBars["「当番」の日を押す"].waitForExistence(timeout: 5), "the order is typed")
    button("完了", of: app.navigationBars["「当番」の日を押す"]).tap()
    let change = app.alerts.buttons["切り替える"]
    XCTAssertTrue(change.waitForExistence(timeout: 5), "完了 asks first")
    change.tap()
    for (name, called) in [("当番", "当務"), ("休み", "週休")] {
      XCTAssertTrue(
        app.navigationBars["シフトパターン"].waitForExistence(timeout: 5), "the patterns show")
      press(name)
      XCTAssertTrue(app.navigationBars["パターンを編集"].waitForExistence(timeout: 5), "\(name) opens")
      let field = app.textFields.firstMatch
      // The name, at the field's trailing edge, erased from its end and typed again: the caret
      // goes where the field is touched, after the name only at the very edge.
      field.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
        .withOffset(CGVector(dx: -2, dy: 0)).tap()
      let typed = (field.value as? String)?.count ?? 0
      field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: typed) + called)
      XCTAssertEqual(field.value as? String, called, "\(name) is named \(called)")
      button("保存", of: app.navigationBars["パターンを編集"]).tap()
    }
    XCTAssertTrue(
      app.navigationBars["シフトパターン"].waitForExistence(timeout: 5), "the patterns show")
    back(from: "シフトパターン")
    open(page: "繰り返し")
    let coming = app.buttons.matching(NSPredicate(format: "label ENDSWITH 'からの繰り返し'"))
      .firstMatch
    XCTAssertTrue(coming.waitForExistence(timeout: 5), "the new job's period is listed")
    coming.tap()
    press("カレンダーで直す")
    XCTAssertTrue(app.navigationBars["繰り返しを直す"].waitForExistence(timeout: 5), "the order opens")
    // The page's column: on an iPad, right of 設定's list, which stands beside it.
    let list = app.navigationBars["設定"]
    let column = app.frame.divided(
      atDistance: list.exists && list.frame.width < app.frame.width ? list.frame.maxX : 0,
      from: .minXEdge
    ).remainder
    // The month's name and its first two weeks, the cycle come round in them.
    let today = Calendar.current.dateComponents([.year, .month], from: .now)
    let title = app.buttons.matching(NSPredicate(format: "label MATCHES '[0-9]+年[0-9]+月.*'"))
      .firstMatch
    let first = DateComponents(year: today.year, month: today.month! + 1, day: 1)
    try snap(
      "tile-repeat", from: title.frame.minY, until: rowTop(first, after: 14, in: column),
      across: week(first, in: column))
  }

  /// A group with an end, 忘年会, made in グループを作る with 終了日をつける on,
  /// the day it offers a month from today: グループの設定's rows of it, with
  /// what they say under them. After everything else, as it leaves a group.
  @MainActor
  func test12GroupEnd() throws {
    launch()
    app.tab("グループ").tap()
    press("グループを作る")
    let name = app.textFields.firstMatch
    XCTAssertTrue(name.waitForExistence(timeout: 5), "the group's name can be typed")
    name.tap()
    name.typeText("忘年会")
    press("終了日")
    XCTAssertTrue(app.navigationBars["終了日"].waitForExistence(timeout: 5), "終了日 opens")
    app.switches["終了日をつける"].switches.firstMatch.tap()
    button("保存", of: app.navigationBars["終了日"]).tap()
    button("作る", of: app.navigationBars["グループを作る"]).tap()
    let invite = app.navigationBars["メンバーを招待"]
    XCTAssertTrue(invite.waitForExistence(timeout: 15), "the group is made")
    // Back to the group: on a phone メンバーを招待 is over it, on an iPad beside it already.
    let back = button("BackButton", of: invite)
    if back.exists { back.tap() }
    press("グループの設定")
    XCTAssertTrue(app.navigationBars["グループの設定"].waitForExistence(timeout: 5), "its settings open")
    // The section グループ's rows and what is said under them, from under
    // its name down to the section after it, in the settings' list (on an
    // iPad the group's column stands beside it).
    let rows = app.collectionViews.containing(.staticText, identifier: "このグループでのあなた")
      .firstMatch
    let after = rows.staticTexts["このグループでのあなた"]
    XCTAssertTrue(after.waitForExistence(timeout: 5), "the settings show")
    // As wide as its rows, with the room their heading keeps from their side at both sides:
    // on an iPad the list reaches under the groups' rail and column beside it.
    let heading = rows.staticTexts["グループ"]
    let end = rows.cells.containing(NSPredicate(format: "label CONTAINS '終了日'")).firstMatch
    XCTAssertTrue(end.exists, "the group's rows show its end")
    let side = heading.frame.minX - end.frame.minX
    try snap(
      "tile-group-end", from: heading.frame.maxY, until: after.frame.minY,
      across: (end.frame.minX - side)...(end.frame.maxX + side))
  }

  /// Taps the button whose words hold `name`, a page down where the page
  /// does not show it yet.
  @MainActor private func press(_ name: String) {
    let button = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: 5), "\(name) is offered")
    for _ in 0..<4 where !button.isHittable { swipeUp(on: button) }
    button.tap()
  }

  /// Today's shifts the widgets are photographed on, the sample's, a day
  /// off first, as most of the wall is, and 夜勤 after 日勤, the days after
  /// today as the sample has them until it gives tomorrow its 明け: the
  /// word their files take for each, none on a day off, and the widgets
  /// whose picture it changes, all when not said.
  private static let states: [(shift: String, word: String?, widgets: Set<String>?)] = [
    ("休み", nil, nil), ("日勤", "day", ["シンプル", "次の休み", "これから"]),
    ("夜勤", "night", ["シンプル"]), ("明け", "after", ["シンプル"]),
  ]

  /// The widgets on each of today's shifts the wall shows them on
  /// (`states`), entered in ポチポチ入力 as the ring's is, in the app's look
  /// and in 墨. A day is not put back: entering a shift takes a day's own
  /// hours off it, and 夜勤 gives the day after its 明け, so the shifts go
  /// in the order that leaves each the days it shows as the sample has
  /// them, both looks photographed on one before the next is entered, and
  /// no picture of the month is taken after.
  @MainActor private func photographWidgetStates() throws {
    let today = Calendar.current.dateComponents([.month, .day], from: .now)
    let (month, date) = (today.month!, today.day!)
    let looks: [(style: Style, folder: String)] = [(.started, "02-widgets"), (.sumi, "02-widgets-sumi")]
    var shown = 0
    for (turn, state) in Self.states.enumerated() {
      launch()
      app.buttons["ポチポチ入力"].tap()
      pickDay(month, date)
      enter(state.shift, month, date)
      // Out of ポチポチ入力 as the app starts again: its 完了 would ask about the days left blank.
      launch()
      // The look the app is in first, so a shift costs one change of look.
      for look in (turn % 2 == 0 ? [0, 1] : [1, 0]) {
        if look != shown {
          // From the Home Screen the widgets are photographed on.
          launch()
          pick(looks[look].style)
          shown = look
        }
        try photographWidgets(
          into: looks[look].folder, only: state.widgets, state: state.word,
          saying: { Self.saying($0, month, date, state.shift) })
      }
    }
    XCTAssertEqual(shown, 0, "the widgets leave the app in its own look")
  }

  /// What the widget named `name` says once it shows today, `date`, as
  /// `shift`: 次の休み that the day off is today or not, the others the day
  /// with its shift, and いまのシフト and カレンダー, which say no day's
  /// shift in words, anything.
  private static func saying(_ name: String, _ month: Int, _ date: Int, _ shift: String)
    -> NSPredicate
  {
    switch name {
    case "次の休み":
      return NSPredicate(
        format: shift == "休み"
          ? "label CONTAINS '今日'" : "label CONTAINS '次の休み' AND NOT (label CONTAINS '今日')")
    case "いまのシフト", "カレンダー":
      return NSPredicate(format: "label != ''")
    default:
      return NSPredicate(
        format: "label CONTAINS %@ AND label CONTAINS %@", "\(month)月\(date)日(", shift)
    }
  }

  /// Whether `label`, a day of the calendar's, is of `day` holding
  /// `shift`, whatever else it says: a holiday's name before the shift, a
  /// change of hours after.
  private static func says(_ label: String, _ month: Int, _ day: Int, holding shift: String) -> Bool {
    label.range(
      of: "^\(spoken("\(month)", "\(day)"))(.+、)?\(shift)(、.*)?$", options: .regularExpression) != nil
  }

  /// How a day begins what it says to a screen reader, in the calendar and
  /// in a group's table alike, as a pattern over the `month` and `day`
  /// given as patterns: the words are PochicalKit's `Day.spokenText`
  /// (SpokenDay.swift, spec/vectors/spoken-days.json), which the UI tests
  /// are not built with, 今日 before the date on today and the weekday
  /// after it. A holiday's name and what the day holds come after.
  private static func spoken(_ month: String, _ day: String) -> String {
    "(今日、)?\(month)月\(day)日\\(.\\)、"
  }

  /// What each day of the month on the screen says, in the days' order.
  @MainActor private func monthSaid() throws -> [String] {
    let month = Calendar.current.component(.month, from: .now)
    func said(_ element: any XCUIElementSnapshot) -> [String] {
      let own =
        app.frame.contains(element.frame)
          && element.label.range(
            of: "^\(Self.spoken("\(month)", "[0-9]+"))", options: .regularExpression) != nil
      return (own ? [element.label] : []) + element.children.flatMap(said)
    }
    func date(_ label: String) -> Int {
      Int(label.split(separator: "月")[1].prefix(while: \.isNumber)) ?? 0
    }
    return Set(said(try app.snapshot())).sorted { date($0) < date($1) }
  }

  /// Each widget the gallery offers for the Home Screen, put on it,
  /// photographed by itself once it has drawn the person's days, then set
  /// to each of whom it can be and photographed again
  /// (`<widget>-<person | group>-<size>`), and taken off, so only one is
  /// ever there to find: into `folder`, in the look the app is in. `only`
  /// names the widgets to photograph, when not all, each of which is to be
  /// in the gallery; `state` the word their files take before the size
  /// (`<widget>-<state>-<size>`), with which none is set to anyone;
  /// `saying` what a widget says once it has drawn the days the app holds
  /// now, which it is photographed on.
  @MainActor private func photographWidgets(
    into folder: String, only: Set<String>? = nil, state: String? = nil,
    saying: (String) -> NSPredicate
  ) throws {
    let home = HomeScreen()
    let widgets = raw.appending(path: folder)
    try FileManager.default.createDirectory(at: widgets, withIntermediateDirectories: true)
    home.open()
    var page = 1
    var pages = 1
    var taken: Set<String> = []
    defer {
      if let only { XCTAssertEqual(taken, only, "every widget asked for is in the gallery") }
      XCTAssertFalse(taken.isEmpty, "the gallery has the app's widgets")
    }
    while page <= pages {
      pages = home.openGallery()
      var (name, size) = home.show(page: page)
      while let only, !only.contains(name), page < pages {
        page += 1
        (name, size) = home.show(page: page, from: page - 1)
      }
      // The gallery's last pages are of widgets not asked for: Home closes it.
      if let only, !only.contains(name) {
        XCUIDevice.shared.press(.home)
        break
      }
      guard let file = Self.widgetFiles[name], let suffix = Self.widgetSizes[size] else {
        return XCTFail("the widget \(name) (\(size)) has no file name")
      }
      home.addShown(saying: saying(name))
      taken.insert(name)
      snap("\(file)\(state.map { "-\($0)" } ?? "")-\(suffix)", of: home.widgetFace, into: widgets)
      for (whom, choice, says) in Self.widgetChoices[name] ?? [] where state == nil {
        home.setWidget(to: choice, saying: says)
        snap("\(file)-\(whom)-\(suffix)", of: home.widgetFace, into: widgets)
      }
      home.removeWidget()
      page += 1
    }
  }

  /// The calendar's `day`, holding `shift` when one is named, whatever
  /// else it says (a holiday's name before the shift, a change of hours
  /// after): the shown month's, as the months beside it hold its first
  /// and last days too. The shown page starts at the leading edge of
  /// its `column` (the screen's, or on an iPad the one beside 設定's
  /// list, where the page before's lies under the list), so of the copies
  /// in the column it holds the one furthest left: the page after's lies
  /// to its right, where the pages run on under the bars down the side of
  /// iPhone Duo's outer display (#1224), clipped out of sight and still in
  /// the app's frame.
  @MainActor private func day(
    _ month: Int, _ day: Int, holding shift: String? = nil, in column: CGRect? = nil
  ) -> XCUIElement {
    let said = Self.spoken("\(month)", "\(day)")
    let days = app.descendants(matching: .any).matching(
      NSPredicate(format: "label MATCHES %@", said + (shift.map { "(.+、)?\($0)(、.*)?" } ?? ".*")))
    return days.allElementsBoundByIndex.map { ($0, $0.frame) }
      .filter { (column ?? app.frame).contains($1) }
      .min { $0.1.minX < $1.1.minX }?.0 ?? days.firstMatch
  }

  /// The calendar's day `days` after `date`, whatever it holds: a day of
  /// the month before or after shows in the month's weeks too.
  @MainActor private func day(
    _ date: DateComponents, after days: Int, in column: CGRect? = nil
  ) -> XCUIElement {
    let on = Calendar.current.date(
      byAdding: .day, value: days, to: Calendar.current.date(from: date)!)!
    return day(
      Calendar.current.component(.month, from: on), Calendar.current.component(.day, from: on),
      in: column)
  }

  /// Where the row of the calendar's day `days` after `date` begins on the
  /// screen: midway between the foot of the days in the row over it and
  /// its own top, whatever room the rows leave between their days.
  @MainActor private func rowTop(
    _ date: DateComponents, after days: Int, in column: CGRect? = nil
  ) -> CGFloat {
    let top = day(date, after: days, in: column).frame.minY
    let over = (1...7).map { day(date, after: days - $0, in: column).frame }
      .filter { app.frame.contains($0) && $0.maxY <= top }.map(\.maxY).max()
    return ((over ?? top) + top) / 2
  }

  /// How far across the screen a page is, by `element`, which spans it:
  /// its bar or its list.
  @MainActor private func across(_ element: XCUIElement) -> ClosedRange<CGFloat> {
    element.frame.minX...element.frame.maxX
  }

  /// How far across the screen the calendar's week of `date` is: from its
  /// first day to its last, with the room its days keep between them at
  /// both sides, the calendar standing beside the day's pane on an iPad.
  @MainActor private func week(
    _ date: DateComponents, in column: CGRect? = nil
  ) -> ClosedRange<CGFloat> {
    let row = Calendar.current.component(.weekday, from: Calendar.current.date(from: date)!) - 1
    let days = (0..<7).map { day(date, after: $0 - row, in: column).frame }
    let gap = days[1].minX - days[0].maxX
    return (days[0].minX - gap)...(days[6].maxX + gap)
  }

  /// Writes beside the screen `name` what a callout of it takes
  /// (store-shots.ts): where its `parts` are, and every piece of the
  /// screen that says something, each its left, top, width and height in
  /// the screen's pixels.
  @MainActor private func measure(_ name: String, _ parts: [String: CGRect]) throws {
    let scale = XCUIScreen.main.screenshot().image.scale
    func pixels(_ frame: CGRect) -> [Int] {
      [frame.minX, frame.minY, frame.width, frame.height].map { Int(($0 * scale).rounded()) }
    }
    let saying: Set<XCUIElement.ElementType> = [.staticText, .button, .switch, .textField]
    // An element that says something is one piece with all it holds: a group's row says its
    // whole day, over the texts drawn in it.
    func said(_ element: any XCUIElementSnapshot) -> [CGRect] {
      saying.contains(element.elementType) && !element.label.isEmpty
        ? [element.frame] : element.children.flatMap(said)
    }
    let pieces = said(try app.snapshot()).filter { app.frame.contains($0) }
    let json = try JSONSerialization.data(withJSONObject: [
      "parts": parts.mapValues(pixels), "pieces": pieces.map(pixels),
    ])
    try json.write(to: raw.appending(path: "\(name).json"))
  }

  /// Keeps as `name` the part of the screen from `top` down to `foot`, as
  /// wide as the page it is of, `across` (the screen's width on a phone, a
  /// page beside a column on an iPad): whole rows of
  /// it, for a tile of a shot of them.
  @MainActor private func snap(
    _ name: String, from top: CGFloat, until foot: CGFloat, across: ClosedRange<CGFloat>
  ) throws {
    let screen = XCUIScreen.main.screenshot().upright
    let rows = CGRect(
      x: across.lowerBound * screen.scale, y: top * screen.scale,
      width: (across.upperBound - across.lowerBound) * screen.scale,
      height: (foot - top) * screen.scale)
    let part = try XCTUnwrap(screen.cgImage?.cropping(to: rows), "\(name) is cut from the screen")
    try XCTUnwrap(UIImage(cgImage: part).pngData()).write(to: raw.appending(path: "\(name).png"))
  }

  /// Presses the tray's key of `shift` on the `day` being entered.
  @MainActor private func enter(_ shift: String, _ month: Int, _ day: Int) {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", shift)).firstMatch.tap()
    XCTAssertTrue(
      self.day(month, day, holding: shift).waitForExistence(timeout: 5), "\(day)日 is \(shift)")
  }

  /// Picks `period` as the calendar's シフトの期間 in its カレンダーの設定, from
  /// the calendar menu's カレンダーを編集…, and comes back to the calendar in
  /// it.
  @MainActor private func pick(period: String) throws {
    app.tab("カレンダー").tap()
    // The heading's calendar button, beside the save menu on its line, not
    // the tab of the name.
    let save = app.buttons.matching(NSPredicate(format: "label ENDSWITH 'のシフトを保存'")).firstMatch
    XCTAssertTrue(save.waitForExistence(timeout: 5), "the calendar's heading shows")
    let calendarButton = app.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'カレンダー'")).allElementsBoundByIndex
      .first { abs($0.frame.midY - save.frame.midY) < 4 && $0.frame.minX >= save.frame.maxX - 4 }
    try XCTUnwrap(calendarButton, "the calendar button is beside the save menu").tap()
    app.buttons["カレンダーを編集…"].tap()
    let calendarsBar = app.navigationBars["カレンダー"]
    XCTAssertTrue(calendarsBar.waitForExistence(timeout: 5), "カレンダー opens")
    // The person's one calendar, with no name of its own.
    app.collectionViews.buttons["シフト"].tap()
    let settingsBar = app.navigationBars["シフト"]
    XCTAssertTrue(settingsBar.waitForExistence(timeout: 5), "カレンダーの設定 opens")
    let row = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS '1ページの期間'")).firstMatch
    for _ in 0..<4 where !(row.exists && row.isHittable) { swipeUp(on: settingsBar) }
    row.tap()
    // The menu opens on the period in use, the others over it or under it as the screen has
    // room: the month is its first.
    let choice = app.buttons[period]
    let menu = app.collectionViews.containing(
      NSPredicate(
        format: "elementType == %d AND label MATCHES '[0-9]+日〜.*'",
        XCUIElement.ElementType.button.rawValue)
    ).firstMatch
    // Half the menu at a time, held at the end so it stops where the finger does: a swipe
    // flings it on past rows it never shows. From the middle of what shows of it: its frame is
    // its rows', which go on past the screen when it opens up from a row at the screen's foot
    // (an iPad's), the middle of that at the menu's very edge.
    let scroll = { (by: CGFloat) in
      let shown = menu.frame.intersection(self.app.frame)
      let middle = self.app.coordinate(withNormalizedOffset: .zero)
        .withOffset(CGVector(dx: shown.midX, dy: shown.midY))
      middle.press(
        forDuration: 0.05, thenDragTo: middle.withOffset(CGVector(dx: 0, dy: by * shown.height / 2)),
        withVelocity: .slow, thenHoldForDuration: 0.3)
    }
    for _ in 0..<16 where !(choice.exists && choice.isHittable) { scroll(1) }
    for _ in 0..<16 where !(choice.exists && choice.isHittable) { scroll(-1) }
    choice.tap()
    button("BackButton", of: settingsBar).tap()
    XCTAssertTrue(calendarsBar.waitForExistence(timeout: 5), "back is カレンダー")
    button("閉じる", of: calendarsBar).tap()
    XCTAssertTrue(app.buttons["ポチポチ入力"].waitForExistence(timeout: 5), "the calendar shows")
  }

  /// Taps the calendar's `day` while entering, for the tray to enter it.
  @MainActor private func pickDay(_ month: Int, _ day: Int) {
    let cell = self.day(month, day)
    XCTAssertTrue(cell.waitForExistence(timeout: 5), "the month shows \(day)日")
    cell.tap()
    XCTAssertTrue(entering(month, day).waitForExistence(timeout: 5), "the tray is on \(day)日")
  }

  /// The tray's words while it enters `day`.
  @MainActor private func entering(_ month: Int, _ day: Int) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label == %@", "入力する日付：\(month)月\(day)日")).firstMatch
  }

  /// A look of the app, by the choices of 設定's スタイル that give it, in
  /// the page's order (シフトの見た目, テーマ, シフトの色, 休みの見せ方), and
  /// whether its 色をつける日 are on.
  private struct Style {
    let shape: String
    let theme: String
    let colors: String
    let off: String
    let coloredDays: Bool

    /// As the app starts.
    static let started = Style(
      shape: "塗り", theme: "ポチカル", colors: "色分け", off: "印だけ", coloredDays: true)
    /// 墨 with nothing colored and nothing filled: black and white.
    static let sumi = Style(
      shape: "線", theme: "墨", colors: "ワントーン", off: "印だけ", coloredDays: false)
    /// The shifts as letters, each in its color, in the テーマ the app starts in.
    static let letters = Style(
      shape: "文字", theme: "ポチカル", colors: "色分け", off: "印だけ", coloredDays: true)
  }

  /// Picks `style` in 設定, as the person would: スタイル's choices, then at
  /// its foot 月と曜日, in `english` or not, and 色をつける日, and comes back to
  /// the calendar in them.
  @MainActor private func pick(_ style: Style, english: Bool = false) {
    app.tab("設定").tap()
    open(page: "スタイル")
    let bar = app.navigationBars["スタイル"]
    for choice in [style.shape, style.theme, style.colors, style.off] {
      let tile = app.buttons[choice]
      if choice == style.theme {
        // テーマ's pages, a few テーマ each: turned by their dots to the one holding it.
        let dots = app.otherElements["テーマのページ"]
        for _ in 0..<4 where !(dots.exists && dots.isHittable) { swipeUp(on: bar) }
        for dot in dots.buttons.allElementsBoundByIndex where !(tile.exists && tile.isHittable) {
          dot.tap()
        }
      }
      for _ in 0..<4 where !(tile.exists && tile.isHittable) { swipeUp(on: bar) }
      tile.tap()
      XCTAssertTrue(tile.isSelected, "\(choice) is picked")
    }
    // 月と曜日, the page's first segments: 日本語, then 英語.
    let names = app.segmentedControls.firstMatch.buttons.element(boundBy: english ? 1 : 0)
    for _ in 0..<4 where !(names.exists && names.isHittable) { swipeUp(on: bar) }
    if !names.isSelected { names.tap() }
    XCTAssertTrue(names.isSelected, "月と曜日 is picked")
    let value = style.coloredDays ? "1" : "0"
    for day in ["土曜", "日曜", "祝日"] {
      let toggle = app.switches.matching(NSPredicate(format: "label == %@", day)).firstMatch
      for _ in 0..<4 where !(toggle.exists && toggle.isHittable) { swipeUp(on: bar) }
      if toggle.value as? String != value { toggle.switches.firstMatch.tap() }
      XCTAssertEqual(toggle.value as? String, value, "\(day) is colored or not")
    }
    back(from: "スタイル")
    app.tab("カレンダー").tap()
    XCTAssertTrue(app.buttons["ポチポチ入力"].waitForExistence(timeout: 5), "the calendar shows")
  }

  /// Scrolls up the page `element` is on, at its place across the screen:
  /// on an iPad a column stands beside a page, so the screen's middle
  /// may be its.
  @MainActor private func swipeUp(on element: XCUIElement) {
    let middle = app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: element.frame.midX, dy: app.frame.midY))
    middle.press(
      forDuration: 0.05, thenDragTo: middle.withOffset(CGVector(dx: 0, dy: -app.frame.height / 3)),
      withVelocity: .fast, thenHoldForDuration: 0)
  }

  /// Back from 設定's page `name` to its list: over which the page is on a
  /// phone, and beside which it is already on an iPad.
  @MainActor private func back(from name: String) {
    if !app.navigationBars["設定"].exists { button("BackButton", of: app.navigationBars[name]).tap() }
  }

  /// The button `label` (or identifier, BackButton for the way back) of a page's navigation
  /// `bar`: in the bar, or where the bars stand down the screen's side, as on iPhone Duo's outer
  /// display (#1224), in the toolbar there, which the system moves the bar's buttons into.
  @MainActor private func button(_ label: String, of bar: XCUIElement) -> XCUIElement {
    let own = bar.buttons[label]
    return own.exists ? own : app.toolbars.buttons[label]
  }

  /// Opens the page 設定 lists as `name`: by the row saying its name and
  /// what it holds (スタイル、塗り、ポチカル).
  @MainActor private func open(page name: String) {
    let row = app.collectionViews.buttons
      .matching(NSPredicate(format: "label BEGINSWITH %@", "\(name)、")).firstMatch
    XCTAssertTrue(row.waitForExistence(timeout: 5), "設定 lists \(name)")
    row.tap()
    XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5), "\(name) opens")
  }

  /// The widgets by the names the gallery shows (PochicalWidgets), as their
  /// files are named, and their sizes as iOS words them.
  private static let widgetFiles = [
    "シンプル": "simple", "これから": "upcoming", "カレンダー": "calendar", "次の休み": "next-off",
    "いまのシフト": "now",
  ]
  private static let widgetSizes = [
    "小": "small", "中": "medium", "大": "large", "特大": "extra-large",
  ]
  /// Whom a widget can be set to, of the seed's group: its first member,
  /// and for 次の休み the group itself. Each by the word its file takes,
  /// the choice as the widget's editing lists it, under its group, and
  /// what the widget says once it is theirs.
  private static let widgetChoices = [
    "次の休み": [
      ("person", "田中, 職場のみんな", "田中さんと一緒に休める日"),
      ("group", "みんな休み, 職場のみんな", "職場のみんなのみんな休み"),
    ],
    "これから": [("person", "田中, 職場のみんな", "田中さん、")],
  ]

  /// The app past はじめの設定 with the sample month, its tabs shown, and
  /// its offer of reminders already answered.
  @MainActor private func launch() {
    app.launchPastFirstRun(["-sample", "-reminderOffered", "<true/>"])
    XCTAssertTrue(app.tab("カレンダー").waitForExistence(timeout: 15), "the tabs show")
  }
}

/// The Home Screen and its widget gallery: every step of SpringBoard's own
/// UI the widgets' photographs take, in the words iOS 27 has in Japanese,
/// the language the script sets the simulator to.
@MainActor private struct HomeScreen {
  private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  /// The app's widget on the Home Screen, with its name under it.
  private var widget: XCUIElement {
    springboard.icons
      .matching(NSPredicate(format: "identifier == 'ポチカル' AND value == 'ウィジェット'")).firstMatch
  }

  /// The widget alone, as it is drawn.
  var widgetFace: XCUIElement { widget.scrollViews.firstMatch }

  /// The gallery's pages of the app's widgets, one a widget and size.
  private var pages: XCUIElement {
    springboard.pageIndicators.matching(NSPredicate(format: "identifier != 'Page control'"))
      .firstMatch
  }

  /// Goes to the Home Screen. SpringBoard is brought to the front rather
  /// than Home pressed, which a folded iPhone Duo's outer display takes
  /// no notice of in Xcode 27's simulator, the app staying in front: this
  /// goes with devicehubctl when Xcode can drive a Duo (#1267).
  func open() {
    springboard.activate()
  }

  /// Opens the gallery on the app's widgets, from the Home Screen at
  /// rest, and says how many pages it has.
  func openGallery() -> Int {
    // An iPhone's search over the Dock, or an iPad's pages' dots. A Duo's Home Screen holds both
    // displays', the one not lit out of reach: the Home Screen is at rest once one of them can
    // be touched.
    let rests = springboard.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier IN {'spotlight-pill', 'Page control'}"))
    let atRest = XCTNSPredicateExpectation(
      predicate: NSPredicate { _, _ in rests.allElementsBoundByIndex.contains(where: \.isHittable) },
      object: nil)
    XCTAssertEqual(XCTWaiter.wait(for: [atRest], timeout: 10), .completed, "the Home Screen is at rest")
    // Between the icons' last row and the Dock, where no page has an icon.
    springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.79))
      .press(forDuration: 1.5)
    let edit = springboard.buttons["編集"]
    XCTAssertTrue(edit.waitForExistence(timeout: 5), "held, the Home Screen can be edited")
    edit.tap()
    let add = springboard.buttons["ウィジェットを追加"]
    XCTAssertTrue(add.waitForExistence(timeout: 5), "編集 offers a widget")
    add.tap()
    let search = springboard.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: 5), "the gallery opens")
    search.tap()
    search.typeText("ポチカル")
    let app = springboard.cells["ポチカル"]
    XCTAssertTrue(app.waitForExistence(timeout: 5), "the gallery lists the app")
    app.tap()
    XCTAssertTrue(pages.waitForExistence(timeout: 5), "the app's widgets show")
    let value = pages.value as? String ?? ""
    let count = value.firstMatch(of: /全([0-9]+)ページ中/).flatMap { Int($0.1) }
    XCTAssertNotNil(count, "the widgets' pages are counted: \(value)")
    return count ?? 0
  }

  /// Turns the open gallery, on the page `from`, to its `page`, counted
  /// from 1, and says which widget it shows and in which size.
  func show(page: Int, from: Int = 1) -> (name: String, size: String) {
    for turned in from..<page {
      springboard.swipeLeft()
      let next = XCTNSPredicateExpectation(
        predicate: NSPredicate(format: "value ENDSWITH %@", "の\(turned + 1)ページ目"), object: pages)
      XCTAssertEqual(
        XCTWaiter().wait(for: [next], timeout: 5), .completed, "the gallery turns to \(turned + 1)")
    }
    let shown = springboard.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'ポチカル, ' AND value BEGINSWITH 'ウィジェット'"))
      .allElementsBoundByIndex.first(where: \.isHittable)
    guard let shown, let value = shown.value as? String else {
      XCTFail("page \(page) shows a widget")
      return ("", "")
    }
    // Its size after the word, which iPadOS leaves out for the extra
    // large alone (#1251).
    let size = value.split(separator: ", ").dropFirst().first.map(String.init) ?? "特大"
    return (String(shown.label.dropFirst("ポチカル, ".count)), size)
  }

  /// Puts the widget the gallery shows on the Home Screen, and waits for
  /// it to say what `saying` holds of: the days it is to be photographed
  /// on, not those it drew last.
  func addShown(saying: NSPredicate) {
    springboard.buttons.matching(NSPredicate(format: "label CONTAINS 'ウィジェットを追加'"))
      .firstMatch.tap()
    let done = springboard.buttons["完了"]
    XCTAssertTrue(done.waitForExistence(timeout: 5), "the Home Screen is still being edited")
    done.tap()
    XCTAssertTrue(widget.waitForExistence(timeout: 10), "the widget is on the Home Screen")
    XCTAssertTrue(
      widget.descendants(matching: .any).matching(saying).firstMatch.waitForExistence(timeout: 20),
      "the widget has drawn its days: \(saying)")
  }

  /// Sets the widget on the Home Screen to `choice`, as its editing lists
  /// them (ウィジェットを編集), and waits for it to say `says`.
  func setWidget(to choice: String, saying says: String) {
    widget.press(forDuration: 1.2)
    let edit = springboard.buttons[
      "com.apple.springboardhome.application-shortcut-item.configure-widget"]
    XCTAssertTrue(edit.waitForExistence(timeout: 5), "held, the widget can be edited")
    edit.tap()
    // The card's one question, its button saying whom it is set to so far.
    let whom = springboard.tables.cells.buttons.firstMatch
    XCTAssertTrue(whom.waitForExistence(timeout: 5), "the widget asks whom")
    whom.tap()
    let listed = springboard.buttons[choice]
    XCTAssertTrue(listed.waitForExistence(timeout: 5), "the widget's editing lists \(choice)")
    listed.tap()
    // Outside the card, which closes it.
    springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap()
    let said = widget.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", says)).firstMatch
    XCTAssertTrue(said.waitForExistence(timeout: 20), "the widget is \(choice)'s")
  }

  /// Takes the app's widget off the Home Screen.
  func removeWidget() {
    widget.press(forDuration: 1.2)
    let remove = springboard.buttons[
      "com.apple.springboardhome.application-shortcut-item.remove-widget"]
    XCTAssertTrue(remove.waitForExistence(timeout: 5), "held, the widget can be removed")
    remove.tap()
    let confirm = springboard.alerts.buttons["削除"]
    XCTAssertTrue(confirm.waitForExistence(timeout: 5), "removing asks first")
    confirm.tap()
    XCTAssertTrue(widget.waitForNonExistence(timeout: 5), "the widget is gone")
  }
}
